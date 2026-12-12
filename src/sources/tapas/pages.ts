import type { FetchLike } from '../../worker/backoff'
import type { ChapterAnswer, ChapterPicture } from '../reading/pages'
import type { EpisodeAnswer, EpisodeRequest } from './session-page'

import { decodeEntities } from '../entities'
import { asking, attribute, GONE, isRedirect, NOT_OPENED, opened } from '../reading/chapter-page'
import { chapterOf } from './address'
import { origin } from './extractor'
import { isFiltered, pictureTagsOf, unitOf } from './page-parts'

// Tapas's one picture host, which answered each picture asked with no Referer and with another site's (2026-12-12)
const PICTURES = 'https://us-a.tapas.io/'

const pictureOf = (tag: string): ChapterPicture | undefined => {
  // `data-src`, never `src`, a blank placeholder until Tapas's script swaps it; written with `&amp;` (2026-12-12)
  const url = URL.parse(decodeEntities(attribute(tag, 'data-src') ?? ''))
  const width = Number(attribute(tag, 'width'))
  const height = Number(attribute(tag, 'height'))
  // by its whole start, not its origin: an address carrying a name before the host has the host's origin
  return url?.href.startsWith(PICTURES) && width > 0 && height > 0 ? { url: url.href, width, height } : undefined
}

const answerOf = (page: string, series: string, episode: string): ChapterAnswer => {
  const unit = unitOf(page)
  const named = attribute(unit, 'data-ep-id') === episode
  const pictures = pictureTagsOf(page).map(tag => pictureOf(tag))
  // `-1` where there is none (2026-12-12)
  const uriOf = (name: string) => {
    const id = attribute(unit, name)
    return id && /^\d+$/.test(id) ? `${origin}:${series}-${id}` : undefined
  }
  const neighbours = { previous: uriOf('data-prev-id'), next: uriOf('data-next-id') }
  // a page Tapas filters still names its episode's neighbours (2026-12-12), so the reader goes on from it in Tapas's order
  if (named && isFiltered(page)) return { ...NOT_OPENED, ...neighbours }
  const title = attribute(unit, 'data-ep-title')
  return opened(named, pictures, { ...neighbours, title: title && decodeEntities(title) })
}

// what both reads answer for a status that is no redirect: gone for a 404, the page read for a 2xx, and a throw for any
// other, as for a fetch that fails
const answerAt = async (id: string, chapter: NonNullable<ReturnType<typeof chapterOf>>, status: number, page: () => Promise<string>) => {
  if (status === 404) return GONE
  if (status < 200 || status > 299) throw new Error(`HTTP ${status} for Tapas's episode ${id}`)
  return answerOf(await page(), chapter.series, chapter.episode)
}

/**
 * A Tapas episode's pictures, read from its id alone (`en.solo_leveling_comic-2095753`) through `fetch`, signed out.
 *
 * Every read asks the page afresh, with one throwaway `_` parameter, so no cache answers it, and with no header of
 * stub's own: each picture's address is signed for the hour after Tapas answers and refused past it, and a new read
 * gives the same pictures new addresses (2026-12-12). A retry asks nothing more.
 *
 * - The pictures, when the page names the id's episode, is not filtered and lists at least one picture, each on
 *   us-a.tapas.io over https with a width and a height, in reading order, at the address the page gives, where it loads
 *   with no Referer. Beside them the episode's title, and the episodes before and after it in Tapas's own order.
 * - Gone for a 404, which an episode that never existed gets, and for an id naming no episode, which asks nothing.
 * - Not opened for a page Tapas filters, as it does a wait or pay episode and a paid one signed out, with the episodes
 *   before and after it the page names; for any other page that shows no picture or another episode, and for a
 *   redirect, never followed.
 * - Any other status throws, as a fetch that fails does.
 */
export const pages = async (id: string, fetch: FetchLike): Promise<ChapterAnswer> => {
  const chapter = chapterOf(id)
  if (!chapter) return GONE
  const response = await asking(fetch, true)(chapter.address)
  return isRedirect(response) ? NOT_OPENED : answerAt(id, chapter, response.status, () => response.text())
}

/**
 * A Tapas episode's pictures, read from its id alone on the viewer's own session by `read` (./session-page.ts's
 * `readEpisode`, in the session frame or in stub's page), into the same answer as `pages` by the same rules, from the
 * part of the page `read` hands back. Where the page is not opened and its own settings say whether the session is
 * logged in to Tapas, the answer's `signedIn` says it, so a page Tapas filters for an account that has not unlocked the
 * episode is told from one it filters signed out. A redirect is not opened, saying nothing of a log in.
 */
export const sessionPages = async (id: string, read: (request: EpisodeRequest) => Promise<EpisodeAnswer>): Promise<ChapterAnswer> => {
  const chapter = chapterOf(id)
  if (!chapter) return GONE
  const answer = await read({ episode: chapter.episode })
  if (answer.kind === 'redirect') return NOT_OPENED
  const found = await answerAt(id, chapter, answer.status, async () => answer.page)
  return found.kind === 'not-opened' && answer.signedIn !== undefined ? { ...found, signedIn: answer.signedIn } : found
}
