import type { ExtractorServerContext } from '../../worker/extractor'

import { READING_SITES } from '../reading/sites'
import { fetchListed, languageOf, makeReadingMedia, makeUnit, numberUnits, readingResolvers } from '../reading/units'
import { sameAs } from '../utils'
import { originUrl } from './address'

const site = READING_SITES.find(row => row.family === 'webtoon')!

export const { origin, name, icon } = site
export { originUrl }
export const isApiOnly = false
export const supportedUris = [origin]

// A page holds 500 rows at most, oldest first, so a list is read whole up to 2,000 rows
const PAGE_SIZE = 500
const PAGES = 4

/**
 * Where a row's `thumbnail` path is drawn from: this host answered it with no referrer and with another site's, where
 * `webtoon-phinf.pstatic.net` answered 403 to both (measured 2026-12-10).
 */
export const PICTURES = 'https://swebtoon-phinf.pstatic.net'

type WebtoonEpisode = { episodeNo: number, episodeTitle: string, exposureDateMillis: number, viewerLink: string, thumbnail: string }
// An unknown title answers 200 with `{ result: null, success: false }`, not a 404 (measured 2026-12-08)
type WebtoonList = { result: { episodeList: WebtoonEpisode[], nextCursor: number } | null }

const listOf = async (titleNo: string, ctx: Pick<ExtractorServerContext, 'fetch'>) => {
  const rows: WebtoonEpisode[] = []
  let cursor = ''
  for (let page = 0; page < PAGES; page++) {
    const response = await fetchListed(ctx, `https://${site.host}/api/v1/webtoon/${titleNo}/episodes?pageSize=${PAGE_SIZE}${cursor}`)
    const list = response && (await response.json() as WebtoonList).result
    if (!list) return []
    rows.push(...list.episodeList)
    if (!list.nextCursor) break
    cursor = `&cursor=${list.nextCursor}`
  }
  return rows
}

/** The public chapter list for one edition, using only its publisher's catalogue. */
export const unitsOf = async (id: string, ctx: Pick<ExtractorServerContext, 'fetch'>) => {
  const language = languageOf(id)
  const rows = await listOf(id.slice(language.length + 1), ctx)
  const numbers = numberUnits(rows.map(row => ({ title: row.episodeTitle, sequence: row.episodeNo })))
  return rows.map((row, index) => makeUnit({
    origin,
    id: `${id}-${row.episodeNo}`,
    mediaUri: `${origin}:${id}`,
    unit: 'CHAPTER',
    ...numbers[index],
    // the list holds only the episodes anyone may read free
    access: 'NONE',
    language,
    url: `${originUrl}${row.viewerLink}`,
    titles: [{ language, title: row.episodeTitle }],
    thumbnails: [{ url: `${PICTURES}${row.thumbnail}` }],
    releaseDate: new Date(row.exposureDateMillis).toISOString(),
  }))
}

// Every edition the address names, whatever the viewer's language, each list in its own: the first that lists anything
// answers, and the others are its SAME_AS handles with their own units. No edition is picked by the viewer, so every
// viewer sends the same requests. An edition whose list fails is left out as an unknown one is, and the others answer.
const answer = async (ids: string[], ctx: ExtractorServerContext) => {
  const editions = await Promise.all(ids.map(async id => makeReadingMedia({
    origin,
    id,
    episodes: await unitsOf(id, ctx).catch((error: unknown) => {
      console.error(`${origin} ${id} failed`, error)
      return []
    }),
  })))
  const [first, ...others] = editions.filter(edition => edition.episodes.length)
  return first ? { ...first, handles: others.map(sameAs) } : null
}

export const resolvers = readingResolvers(origin, answer)
