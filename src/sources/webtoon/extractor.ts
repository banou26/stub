import type { ExtractorServerContext } from '../../worker/extractor'

import { READING_SITES } from '../reading/sites'
import { fetchListed, languageOf, makeReadingMedia, makeUnit, numberUnits, pickEdition, readingResolvers } from '../reading/units'

const site = READING_SITES.find(row => row.family === 'webtoon')!

export const { origin, name } = site
export const originUrl = 'https://www.webtoons.com'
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

const listOf = async (titleNo: string, ctx: ExtractorServerContext) => {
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

// One edition, the viewer's: each lists the whole work, so another would only repeat it in another language
const answer = async (ids: string[], ctx: ExtractorServerContext) => {
  const id = pickEdition(ids, ctx.language)
  if (!id) return null
  const language = languageOf(id)
  const rows = await listOf(id.slice(language.length + 1), ctx)
  if (!rows.length) return null
  const numbers = numberUnits(rows.map(row => ({ title: row.episodeTitle, sequence: row.episodeNo })))
  return makeReadingMedia({
    origin,
    id,
    episodes: rows.map((row, index) => makeUnit({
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
    })),
  })
}

export const resolvers = readingResolvers(origin, answer)
