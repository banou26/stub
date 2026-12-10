import type { ExtractorDefinition, ExtractorServerContext } from '../../worker/extractor'
import type { EpisodeAccess } from '../../generated/schema/types.generated'

import { decodeEntities } from '../entities'
import { READING_SITES, type ReadingSite } from '../reading/sites'
import { fetchListed, languageOf, makeReadingMedia, makeUnit, numberUnits, readingResolvers } from '../reading/units'
import { sameAs } from '../utils'

type Purchase = { is_free: boolean, rentable_via_ticket: boolean, unavailable: boolean }
type Row = { readable_product_id: string, title: string, display_open_at: string, viewer_uri: string, thumbnail_uri: string | null, purchase_info: Purchase }

// An episode page names its series in an attribute: <script id='episode-json' data-value='{&quot;readableProduct...'>
const EPISODE_JSON = /<script id='episode-json'[^>]*data-value='([^']*)'/

// `status` is null on every row of Tonari no Young Jump, so access is read off `purchase_info` alone
const accessOf = (purchase: Purchase): EpisodeAccess => purchase.is_free ? 'NONE' : purchase.rentable_via_ticket ? 'ACCOUNT' : 'PAID'

const readSeries = async (site: ReadingSite, episode: string, ctx: ExtractorServerContext) => {
  const response = await fetchListed(ctx, `https://${site.host}/episode/${episode}`)
  if (!response) return undefined
  const json = EPISODE_JSON.exec(await response.text())?.[1]
  if (!json) throw new Error(`${site.origin} episode ${episode} names no series`)
  // a page whose series is null settles with no unit, kept as such for the tab like any other answer
  return (JSON.parse(decodeEntities(json)) as { readableProduct: { series: { id: string } | null } }).readableProduct.series?.id
}

// An episode's series never changes, so each is read once a tab; a failed read is asked again
const seriesIds = new Map<string, Promise<string | undefined>>()
const seriesOf = (site: ReadingSite, episode: string, ctx: ExtractorServerContext) => {
  const key = `${site.origin}:${episode}`
  const known = seriesIds.get(key) ?? readSeries(site, episode, ctx).catch((error: unknown) => {
    seriesIds.delete(key)
    throw error
  })
  seriesIds.set(key, known)
  return known
}

// Two windows of 50 rows, the newest and the first, oldest first and each row once: 3 requests a series, however
// long. Sunday Webry lists chapters it no longer offers, `unavailable`, which no row here links to.
const listOf = async (site: ReadingSite, series: string, ctx: ExtractorServerContext) => {
  const windows = await Promise.all(['desc', 'asc'].map(async order => {
    const response = await fetchListed(ctx, `https://${site.host}/api/viewer/pagination_readable_products?type=episode&aggregate_id=${series}&sort_order=${order}&offset=0`)
    return response && await response.json() as Row[]
  }))
  const [newest, first] = windows
  if (!newest || !first) return []
  const rows = new Map([...first, ...newest.reverse()].map(row => [row.readable_product_id, row]))
  return [...rows.values()].filter(row => !row.purchase_info.unavailable)
}

const unitsOf = (site: ReadingSite, id: string, rows: Row[]) => {
  const language = languageOf(id)
  const numbers = numberUnits(rows.map(row => ({ title: row.title })))
  return rows.map((row, index) => makeUnit({
    origin: site.origin,
    id: `${id}-${row.readable_product_id}`,
    mediaUri: `${site.origin}:${id}`,
    unit: 'CHAPTER',
    ...numbers[index],
    access: accessOf(row.purchase_info),
    language,
    url: row.viewer_uri,
    titles: [{ language, title: row.title }],
    thumbnails: row.thumbnail_uri ? [{ url: row.thumbnail_uri }] : [],
    releaseDate: row.display_open_at,
  }))
}

// A work in several parts links an episode of each, one series a part. Each series is answered once, on the first id
// naming it, and the answer is one media whose other parts are its SAME_AS handles, each with its own units.
const answer = async (site: ReadingSite, ids: string[], ctx: ExtractorServerContext) => {
  const named = await Promise.all(ids.map(async id => ({ id, series: await seriesOf(site, id.slice(id.indexOf('.e') + 2), ctx) })))
  const [first, ...others] = await Promise.all(named
    .filter(({ series }, index) => series && named.findIndex(other => other.series === series) === index)
    .map(async ({ id, series }) => makeReadingMedia({ origin: site.origin, id, episodes: unitsOf(site, id, await listOf(site, series!, ctx)) })))
  return first ? { ...first, handles: others.map(sameAs) } : null
}

const gigaviewerSource = (site: ReadingSite): ExtractorDefinition => ({
  origin: site.origin,
  name: site.name,
  icon: site.icon,
  originUrl: `https://${site.host}`,
  isApiOnly: false,
  supportedUris: [site.origin],
  resolvers: readingResolvers(site.origin, (ids, ctx) => answer(site, ids, ctx)),
})

/** A source for each site of the shared reader, under its own origin and name, all reading alike. */
export const sources = READING_SITES.filter(site => site.family === 'gigaviewer').map(gigaviewerSource)
