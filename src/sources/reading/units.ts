import type { ExtractorServerContext } from '../../worker/extractor'
import type { Episode as GQLEpisode, EpisodeUnit, Media as GQLMedia, Resolvers } from '../../generated/schema/types.generated'

import { fromAggregatedUri, fromUri, isAggregatedUri, isUri } from '../../utils/uri'
import { makeEpisode, makeMedia, sameAs, type MediaHandleInput } from '../utils'

// A numeral after 第: ASCII digits, which full-width ones become under NFKC, or kanji
const NUMERAL = '(\\d+(?:\\.\\d+)?|[〇一二三四五六七八九十百千]+)'

// Where a title shows its number, tried in this order, each read off recorded titles (2026-12-08 to 2026-12-11):
// WEBTOON's leading count in Indonesian, Thai and Chinese (`002. Ep.01 ...`, `308 Ep.50 ...`, ` 011. Ep.02 ...`), where
// the `Ep.` after it is the story's own arc, as in Naver's `313. Ep.51 ...`; the shared reader's 第232話, 【第十六話(1)】,
// 第１３８話 and [第290話]; WEBTOON's `Episode 0 - Prologue`, `(S2) Ep. 313 - ...`, French and German `Ep.313` and
// Spanish `EP 313`; then Naver's `222화 - ...`
const MARKERS = [/^\s*(\d+(?:\.\d+)?)\.?(?:\s|$)/, new RegExp(`第${NUMERAL}話`), /\b(?:Episode|Ep\.?) ?(\d+(?:\.\d+)?)/i, /(\d+(?:\.\d+)?)화/]

// Words only a special's title shows, as WEBTOON's `Season 1 Afterword`, its Thai `311.5 บทส่งท้าย ซีซัน 1`, Sunday
// Webry's `おまけ`, Tapas's `Special Episode 21 (Series Finale)`, and Naver's side story `외전-20화`, counted on its own,
// and trailer `예고편` (2026-12-08, 2026-12-10 and 2026-12-11)
const SPECIAL_WORDS = ['afterword', 'บทส่งท้าย', 'おまけ', 'special episode', '외전', '예고편']

const isSpecial = (title: string) => SPECIAL_WORDS.some(word => title.normalize('NFKC').toLowerCase().includes(word))

const KANJI_DIGITS = '〇一二三四五六七八九'
const KANJI_POWERS: Record<string, number> = { 十: 10, 百: 100, 千: 1000 }

const kanjiValue = (numeral: string) => {
  let total = 0
  let digit = 0
  for (const char of numeral) {
    const power = KANJI_POWERS[char]
    if (!power) {
      digit = digit * 10 + KANJI_DIGITS.indexOf(char)
      continue
    }
    total += (digit || 1) * power
    digit = 0
  }
  return total + digit
}

/** The number a unit's title shows, decimals kept (`第115.5話`), or undefined for a special or a title that shows none. */
export const unitNumberOf = (title: string): number | undefined => {
  if (isSpecial(title)) return undefined
  const text = title.normalize('NFKC')
  const numeral = MARKERS.map(marker => marker.exec(text)?.[1]).find(Boolean)
  return numeral === undefined ? undefined : /\d/.test(numeral) ? Number(numeral) : kanjiValue(numeral)
}

/** A unit as its platform lists it: its title, and the platform's own count of it where the platform has one. */
export type ListedUnit = { title: string, sequence?: number }

/** A unit's number, and whether that number is its platform's own count, which never joins another platform's. */
export type UnitNumber = { unitNumber?: number, unitSequence?: true }

/**
 * The numbers of one platform's list, read oldest first.
 *
 * - **Once per list:** a number not above the highest given so far is given to no row, so the later parts of a chapter
 *   (`【第十六話(2)】`) and a stray re-post are specials, and two rows sharing a number always come from two platforms.
 * - **A restart:** a row showing 0 or 1 after a higher number (Tower of God's seasons) numbers the whole list by the
 *   platform's own count instead, or leaves it unnumbered when the platform keeps none.
 * - **An unnumbered first row:** the list's first row showing no number, just before a row showing 1, is chapter 0, as
 *   French WEBTOON's `Prologue` before its `Ep.1` is the `Episode 0 - Prologue` of the other editions, unless its title
 *   names a special, as Naver's trailer `예고편` before Tower of God's `1화` does: a special is never chapter 0. Such a
 *   list holds no other 0, since one after its 1 would be a restart.
 */
export const numberUnits = (units: readonly ListedUnit[]): UnitNumber[] => {
  let highest = -Infinity
  let restarts = false
  const numbers = units.map(({ title }): UnitNumber => {
    const number = unitNumberOf(title)
    if (number === undefined) return {}
    if (number <= 1 && number < highest) restarts = true
    if (number <= highest) return {}
    highest = number
    return { unitNumber: number }
  })
  if (restarts) return units.map(({ sequence }) => sequence === undefined ? {} : { unitNumber: sequence, unitSequence: true })
  const prologue = numbers[0]?.unitNumber === undefined && numbers[1]?.unitNumber === 1 && !isSpecial(units[0]!.title)
  return prologue ? [{ unitNumber: 0 }, ...numbers.slice(1)] : numbers
}

/** A book's unit: it never carries an episode, season or absolute number, which every video rule reads. */
export const makeUnit = (
  unit: Parameters<typeof makeEpisode>[0] & { unit: EpisodeUnit } & Partial<Record<'episodeNumber' | 'seasonNumber' | 'absoluteEpisodeNumber', never>>,
) => makeEpisode(unit)

/** A reading platform's answer for one of its ids: its units, and no titles, covers or count, which AniList's row has. */
export const makeReadingMedia = (media: { origin: string, id: string, episodes: GQLEpisode[], handles?: MediaHandleInput[] }) => makeMedia(media)

/** The language a reading id names, `en` of `en.2154`. */
export const languageOf = (id: string) => id.slice(0, id.indexOf('.'))

/** Every id of `origin` an address names, in id order: a book has an edition per language and a series per part. */
export const idsOf = (uri: string, origin: string) =>
  (isAggregatedUri(uri) ? fromAggregatedUri(uri)?.handleUrisValues ?? [] : isUri(uri) ? [fromUri(uri)] : [])
    .flatMap(handle => handle.origin === origin ? [handle.id] : [])

/**
 * A platform's answer to `url`, or undefined for a 404, which a rotted link answers and which settles with no unit.
 * Any other failure throws, so a list is answered whole or not at all. Every viewer sends the same request, with no
 * header of its own, so all of them share the relay's cached answer.
 */
export const fetchListed = async (ctx: Pick<ExtractorServerContext, 'fetch'>, url: string) => {
  const response = await ctx.fetch(url)
  if (response.status === 404) return undefined
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`)
  return response
}

/**
 * A platform's list read in two windows, at most two requests however long it is: `urls` are its newest window's
 * address, then its first window's, and `rowsOf` takes a window's rows, in the order asked, out of its answer. Answers
 * the rows oldest first, each once by `keyOf`, or none when either window is gone (a 404), as one window alone would
 * leave a gap. Any other failure throws, as `fetchListed`.
 */
export const readWindows = async <Answer, Row>(
  ctx: Pick<ExtractorServerContext, 'fetch'>,
  urls: readonly string[],
  rowsOf: (answer: Answer) => Row[],
  keyOf: (row: Row) => unknown,
): Promise<Row[]> => {
  const [newest, first] = await Promise.all(urls.map(async url => {
    const response = await fetchListed(ctx, url)
    return response && rowsOf(await response.json() as Answer)
  }))
  return newest && first ? [...new Map([...first, ...newest.reverse()].map(row => [keyOf(row), row])).values()] : []
}

/**
 * `read` kept for the tab, for what never changes, as the series an episode or an address names: each key is read
 * once, and its answer kept, a 404's included; a read that failed is asked again on the next ask.
 */
export const keptForTab = <T>(read: (key: string, ctx: ExtractorServerContext) => Promise<T>) => {
  const kept = new Map<string, Promise<T>>()
  return (key: string, ctx: ExtractorServerContext) => {
    const known = kept.get(key) ?? read(key, ctx).catch((error: unknown) => {
      kept.delete(key)
      throw error
    })
    kept.set(key, known)
    return known
  }
}

/**
 * The answer to `ids` of `origin`, each naming a series through `seriesOf`, which settles undefined for an id naming none
 * (a 404): each series listed once, by `unitsOf`, on the first id naming it, as one media whose other series are its
 * SAME_AS handles, each with its own units; null when no id names one. A work in several parts names a series a part.
 */
export const answerSeries = async (
  origin: string,
  ids: readonly string[],
  seriesOf: (id: string) => Promise<string | undefined>,
  unitsOf: (id: string, series: string) => Promise<GQLEpisode[]>,
): Promise<GQLMedia | null> => {
  const named = await Promise.all(ids.map(async id => ({ id, series: await seriesOf(id) })))
  const [first, ...others] = await Promise.all(named
    .filter(({ series }, index) => series && named.findIndex(other => other.series === series) === index)
    .map(async ({ id, series }) => makeReadingMedia({ origin, id, episodes: await unitsOf(id, series!) })))
  return first ? { ...first, handles: others.map(sameAs) } : null
}

/**
 * A reading source's resolvers: asked about a book with `units`, which only a book's preview and page send, and an
 * address naming ids of `origin`, it answers those ids; anything else gets nothing, before any request.
 */
export const readingResolvers = (origin: string, answer: (ids: string[], ctx: ExtractorServerContext) => Promise<GQLMedia | null>): Resolvers => ({
  Subscription: {
    media: {
      subscribe: async function*(_, { input: { uri, units } }, ctx: ExtractorServerContext) {
        const ids = units && uri ? idsOf(uri, origin) : []
        yield {
          media: ids.length
            ? await answer(ids, ctx).catch((error: unknown) => {
              console.error(`${origin} ${ids.join()} failed`, error)
              return null
            })
            : null,
        }
      },
    },
  },
})
