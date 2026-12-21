import type { ExtractorServerContext } from '../../worker/extractor'
import type { EpisodeAccess } from '../../generated/schema/types.generated'

import { READING_SITES } from '../reading/sites'
import { answerSeries, fetchListed, keptForTab, languageOf, makeUnit, numberUnits, readingResolvers, readWindows } from '../reading/units'

const site = READING_SITES.find(row => row.family === 'tapas')!

export const { origin, name, icon } = site
export const originUrl = `https://${site.host}`
export const isApiOnly = false
export const supportedUris = [origin]

/**
 * A row of a series' episode list. `scene` is Tapas's own count, one ahead of the shown number (`Episode 4` is scene 5).
 * A free row is read by anyone, a `must_pay` one is bought, and any other is bought, or read free by an account once a
 * wait ends (the series page's `waitOrPay`, 24 hours on Solo Leveling). `thumb_url` is on `us-a.tapas.io`, which
 * answered it with no referrer and with another site's (measured 2026-12-11).
 */
type Row = { id: number, scene: number, title: string, publish_date: string, thumb_url: string | null, free: boolean, must_pay: boolean }

// A series page names its numeric id in its app links: <meta property="al:ios:url" content="tapastic://series/202473" />
const SERIES_ID = /tapastic:\/\/series\/(\d+)/

// and its kind in its script, `seriesType: 'COMICS',` on a comic's and `seriesType: 'BOOKS',` on a novel's (2026-12-11)
const KIND = /seriesType: '(\w+)'/

const accessOf = (row: Row): EpisodeAccess => row.free ? 'NONE' : row.must_pay ? 'PAID' : 'ACCOUNT'

// A series' id and kind never change. A slug Tapas does not have answers 404, and so does one it refuses the country
// asked from ("Sorry, this content is not available in your country.", from Japan, 2026-12-11): both settle with no
// unit, as a series that is not a comic does, so a novel is never listed.
const lookupSeries = async (slug: string, ctx: Pick<ExtractorServerContext, 'fetch'>) => {
  const response = await fetchListed(ctx, `${originUrl}/series/${slug}`)
  if (!response) return undefined
  const page = await response.text()
  const [series, kind] = [SERIES_ID, KIND].map(pattern => pattern.exec(page)?.[1])
  if (!series || !kind) throw new Error(`${origin} series ${slug} names no id or no kind`)
  return kind === 'COMICS' ? series : undefined
}
const seriesOf = keptForTab(lookupSeries)

// Two windows of 20 rows, the newest and the first: a series page and 2 lists, however long. 21 answered 500 (2026-12-08).
const listOf = (series: string, ctx: Pick<ExtractorServerContext, 'fetch'>) => readWindows(
  ctx,
  ['NEWEST', 'OLDEST'].map(sort => `${originUrl}/series/${series}/episodes?page=1&sort=${sort}&max_limit=20`),
  (answer: { data: { episodes: Row[] } }) => answer.data.episodes,
  row => row.id,
)

const unitsOf = (id: string, rows: Row[]) => {
  const language = languageOf(id)
  const numbers = numberUnits(rows.map(row => ({ title: row.title, sequence: row.scene })))
  return rows.map((row, index) => makeUnit({
    origin,
    id: `${id}-${row.id}`,
    mediaUri: `${origin}:${id}`,
    unit: 'CHAPTER',
    ...numbers[index],
    access: accessOf(row),
    language,
    url: `${originUrl}/episode/${row.id}`,
    titles: [{ language, title: row.title }],
    thumbnails: row.thumb_url ? [{ url: row.thumb_url }] : [],
    releaseDate: row.publish_date,
  }))
}

// an id is the slug of its link with each `-` turned to `_` (src/sources/reading/links.ts)
const slugOf = (id: string) => id.slice(languageOf(id).length + 1).replaceAll('_', '-')

/** Read one edition independently of the tab's remembered series and the reader's session. */
export const publicUnits = async (id: string, ctx: Pick<ExtractorServerContext, 'fetch'>) => {
  const series = await lookupSeries(slugOf(id), ctx)
  return series ? unitsOf(id, await listOf(series, ctx)) : []
}

export const resolvers = readingResolvers(origin, (ids, ctx) => answerSeries(
  origin,
  ids,
  id => seriesOf(slugOf(id), ctx),
  async (id, series) => unitsOf(id, await listOf(series, ctx)),
))
