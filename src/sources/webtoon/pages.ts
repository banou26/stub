import type { FetchLike } from '../../worker/backoff'
import type { ChapterAnswer, ChapterPicture } from '../reading/pages'

import { originUrl, PICTURES } from './extractor'

// A chapter's id, `en.2154-315`: its edition's language, title number and episode number
const CHAPTER = /^([a-z]{2,3})\.(\d+)-(\d+)$/

// Where an edition's path is not its id's language: the Traditional Chinese edition's is `/zh-hant/` (2026-12-11)
const PATHS: Record<string, string> = { zh: 'zh-hant' }

const GONE = { kind: 'gone' } as const
const NOT_OPENED = { kind: 'not-opened' } as const

const isRedirect = ({ status }: Response) => status >= 300 && status < 400

const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]

// `data-url`, never `src`, which from the third picture on is a placeholder until WEBTOON's script swaps it (2026-12-11)
const pictureOf = (tag: string): ChapterPicture | undefined => {
  const url = URL.parse(attribute(tag, 'data-url') ?? '')
  const width = Number(attribute(tag, 'width'))
  const height = Number(attribute(tag, 'height'))
  // an https address's path starts with a slash, so the picture stays on the second host
  return url?.protocol === 'https:' && width > 0 && height > 0 ? { url: `${PICTURES}${url.pathname}${url.search}`, width, height } : undefined
}

const answerOf = (page: string, title: string, episode: string): ChapterAnswer => {
  const param = /viewerParam:\s*\{([^}]*)\}/.exec(page)?.[1] ?? ''
  const named = /\btitleNo:\s*(\d+)/.exec(param)?.[1] === title && /\bepisodeNo:\s*(\d+)/.exec(param)?.[1] === episode
  const pictures = [...page.matchAll(/<img\b[^>]*\bclass="_images"[^>]*>/g)].map(([tag]) => pictureOf(tag))
  return named && pictures.length && pictures.every(picture => picture !== undefined) ? { kind: 'pictures', pictures } : NOT_OPENED
}

/**
 * A WEBTOON chapter's pictures, read from its id alone (`en.2154-315`) through `fetch`, signed out.
 *
 * The page is asked at an address built with made-up slugs, which WEBTOON answered with one redirect to the chapter's
 * real address in every language asked (2026-12-11); that redirect is followed once, when it stays on
 * www.webtoons.com. No request carries a header of stub's own, so every viewer's two requests are the same and share the
 * relay's cached answers. A `retry` adds one throwaway `_` parameter to both requests, since the redirect drops it, so
 * no cache answers either.
 *
 * - The pictures, when the page names the id's title and episode numbers and lists at least one, in reading order, each
 *   moved to WEBTOON's second picture host with its path and query, where it loads with no Referer.
 * - Gone for a 404 at either step, which a chapter no longer free and one that never existed both get, and for an id
 *   naming no chapter, which asks nothing.
 * - Not opened for any other page, and for a redirect not followed.
 * - Any other status throws, as a fetch that fails does.
 */
export const pages = async (id: string, fetch: FetchLike, retry = false): Promise<ChapterAnswer> => {
  const [, language, title, episode] = CHAPTER.exec(id) ?? []
  if (!language || !title || !episode) return GONE
  const token = retry ? Date.now().toString(36) : undefined
  const ask = (url: URL) => {
    const asked = new URL(url)
    if (token) asked.searchParams.set('_', token)
    return fetch(asked.href)
  }
  const built = new URL(`/${PATHS[language] ?? language}/x/x/x/viewer?title_no=${title}&episode_no=${episode}`, originUrl)
  let response = await ask(built)
  const location = isRedirect(response) && response.headers.get('location')
  const next = location ? URL.parse(location, built) : null
  // by its whole start, not its origin: a `blob:` address has the origin of the site it names, and one carrying a name
  // before the host has the host's
  if (next?.href.startsWith(`${originUrl}/`)) response = await ask(next)
  if (response.status === 404) return GONE
  if (isRedirect(response)) return NOT_OPENED
  if (!response.ok) throw new Error(`HTTP ${response.status} for WEBTOON's chapter ${id}`)
  return answerOf(await response.text(), title, episode)
}
