// Which media the homepage hero can be built from, and which one it holds. No app imports, so the rules
// are tested without rendering the hero.

/** Only the parts of a media the hero reads. Deliberately structural, so any source can satisfy it. */
export type TheaterCandidate = {
  _id?: string | null
  uri?: string | null
  titles?: readonly { title?: string | null, score?: number | null }[] | null
  shortDescriptions?: readonly { shortDescription?: string | null, score?: number | null }[] | null
  trailers?: readonly unknown[] | null
  banners?: readonly unknown[] | null
  handles?: readonly { relation: string, node: { uri: string } }[] | null
}

/** The listing's id for a media. A merge can retire it, so the hero does not find its show by it alone. */
export const theaterKey = (media: TheaterCandidate): string => media._id ?? media.uri ?? ''

/** Whether `media` has a handle of `relation` to one of the sources `held` is (its SAME_AS handles). */
const linksTo = (media: TheaterCandidate, held: TheaterCandidate, relation: string): boolean => {
  const sources = held.handles?.filter(handle => handle.relation === 'SAME_AS').map(handle => handle.node.uri) ?? []
  return !!media.handles?.some(handle => handle.relation === relation && sources.includes(handle.node.uri))
}

/**
 * Whether `media` is the show `held` is: the same id, or a source in common. The id is the cluster's,
 * and a merge of two clusters of one show retires one of them, while the merged card keeps every
 * source of both.
 */
export const isSameShow = (media: TheaterCandidate, held: TheaterCandidate): boolean =>
  theaterKey(media) === theaterKey(held) || linksTo(media, held, 'SAME_AS')

/**
 * Whether `media` is a season the listing draws in the place of the show `held` is (section 6.1 of
 * the representation design, `inAnswerOrder`): it shares no source with the show, only a PART_OF
 * handle to one. A sibling season, PART_OF the same show, is not one.
 */
export const standsInFor = (media: TheaterCandidate, held: TheaterCandidate): boolean => linksTo(media, held, 'PART_OF')

/**
 * The media the hero can render, best first.
 *
 * The hero shows a title, a short description, and autoplays a trailer when there is one. So those
 * are the things to select on.
 *
 * It used to gate on `score >= 0.8` instead, which was never a quality measure: `score` is the
 * source-confidence weight the store merges fields by, and 0.8 only ever meant "AniList (0.9) or
 * Jikan (0.9) is in this cluster". When both went down on 2026-08-16 every remaining record scored
 * Kitsu's 0.3, `aggregateMedia` takes the cluster MAX, and the hero silently rendered an empty shell
 * while the season row below it was full. Gating on the fields actually used cannot fail that way,
 * because a source that can fill the hero is by definition good enough for it.
 *
 * A trailer is preferred rather than required: with no trailer the hero still shows a title and a
 * description, which beats showing nothing.
 */
export const theaterCandidates = <T extends TheaterCandidate>(mediaNodes: readonly T[]): T[] => {
  const usable = mediaNodes.filter(media => media.titles?.length && media.shortDescriptions?.length)
  const withTrailer = usable.filter(media => media.trailers?.length)
  return withTrailer.length ? withTrailer : usable
}

/**
 * One listing the hero on stub.fkn.app draws on: `final` when no source better than the ones that filled it can come,
 * as for a listing JustWatch alone fills, so the hero does not wait for one.
 */
export type TheaterListing<T> = { nodes: readonly T[], final?: boolean }

/**
 * The media the hero picks from on stub.fkn.app, which draws on several listings, one per kind: each listing's
 * `theaterCandidates` that have a trailer or a banner (a book often has no trailer, and a poster stretched across the hero
 * is no banner), from the listing `start` (a fraction in [0, 1), drawn once per load) lands on, then the others in turn.
 * So each kind leads as many loads however many titles each lists, and a kind that lists none gives way to the next.
 * While the hero is `waiting` for a good source, the leading listing alone, and of it only what a good source filled
 * (`fromGoodSource`) unless it is `final`: every source of movies and series reads below a good one, so the anime or the
 * books would otherwise take nearly every load, and a final listing would draw nothing until the wait ends.
 */
export const mixedCandidates = <T extends TheaterCandidate>(listings: readonly TheaterListing<T>[], start: number, waiting: boolean): T[] => {
  const first = Math.floor(start * listings.length)
  return [...listings.slice(first), ...listings.slice(0, first)]
    .slice(0, waiting ? 1 : undefined)
    .flatMap(({ nodes, final }) => theaterCandidates(nodes)
      .filter(media => (media.trailers?.length || media.banners?.length) && (!waiting || final || fromGoodSource(media))))
}

/** What the hero reads of the browser's `navigator.connection`, where it has one. */
export type ConnectionReading = { effectiveType?: string, saveData?: boolean, downlink?: number }

/** The Network Information spec's bound for 2G, in Mbps: a downlink at or under it reads as 2G or slower. */
const SLOW_DOWNLINK_MBPS = 0.07

/**
 * Whether the hero plays no trailer on this connection: one the browser reads as 2G or slower, by its
 * effective type or by its downlink, or with data saving on. Not 3G: Chrome reads that from latency
 * alone, so a fast link with a 270 ms round trip is 3G, and so is one of 6 KB/s with 300 ms, which
 * reads a downlink of 0.05 (measured 2026-10-25, Chrome 155 under CDP network emulation).
 */
export const slowConnection = (connection: ConnectionReading | undefined): boolean =>
  !!connection?.saveData
  || ['slow-2g', '2g'].includes(connection?.effectiveType ?? '')
  || (!!connection?.downlink && connection.downlink <= SLOW_DOWNLINK_MBPS)

/**
 * How long a source connecting for the first time holds the hero's trailer back, from when one started.
 * A source that failed, and its retries, hold nothing: one that cannot connect (its files gone, not
 * installed, FKN unreachable) is retried for as long as the page is open. Measured 2026-10-15 on a
 * normal network, a source connected 0.7 to 2.1 s after it was added, and 9.8 s with each of its files
 * answering 8 s late.
 */
export const SOURCES_WAIT_MS = 10_000

/** How many of the candidates the hero picks between. Kept small so it stays a highlight reel. */
export const THEATER_POOL_SIZE = 10

/** Kitsu's score. Above it in the listing are AniList (0.8) and MyAnimeList (0.9), below it the bundle (0.2). */
const KITSU_SCORE = 0.3

/**
 * Whether a source better than Kitsu has filled this media, which is what the hero takes the owner's
 * "good quality source" to mean. Kitsu and the bundle often answer first, Kitsu with a one-line
 * placeholder synopsis ("The second season of ...") and an announcement trailer that YouTube may
 * refuse to embed where AniList's trailer for the same show plays (measured 2026-10-10). A source
 * answers a show's description and trailer together, so the leading description's score stands for both. Not the
 * title's: the bundle's title ranks as the source the build took it from (src/sources/offline/normalize.ts
 * `TITLE_SOURCES`), while its synopsis stays at the bundle's 0.2. The score is the one the viewer's merge order weighs
 * it at (Settings): a source moved into the first five places reads above Kitsu, Kitsu included (at the top its
 * description reads at MyAnimeList's 0.9), and one moved down to Kitsu's 0.3 reads as Kitsu does, as Crunchyroll does
 * once Simkl is moved above it.
 *
 * It decides when what the hero shows is final, and only for `THEATER_WAIT_MS` whether it shows anything.
 */
export const fromGoodSource = (media: TheaterCandidate): boolean => (media.shortDescriptions?.[0]?.score ?? 0) > KITSU_SCORE

/**
 * How long after it mounts the hero picks only among shows `fromGoodSource` accepts, rather than show
 * Kitsu's fields and replace them a second later. Measured on 26 cold loads 2026-10-10, AniList's
 * fields reached the listing 0.9 to 5.0 s after the hero mounted, and at most 3.8 s after in the loads
 * where Kitsu answered first. With AniList and Jikan both down, as on 2026-08-16, the hero fills from
 * Kitsu once this has passed.
 */
export const THEATER_WAIT_MS = 5000

/**
 * What the hero shows: `current` exactly as it was picked once a good source has filled it
 * (`fromGoodSource`), for as long as it is a candidate. Before that, the listing's node for the same
 * show (`isSameShow`), so a show Kitsu or the bundle filled takes AniList's fields when they merge in,
 * and is held from then on. While `current` or a season in its place (`standsInFor`) stays in
 * `listing`, `current` still holds even if a trailerless season drops it from `candidates`, provided
 * `current` already has trailers or no candidate does. Leaving `listing` (such as a category switch),
 * or a text-only `current` once any candidate gains trailers, replaces it with a random show from the
 * first `THEATER_POOL_SIZE` candidates. With no candidates at all, `current` stays, so the hero keeps
 * its text rather than going blank.
 *
 * Held rather than looked up again because sources keep merging into the listing for seconds after
 * it fills, and later data is not better data for the hero. Measured on cold loads 2026-10-10, 2.1
 * visible changes per load on anime.fkn.app: the pick's title, description or trailer swapped to
 * another source's in place (anizip's titles carry a year and backticks), and shows that gained a
 * trailer pushed the pick out of the pool, which re-picked.
 *
 * `pick` is injected so a test does not depend on Math.random, and `listing` defaults to
 * `candidates` for callers that pass no separate full listing.
 */
export const holdTheaterPick = <T extends TheaterCandidate>(
  candidates: readonly T[],
  current: T | undefined,
  pick: (limit: number) => number = limit => Math.floor(Math.random() * limit),
  listing: readonly TheaterCandidate[] = candidates
): T | undefined => {
  if (current) {
    const listed = candidates.find(media => isSameShow(media, current))
    if (listed) return fromGoodSource(current) ? current : listed
    const stillInListing = listing.some(media => isSameShow(media, current) || standsInFor(media, current))
    if (stillInListing && (Boolean(current.trailers?.length) || !candidates.some(media => media.trailers?.length))) {
      return current
    }
  }
  const pool = candidates.slice(0, THEATER_POOL_SIZE)
  if (!pool.length) return current
  return pool[Math.min(pool.length - 1, Math.max(0, pick(pool.length)))]
}
