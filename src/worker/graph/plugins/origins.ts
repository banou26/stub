/**
 * The per-origin tables `plugin:profile` reads when a source declares nothing (5.4 P0).
 *
 * ONE FILE for all of them, because each is a CONSTANT STANDING IN FOR A PER-CLAIM PROPERTY: the
 * declared fields of 4.6 (`startDatePrecision`, `episodeCountKind`, `episodeNumberSpace`, and
 * `PluginSourceMeta`'s `countKind`, `folding`, `retranslates`, `showLevel`) are what eventually
 * replace them, one source at a time, and a table that is scattered cannot be retired. The failure
 * mode of a wrong entry is stated in 5.4 P0: it is one line here, and a full pass recomputes every
 * dependent plugin.
 *
 * READ ORDER, and it matters: a field the row itself declares wins, then the table below, then the
 * default. An origin the declared count table does not name, which is every remote plugin source
 * today, counts a list (`listLength`): an index plugin counted 120 releases as the episodes of a
 * twelve episode run (2026-09-09), which is what a declared `countKind` exists to stop.
 *
 * Every token here is the origin as the extractor stamps it, not the directory it lives in:
 * crunchyroll is `cr`, justwatch is `jw`, unogs is `nf`, jikan is `mal`.
 */
import { READING_SITES } from '../../../sources/reading/sites'

/**
 * Origins whose every id names a CONTAINER, so the effective scope is CONTAINER before any answer.
 *
 * `imdb` (`db.ts:42`), `trakt` (`trakt/extractor.ts:95`), `tvdb` (`tvdb/extractor.ts:76`) and
 * `paramount` (`paramount/extractor.ts:54`). NOT omdb and NOT watchmode, which both mint a RUN for a
 * film (`omdb/extractor.ts:79`, `watchmode/extractor.ts:174-175`), so adding either here would stamp
 * every film they answer as a container.
 */
export const SHOW_LEVEL_ORIGINS = new Set(['imdb', 'trakt', 'tvdb', 'paramount'])

/**
 * Origins that fold cours into seasons, so one of their season rows can hold two of our runs.
 *
 * `crunchyroll/extractor.ts:435-438`, `unogs/extractor.ts:849-850`, `justwatch/extractor.ts:673`.
 * Read by the count guards of 5.2 (7 and 8), which land in step 2b.
 */
export const FOLDING_ORIGINS = new Set(['cr', 'nf', 'jw'])

/**
 * Origins that commission their own episode titles rather than republishing the broadcaster's.
 *
 * Netflix only, and measured: 4 exact matches of 25, with the best WRONG pair at 0.5463 sitting above
 * its true pair at 0.4537 (2026-09-10). JustWatch republishing provider titles is unmeasured and is
 * deliberately not flagged here, because a guess in this table is a guess in every rule that reads it.
 */
export const RETRANSLATING_ORIGINS = new Set(['nf'])

/**
 * Origins whose `episodeCount` is a figure the source PUBLISHES rather than the length of a list it
 * fetched. Every other origin counts a list (`countReadingOf`), and an empty list is `none`, never 0,
 * which is the rule that kept `foldVetoed` from refusing every candidate season (2026-09-09).
 *
 * mal `data.episodes`, anilist `episodes`, anizip `episodeCount`, offline `record.ep`, omdb (a single
 * season or a film), livechart the `12 eps` a season page card prints (it fetches no episode list).
 * NOT justwatch: its count is the episodes out in its own season, and its season can be one part
 * of a run, so Lupin's season 1 read JustWatch's 5 episode Part 1 over TMDB's 10 (2026-11-02). A
 * Crunchyroll SEARCH row's `series_metadata.episode_count` is also a published figure while
 * Crunchyroll's own list is a length, and that distinction is per answer rather than per origin, so a
 * declared `episodeCountKind` is what separates the two (4.6).
 */
export const DECLARED_COUNT_ORIGINS = new Set(['mal', 'anilist', 'anizip', 'offline', 'omdb', 'livechart'])

/**
 * The numbering space an origin's episode numbers live in (5.4 P0, `EpisodeProfile.numberSpace`).
 *
 * `entry` is anizip's map key (`anizip/extractor.ts:78-96`) and `position` is unogs's list index
 * (`unogs/extractor.ts:294,500`). Every other origin numbers within a season, which is the default a
 * caller applies when this table is silent, and a declared `episodeNumberSpace` overrides both.
 */
export const NUMBER_SPACE_ORIGINS: Record<string, 'entry' | 'position'> = { anizip: 'entry', nf: 'position' }

/**
 * Origins KNOWN to build a start date out of a bare year or a bare month, so their day never stands in
 * for a year or a month another member names (`aggregateFields`, and `aggregate.ts` in the old store).
 * kitsu writes a month it knows as its first or last day (`2027-10-01`, `2027-10-31`) and a year as
 * `2027-01-01` or `2027-12-31` (read 2026-10-17). Every other source writes a year or a month alone as
 * `YYYY` or `YYYY-MM`; the catalogues templated `YYYY-01-01` until 2026-10-17, and rows they stored then
 * still do.
 *
 * The date rule of 5.4 P0 does not read it: a parsed `startDate` whose UTC day-of-month is 1 reads as
 * `month-or-year` for EVERY origin until that origin declares `startDatePrecision`, because a coerced
 * date is spelled as a full day, so a shape test would admit it to the 45 day veto. The profile's own
 * test walks this list, so that rule is proven to fire for each of them rather than for the one origin
 * a fixture happened to use.
 */
export const COERCING_ORIGINS = new Set(['kitsu'])

/** The reading platforms' origins: an id of one names a book's edition, or one part of it, on that platform. */
export const READING_ORIGINS = new Set(READING_SITES.map(site => site.origin))

/**
 * What each first-party origin's OWN payload can name, as the origins of the ids it builds handles
 * from. The ingest's provenance fallback reads it (`../ingest.ts`, `provenanceOf`).
 *
 * WHY IT EXISTS. `buildHandlesFromUri` stamps `provenance: 'address'` from 2026-09-12, but every
 * recording made before that carries no stamp, and so does any remote plugin source that never
 * learns to send one. A claimer whose own data cannot carry the target's id space is echoing the
 * address back: Netflix publishes no AniList id anywhere, so `nf` naming `anilist:X` came from the
 * uri it was asked about and nowhere else. That is the fallback, and this table is its premise.
 *
 * WHAT COUNTS AS NATIVE: a handle built from a field of the source's own response, or from a url that
 * response carried. A handle from `buildHandlesFromUri` or added by `mergeHandles` never counts, which
 * is the whole distinction being drawn.
 *
 * AN ORIGIN ABSENT FROM THIS TABLE IS TRUSTED, and that is the safe direction: the fallback can only
 * narrow origins whose extractor was read line by line, so a remote plugin source, a new first-party
 * source, or anything else unread keeps `source` and is decided by the guards as before. Adding a
 * wrong entry costs a real claim, so an origin goes in only with the line that builds the handle.
 *
 * DELIBERATELY ABSENT, each for its own reason rather than by omission:
 * - `offline`: its SAME_AS is `seed` before the fallback is reached, so no claim of its ever reaches
 *   the lookup.
 * - `imdb`, `anidb`, `amazon`, `disney`, `hbo`, `hulu`, `peacock`, `fubo`, `paramount`, and the link-only
 *   origins JustWatch's offers name (`hidive`, `tubi`, `roku`, `pluto`, `plex`, `hoopla`, `starz`,
 *   `amcplus`, `philo`): read, and each builds no handle at all, so no claim of theirs ever reaches the lookup.
 *
 * Every entry was read off the extractor on 2026-09-12; the citation is the line that mints the handle.
 */
export const NATIVE_ID_SPACES: Record<string, Set<string>> = {
  // jikan: the AniDB id off the title page's AniDB link, and anizip keyed on that same anidb id (`jikan:93,94`)
  mal: new Set(['anidb', 'anizip']),
  // `idMal` (`anilist:586`), and the Crunchyroll series and reading platform editions its own externalLinks name
  // (`anilist:227-251`)
  anilist: new Set(['mal', 'cr', ...READING_ORIGINS]),
  // `mappings.mal_id` and `mappings.anilist_id` (`anizip:24,29`), and its tmdb, tvdb and imdb ids as links (`anizip:36-38`)
  anizip: new Set(['mal', 'anilist', 'tmdb', 'tvdb', 'imdb']),
  // the `mappings` relationship (`kitsu:70,71`) and the streaming links of `kitsu/stream-id.ts:22-29`
  kitsu: new Set(['anilist', 'mal', 'cr', 'nf', 'hulu', 'disney', 'amazon', 'hbo']),
  // `ids.imdb`, `ids.mal`, `ids.anilist`, `ids.kitsu` (`simkl:123-126`)
  simkl: new Set(['imdb', 'mal', 'anilist', 'kitsu']),
  // `ids.imdb` only; tmdb is refused at the source because it cannot scope one (`trakt:110-121`)
  trakt: new Set(['imdb']),
  // `remoteIds`, mapped by `HANDLE_ORIGINS` (`tvdb:25,41`)
  tvdb: new Set(['imdb', 'tmdb']),
  // `externals.imdb` (`tvmaze:74`)
  tvmaze: new Set(['imdb']),
  // the row IS an imdb id, minted beside itself (`omdb:53`)
  omdb: new Set(['imdb']),
  // `imdbId` and `tmdbId` (`watchmode:153-155`) plus the stream hosts of `watchmode:67-74`
  watchmode: new Set(['imdb', 'tmdb', 'cr', 'nf', 'hulu', 'disney', 'amazon', 'hbo']),
  // the offer deep links through `PACKAGE_ORIGIN_MAP` (`justwatch/id.ts:80-86`, minted at
  // `justwatch:697`), plus its own show container (`justwatch:832`), the title page's
  // `externalIds.tmdbId` as a link (`justwatch:848`) and a show's `externalIds.imdbId` as one (`justwatch:842`).
  // NOT `omdb`, though a film names its own (`justwatch:846`): a recorded season echoing its show's `omdb:` id off the
  // address carries no stamp, and would read as JustWatch's own and join the show
  // (tests/unit/worker/graph/episode-named-as-media.test.ts). Read as an address, the film's claim still has IMDb asked.
  jw: new Set([
    'cr', 'nf', 'disney', 'amazon', 'appletv', 'hulu', 'hbo', 'peacock', 'paramount', 'fubo',
    'hidive', 'tubi', 'roku', 'pluto', 'plex', 'hoopla', 'starz', 'amcplus', 'philo', 'jw', 'tmdb', 'imdb',
  ]),
  // the four that build no handle from their own payload. Empty rather than absent because each one
  // DOES emit handles, every one of them rebuilt from the asked uri: `cr:581`, `unogs:1163,1196`,
  // `appletv:539,552`. tmdb mints none by either route and is here as the read control
  cr: new Set(),
  nf: new Set(),
  appletv: new Set(),
  tmdb: new Set(),
}

/**
 * The origins whose extractor REBUILDS handles out of the asked aggregated uri, so an unstamped claim
 * of theirs can be an echo of the address at all.
 *
 * The gate on the ingest's provenance fallback, and it is what makes that inference valid rather than
 * merely usual. "This claimer cannot carry that id space, so it came from the address" only follows
 * for a claimer that reads the address; for anything else the honest conclusion is a mapping path
 * nobody read, and the claim keeps `source`. The table above stays complete so this set can grow the
 * day another extractor starts rebuilding.
 *
 * The four, each at the line that rebuilds: `appletv/extractor.ts:539,552` and
 * `unogs/extractor.ts:1163,1196` and `crunchyroll/extractor.ts:581` replace the handle list wholesale,
 * `justwatch/extractor.ts:1095,1159` appends through `mergeHandles`.
 *
 * IT COSTS NOTHING ON REAL DATA, measured over all 8556 rows of the recorded season (2026-09-12):
 * every claim a non-echoing origin makes is already inside its own set, and the echoing four are
 * exactly where the outsiders are.
 *
 *     anilist -> mal 255, cr 37          kitsu -> anilist 214, mal 202, cr 44, nf 4, hulu 2
 *     anizip  -> mal 79, anilist 78      offline -> mal 158, anilist 133, kitsu 107, anidb 1
 *     jw      -> nf 74, disney 46, cr 20, hulu 10, amazon 7, paramount 1, hbo 1, fubo 1, jw 123
 *     jw      -> offline 143, kitsu 130, mal 128, anilist 125, anizip 66   ECHOES
 *     nf      -> mal 144, offline 132, kitsu 131, anilist 118, anizip 57, jw 34, cr 22, paramount 1
 *     cr      -> offline 55, mal 53, anilist 52, kitsu 52, anizip 21, jw 11, nf 9
 *
 * jikan (`mal`) emits no handle at all in that recording, and neither does tmdb, tvmaze, trakt,
 * simkl, tvdb, omdb or watchmode: they answered nothing that carried one.
 */
export const ADDRESS_ECHOING_ORIGINS = new Set(['cr', 'nf', 'appletv', 'jw'])

/** What a row is: a work you watch or a work you read. No SAME_AS or PART_OF joins two media. */
export type Medium = 'VIDEO' | 'BOOK'

/** The catalogues whose every id names a book. */
export const BOOK_CATALOGUES = new Set(['malmanga'])

/**
 * Reading platforms no source answers for yet, named a release ahead of their rows in `READING_SITES`, so a tab still
 * open on this version reads an address holding one of their ids as a book. Nothing lists them, asks them or mints an
 * id of theirs.
 */
const NEXT_READING_ORIGINS = ['tapas', 'naver']

/**
 * Origins whose every id names a book: the catalogues, the reading platforms and the next release's. AniList names both
 * media, so its rows are read by type.
 */
export const BOOK_ORIGINS = new Set([...BOOK_CATALOGUES, ...READING_ORIGINS, ...NEXT_READING_ORIGINS])

/** A book type, and the category it files under (a one-shot is filed under MANGA). */
export const BOOK_CATEGORY_OF: Record<string, string> = { MANGA: 'MANGA', ONE_SHOT: 'MANGA', NOVEL: 'NOVEL' }

/** The categories a book is filed under. */
export const BOOK_CATEGORIES = [...new Set(Object.values(BOOK_CATEGORY_OF))]

/** The category a book `type` (or a relation's format, AniList's same words) files under, and nothing for any other. */
export const bookCategoryOf = (type: unknown): string | undefined =>
  typeof type === 'string' && Object.hasOwn(BOOK_CATEGORY_OF, type) ? BOOK_CATEGORY_OF[type] : undefined

// a comic from Korea or China is read as a webtoon, a word for the reader and not a category of its own
const WEBTOON_COUNTRIES = ['KR', 'CN']

/** Whether a book is a webtoon: a comic told in chapters (MANGA, never a one-shot) from Korea or China. */
export const isWebtoon = ({ type, countryOfOrigin }: { type?: string | null, countryOfOrigin?: string | null }) =>
  type === 'MANGA' && WEBTOON_COUNTRIES.includes(countryOfOrigin ?? '')

/** A row's medium, from its origin and its own `type`. Everything that is not a book is VIDEO. */
export const mediumOf = (origin: string, type?: unknown): Medium =>
  BOOK_ORIGINS.has(origin) || bookCategoryOf(type) ? 'BOOK' : 'VIDEO'

/** The media `plugin:title` pairs. */
export const TITLE_MEDIA = new Set<Medium>(['VIDEO'])
