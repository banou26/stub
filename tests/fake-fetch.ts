import type { FetchInit } from '../src/worker/backoff'

import { parseSeasonKey } from '../src/sources/offline/normalize'
import { mediaSeasonNow } from '../src/sources/season'

import BEBOP from './fixtures/credits/anilist-bebop.json'
import BREAKING_BAD from './fixtures/credits/imdb-breaking-bad.json'
import BEBOP_MAL_CREDITS from './fixtures/credits/mal-bebop.html?raw'
import FRIEREN_THEMES from './fixtures/themes/animethemes-frieren.json'
import POPULAR_MOVIES from './fixtures/justwatch/popular-movies.json'
import POPULAR_SHOWS from './fixtures/justwatch/popular-shows.json'
import PRIME_COUNTRIES from './fixtures/justwatch/prime-countries.json'
import TED_LASSO from './fixtures/justwatch/ted-lasso.json'
import FRIEREN_SEASONS from './fixtures/tmdb/seasons-frieren.html?raw'
import SQUID_GAME_SEASONS from './fixtures/tmdb/seasons-squid-game.html?raw'
import FRIEREN_SHOW from './fixtures/tmdb/show-frieren.html?raw'
import SQUID_GAME_SHOW from './fixtures/tmdb/show-squid-game.html?raw'
import BEBOP_MAL from './unit/sources/jikan/__fixtures__/mal-anime-1.html?raw'
import MONOGATARI_MAL from './unit/sources/jikan/__fixtures__/mal-anime-61968.html?raw'
import WATCHMODE_BREAKING_BAD from './unit/sources/watchmode/__fixtures__/quick-search-breaking-bad.json'
import WATCHMODE_COBOL_JOB from './unit/sources/watchmode/__fixtures__/title-details-01670721.json'
import CHAINSAW_MAN from './unit/sources/anilist/__fixtures__/anilist-manga-105778.json'
import MUSHOKU_NOVEL from './unit/sources/anilist/__fixtures__/anilist-novel-85470.json'
import OMNISCIENT_READER from './unit/sources/anilist/__fixtures__/anilist-webtoon-119257.json'
import ONE_SHOT from './unit/sources/anilist/__fixtures__/anilist-one-shot-136807.json'
import SOLO_LEVELING from './unit/sources/anilist/__fixtures__/anilist-webtoon-105398.json'
import CHAINSAW_PART_1 from './fixtures/gigaviewer/jumpplus-episode-10834108156650024834.html?raw'
import CHAINSAW_PART_2 from './fixtures/gigaviewer/jumpplus-episode-3270375685341574016.html?raw'
import LOOK_BACK_EPISODE from './fixtures/gigaviewer/jumpplus-episode-3269754496401369355.html?raw'
import CHAINSAW_PART_1_FIRST from './fixtures/gigaviewer/jumpplus-list-10834108156650024830-asc.json'
import CHAINSAW_PART_1_NEWEST from './fixtures/gigaviewer/jumpplus-list-10834108156650024830-desc.json'
import CHAINSAW_PART_2_FIRST from './fixtures/gigaviewer/jumpplus-list-3270375685341574005-asc.json'
import CHAINSAW_PART_2_NEWEST from './fixtures/gigaviewer/jumpplus-list-3270375685341574005-desc.json'
import LOOK_BACK_LIST from './fixtures/gigaviewer/jumpplus-list-3269754496401369347-desc.json'
import OMNISCIENT_DE from './fixtures/webtoon/omniscient-reader-de.json'
import OMNISCIENT_EN from './fixtures/webtoon/omniscient-reader-en.json'
import OMNISCIENT_ES from './fixtures/webtoon/omniscient-reader-es.json'
import OMNISCIENT_FR from './fixtures/webtoon/omniscient-reader-fr.json'
import OMNISCIENT_ID from './fixtures/webtoon/omniscient-reader-id.json'
import OMNISCIENT_TH from './fixtures/webtoon/omniscient-reader-th.json'
import OMNISCIENT_ZH from './fixtures/webtoon/omniscient-reader-zh.json'
import UNKNOWN_TITLE from './fixtures/webtoon/unknown-title.json'
import WEBTOON_CHAPTERS from './fixtures/webtoon/pages/answers.json'
import BASTARD_1 from './fixtures/webtoon/pages/bastard-1.html?raw'
import WEBTOON_NOT_FOUND from './fixtures/webtoon/pages/not-found.html?raw'
import OMNISCIENT_DE_309 from './fixtures/webtoon/pages/omniscient-reader-de-309.html?raw'
import OMNISCIENT_EN_315 from './fixtures/webtoon/pages/omniscient-reader-en-315.html?raw'
import OMNISCIENT_EN_316 from './fixtures/webtoon/pages/omniscient-reader-en-316.html?raw'
import OMNISCIENT_ES_315 from './fixtures/webtoon/pages/omniscient-reader-es-315.html?raw'
import OMNISCIENT_FR_315 from './fixtures/webtoon/pages/omniscient-reader-fr-315.html?raw'
import OMNISCIENT_ID_315 from './fixtures/webtoon/pages/omniscient-reader-id-315.html?raw'
import OMNISCIENT_TH_315 from './fixtures/webtoon/pages/omniscient-reader-th-315.html?raw'
import OMNISCIENT_ZH_315 from './fixtures/webtoon/pages/omniscient-reader-zh-315.html?raw'
import TOWER_OF_GOD_653 from './fixtures/webtoon/pages/tower-of-god-653.html?raw'
import SOLO_LEVELING_SERIES from './fixtures/tapas/series-solo-leveling-comic.html?raw'
import SOLO_LEVELING_NEWEST from './fixtures/tapas/episodes-202473-newest.json'
import SOLO_LEVELING_OLDEST from './fixtures/tapas/episodes-202473-oldest.json'
import TAPAS_EPISODES from './fixtures/tapas/pages/answers.json'
import TAPAS_NOT_FOUND from './fixtures/tapas/pages/not-found.html?raw'
import SOLO_LEVELING_0 from './fixtures/tapas/pages/solo-leveling-2095753.html?raw'
import SOLO_LEVELING_0_AGAIN from './fixtures/tapas/pages/solo-leveling-2095753-again.html?raw'
import SOLO_LEVELING_4 from './fixtures/tapas/pages/solo-leveling-2099909.html?raw'
import SOLO_LEVELING_SPECIAL_21 from './fixtures/tapas/pages/solo-leveling-2860622.html?raw'
import VILLAINS_PROLOGUE from './fixtures/tapas/pages/villains-1901076.html?raw'
import NAVER_CHAPTERS from './fixtures/naver/pages/answers.json'
import OMNISCIENT_KO_314 from './fixtures/naver/pages/omniscient-reader-314.html?raw'
import OMNISCIENT_KO_316 from './fixtures/naver/pages/omniscient-reader-316.html?raw'
import OMNISCIENT_NAVER_NEWEST from './fixtures/naver/list-747269-desc.json'
import OMNISCIENT_NAVER_FIRST from './fixtures/naver/list-747269-asc.json'

const FRIEREN_IDS = { themoviedb_id: '209867', thetvdb_id: 424536, imdb_id: 'tt22248376' }

// the shared reader's recorded pages and windows (tests/fixtures/gigaviewer) of Chainsaw Man's two parts and Look Back,
// Tapas's (tests/fixtures/tapas) of Solo Leveling's comic, and Naver Webtoon's (tests/fixtures/naver) of Omniscient Reader
const JUMPPLUS = 'https://shonenjumpplus.com'
const windowsOf = (series: string, desc: unknown, asc: unknown) => Object.fromEntries((['desc', 'asc'] as const).map((order, index) =>
  [`${JUMPPLUS}/api/viewer/pagination_readable_products?type=episode&aggregate_id=${series}&sort_order=${order}&offset=0`, JSON.stringify([desc, asc][index])]))
const READING_PAGES: Record<string, string> = {
  [`${JUMPPLUS}/episode/10834108156650024834`]: CHAINSAW_PART_1,
  [`${JUMPPLUS}/episode/3270375685341574016`]: CHAINSAW_PART_2,
  [`${JUMPPLUS}/episode/3269754496401369355`]: LOOK_BACK_EPISODE,
  ...windowsOf('10834108156650024830', CHAINSAW_PART_1_NEWEST, CHAINSAW_PART_1_FIRST),
  ...windowsOf('3270375685341574005', CHAINSAW_PART_2_NEWEST, CHAINSAW_PART_2_FIRST),
  ...windowsOf('3269754496401369347', LOOK_BACK_LIST, LOOK_BACK_LIST),
  'https://tapas.io/series/solo-leveling-comic': SOLO_LEVELING_SERIES,
  'https://tapas.io/series/202473/episodes?page=1&sort=NEWEST&max_limit=20': JSON.stringify(SOLO_LEVELING_NEWEST),
  'https://tapas.io/series/202473/episodes?page=1&sort=OLDEST&max_limit=20': JSON.stringify(SOLO_LEVELING_OLDEST),
  'https://comic.naver.com/api/article/list?titleId=747269&page=1&sort=DESC': JSON.stringify(OMNISCIENT_NAVER_NEWEST),
  'https://comic.naver.com/api/article/list?titleId=747269&page=1&sort=ASC': JSON.stringify(OMNISCIENT_NAVER_FIRST),
}
// WEBTOON's recorded lists by title (tests/fixtures/webtoon), every other title answered as WEBTOON answers one it lacks
const WEBTOON_LISTS: Record<string, unknown> = { 2582: OMNISCIENT_DE, 2154: OMNISCIENT_EN, 2208: OMNISCIENT_ES, 2175: OMNISCIENT_FR, 2109: OMNISCIENT_ID, 2106: OMNISCIENT_TH, 2089: OMNISCIENT_ZH }
// Spec Two Readers borrows the shape of the episode lists. Its numbering and addresses are made here.
for (const [language, id] of [['en', 900161], ['fr', 900162]] as const) {
  WEBTOON_LISTS[id] = { result: { episodeList: [1, 2, 3, 4, 5].map(number => ({
    ...OMNISCIENT_EN.result.episodeList[0], episodeNo: number + 1, episodeTitle: `Episode ${number}`,
    viewerLink: `/${language}/action/spec/episode-${number}/viewer?title_no=${id}&episode_no=${number + 1}`,
  })) } }
}
const WEBTOON_PAGES: Record<string, string> = {
  'bastard-1.html': BASTARD_1, 'not-found.html': WEBTOON_NOT_FOUND, 'omniscient-reader-de-309.html': OMNISCIENT_DE_309,
  'omniscient-reader-en-315.html': OMNISCIENT_EN_315, 'omniscient-reader-en-316.html': OMNISCIENT_EN_316,
  'omniscient-reader-es-315.html': OMNISCIENT_ES_315, 'omniscient-reader-fr-315.html': OMNISCIENT_FR_315,
  'omniscient-reader-id-315.html': OMNISCIENT_ID_315, 'omniscient-reader-th-315.html': OMNISCIENT_TH_315,
  'omniscient-reader-zh-315.html': OMNISCIENT_ZH_315, 'tower-of-god-653.html': TOWER_OF_GOD_653,
}

const TAPAS_PAGES: Record<string, string> = {
  'not-found.html': TAPAS_NOT_FOUND, 'solo-leveling-2095753.html': SOLO_LEVELING_0, 'solo-leveling-2095753-again.html': SOLO_LEVELING_0_AGAIN,
  'solo-leveling-2099909.html': SOLO_LEVELING_4, 'solo-leveling-2860622.html': SOLO_LEVELING_SPECIAL_21, 'villains-1901076.html': VILLAINS_PROLOGUE,
}

/** An answer of WEBTOON's for an address: its status, its `location` for a redirect, and its page, recorded or a spec's own. */
type WebtoonAnswer = { status: number, location?: string, page?: string, body?: string }

const NAVER_PAGES: Record<string, string> = {
  'omniscient-reader-314.html': OMNISCIENT_KO_314, 'omniscient-reader-316.html': OMNISCIENT_KO_316,
}

// A chapter's page on WEBTOON or Naver Webtoon as a spec answers it through the page's `specWebtoon`, else as recorded
// (tests/fixtures/webtoon/pages), by the address it answered; a retry's throwaway `_` is left out, as WEBTOON left it out
// (tests/fixtures/webtoon/pages/README.md), and any other address is refused
const webtoonPage = (input: string) => {
  const asked = new URL(input)
  asked.searchParams.delete('_')
  const naver = asked.host === 'comic.naver.com'
  const records = naver ? NAVER_CHAPTERS : WEBTOON_CHAPTERS
  const pages = naver ? NAVER_PAGES : WEBTOON_PAGES
  const recorded = (globalThis as { specWebtoon?: Record<string, WebtoonAnswer> }).specWebtoon?.[asked.href] ?? (records as Record<string, WebtoonAnswer>)[asked.href]
  if (!recorded || (recorded.page && !pages[recorded.page])) throw new TypeError(`no recorded answer for ${input}`)
  return new Response(recorded.body ?? (recorded.page ? pages[recorded.page] : null), { status: recorded.status, headers: recorded.location ? { location: recorded.location } : {} })
}

/** An answer of Tapas's for an episode's address: its status, and its page, recorded (by its file's name) or a spec's own. */
type TapasAnswer = { status: number, page?: string, body?: string }

// An episode's page on Tapas as a spec answers it through the page's `specTapas`, an answer or a promise of one so a spec
// can hold a read back, else as recorded (tests/fixtures/tapas/pages), by its address without the throwaway `_` every
// read carries, as Tapas answered `_=r1` (tests/fixtures/tapas/pages/README.md); any other episode is refused
const tapasPage = async (input: string) => {
  const asked = new URL(input)
  asked.searchParams.delete('_')
  const recorded = await (globalThis as { specTapas?: Record<string, TapasAnswer | Promise<TapasAnswer>> }).specTapas?.[asked.href] ?? (TAPAS_EPISODES as Record<string, TapasAnswer>)[asked.href]
  if (!recorded) throw new TypeError(`no recorded answer for ${input}`)
  return new Response(recorded.body ?? (recorded.page ? TAPAS_PAGES[recorded.page] : null), { status: recorded.status })
}

const { title: BREAKING_BAD_TITLE } = BREAKING_BAD.data
const BREAKING_BAD_ANSWER = { data: { title: { ...BREAKING_BAD_TITLE, cast: { edges: BREAKING_BAD_TITLE.cast.edges.map(({ node }) =>
  ({ node: node.name.nameText.text === 'Anna Gunn' ? { ...node, name: { ...node.name, primaryImage: null } } : node })) } } } }

const many = <T>(count: number, make: (number: number) => T) => Array.from({ length: count }, (_, index) => make(index + 1))

const SEQUEL = { id: 900001, type: 'ANIME', format: 'TV', status: 'FINISHED', title: { english: 'Spec Sequel' }, description: 'The journey goes on. '.repeat(100) }
// These two layout fixtures need a date as well as a title. Otherwise three
// catalogues wait the whole 30 seconds for metadata that will never arrive.
const LATE = {
  id: 900010, idMal: 900010, type: 'ANIME', format: 'TV', status: 'FINISHED', title: { english: 'Spec Late', native: 'スペック・レイト' },
  startDate: { year: 2023, month: 9, day: 29 },
  description: 'It comes late. '.repeat(60), duration: 24, source: 'MANGA', genres: ['Drama', 'Mystery', 'Psychological'], tags: many(30, number => ({ name: `Spec Tag ${number}` })),
}
const THIRD = {
  id: 900002, type: 'ANIME', format: 'TV', status: 'FINISHED', title: { english: 'Spec Third' },
  startDate: { year: 2025, month: 4, day: 4 }, description: 'And on again. '.repeat(80),
}
// short lines, so a description is as tall at any width and in any font, the two last beside sixty genres
const lines = (count: number) => many(count, number => `Line ${number}.`).join('<br>')
const TALL_FACTS = { genres: many(60, number => `Spec Genre ${number}`) }
const DESCRIBED = [
  { id: 900140, type: 'ANIME', format: 'TV', status: 'FINISHED', title: { english: 'Spec Brief' }, description: lines(9) },
  { id: 900141, type: 'ANIME', format: 'TV', status: 'FINISHED', title: { english: 'Spec Beside' }, description: lines(16), ...TALL_FACTS },
  { id: 900142, type: 'ANIME', format: 'TV', status: 'FINISHED', title: { english: 'Spec Over' }, description: lines(120), ...TALL_FACTS },
]

// each character's face, and its age and gender as AniList writes them: both, one, neither, a range, words, "Unknown", and
// a gender in words of AniList's own
const SEQUEL_FACTS: [string | null, string | null][] = [
  ['17', 'Female'], ['17-18', 'Male'], [null, 'Non-binary'], ['24', null], [null, null], ['16 (Part 1), 19 (Part 2)', 'Male'], ['Unknown', 'Female'],
  [null, null], ['40s', 'Male'], [null, 'Genderfluid'], [null, null], ['1000+', 'Female'], ['12', 'Male'], [null, null],
]
const SEQUEL_CREDITS = {
  characters: { edges: many(14, number => ({
    role: 'SUPPORTING',
    node: {
      id: 900100 + number, name: { full: `Sequel Character ${number}` }, image: { large: `https://s4.anilist.co/file/anilistcdn/character/large/spec-${number}.png` },
      age: SEQUEL_FACTS[number - 1]![0], gender: SEQUEL_FACTS[number - 1]![1],
    },
    voiceActors: [],
  })) },
  staff: { edges: many(14, number => ({ role: 'Key Animation', node: { id: 900200 + number, name: { full: `Sequel Animator ${number}` } } })) },
  studios: { nodes: [] },
}
const SEQUEL_RELATIONS = [
  { relationType: 'SEQUEL', node: THIRD },
  ...many(3, number => ({ relationType: 'SIDE_STORY', node: { id: 900002 + number, type: 'ANIME', format: 'OVA', status: 'FINISHED', title: { english: `Spec Side Story ${number}` } } })),
]
// The Apothecary Diaries season 3's relations as AniList names them, 2026-10-17: a prequel, a sequel and three more that
// play, and the novel and manga it adapts, which do not; and One Piece's 61 related works that play
const APOTHECARY = { id: 900020, type: 'ANIME', format: 'TV', status: 'FINISHED', title: { english: 'The Apothecary Diaries Season 3' } }
const APOTHECARY_RELATIONS = ([
  ['ADAPTATION', 'NOVEL', 'The Apothecary Diaries'],
  ['PREQUEL', 'TV', 'The Apothecary Diaries Season 2'],
  ['SEQUEL', 'TV', 'Kusuriya no Hitorigoto 3rd Season Part 2'],
  ['SIDE_STORY', 'MOVIE', 'The Apothecary Diaries: The Late Lady’s Treasure'],
  ['ALTERNATIVE', 'MANGA', 'The Apothecary Diaries'],
  ['OTHER', 'MUSIC', 'AIYOU'],
  ['OTHER', 'MUSIC', 'Beyond the Clouds, Only Me Downwind'],
] as const).map(([relationType, format, english], index) => ({ relationType, node: { id: 900021 + index, type: 'ANIME', format, status: 'FINISHED', title: { english } } }))
const ONE_PIECE = { id: 900030, type: 'ANIME', format: 'TV', status: 'RELEASING', title: { english: 'One Piece' } }
/**
 * The works a spec gave AniList, written to the origin's storage at spec/anilist.json as tests/calendar.spec.ts writes
 * them: `season`, which a browse of a season lists, each in the season asked, and `more`, answered by id alone. Each
 * names its next episode, which the rig records for no work of its own. While `held`, the browse waits for the spec to
 * write the file again without it, as a slow AniList keeps the season's listing out.
 */
type SpecAnilist = { season: { id: number }[], matches?: { id: number }[], more?: { id: number }[], held?: boolean, rankings?: Record<string, { id: number }[]>, bookRanking?: number[], books?: 'waiting' | 'empty' | 'error' }
const specAnilist = async (): Promise<SpecAnilist | undefined> => {
  try {
    const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('spec')
    return JSON.parse(await (await (await directory.getFileHandle('anilist.json')).getFile()).text()) as SpecAnilist
  } catch {
    return undefined
  }
}

// a weekly show AniList schedules from its 4th episode, a day after it is asked, and AniZip lists undated from there
const AIRING = { id: 900080, idMal: 900080, type: 'ANIME', format: 'TV', status: 'RELEASING', title: { english: 'Spec Airing' } }
const airsAt = (episode: number) => Math.floor(Date.now() / 1000) + ((episode - 4) * 7 + 1) * 86_400
// a film AniList and MyAnimeList date by its year alone, as they do ONE PIECE FILM: GOD VALLEY (2026-10-17)
const YEAR_FILM = { id: 900100, idMal: 900100, type: 'ANIME', format: 'MOVIE', status: 'NOT_YET_RELEASED', title: { english: 'Spec Year Film' }, startDate: { year: 2099, month: null, day: null } }
const YEAR_FILM_MAL = `<h1 class="title-name h1_bold_none"><strong>Spec Year Film</strong></h1>
<p itemprop="description">A film MyAnimeList describes.</p>
<div><span class="dark_text">Type:</span> Movie</div>
<div><span class="dark_text">Status:</span> Not yet aired</div>
<div><span class="dark_text">Aired:</span> 2099</div>`
// a show AniList and MyAnimeList each name in English, differently
const MERGE = { id: 900130, idMal: 900130, type: 'ANIME', format: 'TV', status: 'FINISHED', title: { english: 'Spec Merge AniList' } }
const MERGE_MAL = `<h1 class="title-name h1_bold_none"><strong>Spec Merge</strong></h1>
<div><span class="dark_text">English:</span> Spec Merge MyAnimeList</div>
<div><span class="dark_text">Type:</span> TV</div>`
// a description carrying a script, an image's onerror, a handler, a javascript: link, a style attribute, a style
// sheet and a form among AniList's formatting and a remote image
const UNSAFE = {
  id: 900110, type: 'ANIME', format: 'TV', status: 'FINISHED', title: { english: 'Spec Unsafe' },
  description: '<p>A <i style="color:red">quiet</i> <b>town</b>.<br>Its <a href="https://anilist.co/anime/1">sequel</a>, <a href="javascript:window.ran=\'link\'">a link</a> and <span onmouseover="window.ran=\'handler\'">a span</span>.</p>'
    + '<img src="https://s4.anilist.co/file/anilistcdn/media/anime/banner/1.jpg" alt=""><img src="x" onerror="window.ran=\'onerror\'"><script>window.ran=\'script\'</script>'
    + '<style>.description{color:red}</style><form action="https://e.example/collect"></form>',
}
const ONE_PIECE_RELATIONS = many(61, number => ({ relationType: number % 4 ? 'SIDE_STORY' : 'SUMMARY', node: { id: 900030 + number, type: 'ANIME', format: 'SPECIAL', status: 'FINISHED', title: { english: `One Piece Special ${number}` } } }))
// a page of relations and more, each title two lines on a card, as most are
const LATE_RELATIONS = many(4, number => ({ relationType: 'SIDE_STORY', node: { id: 900010 + number, type: 'ANIME', format: 'OVA', status: 'FINISHED', title: { english: `Spec Late Side Story ${number}: The Long Way Round` } } }))
const RATED = {
  id: 900040, idMal: 900040, type: 'ANIME', format: 'TV', status: 'FINISHED', episodes: 26, startDate: { year: 2023, month: 9, day: 29 }, averageScore: 82, title: { english: 'Spec Rated' },
  externalLinks: [
    { site: 'Official Site', siteId: 1, url: 'https://spec-rated.example/', type: 'INFO', icon: null, isDisabled: false },
    { site: 'Bilibili TV', siteId: 119, url: 'https://www.bilibili.tv/en/media/900040', type: 'STREAMING', icon: 'https://s4.anilist.co/file/anilistcdn/link/icon/119-NCwGvCjFADGQ.png', isDisabled: false },
    { site: 'iQ', siteId: 122, url: 'https://www.iq.com/album/spec-rated', type: 'STREAMING', icon: 'https://s4.anilist.co/file/anilistcdn/link/icon/122-EPBJ2E0oPt5C.png', isDisabled: false },
  ],
}
// JustWatch's show of it, with the four ratings it gives: its first season, and a second one listed with no episodes yet
const RATED_NODE = {
  id: 'ts900040', objectId: 900040, objectType: 'SHOW', offers: [],
  content: { title: 'Spec Rated', fullPath: '/us/tv-show/spec-rated', posterUrl: null, shortDescription: null, scoring: { imdbScore: 8, tmdbScore: 8.727, tomatoMeter: 92, jwRating: 0.95 } },
  seasons: [
    { objectId: 900041, totalEpisodeCount: 26, content: { seasonNumber: 1, isReleased: true, originalReleaseYear: 2023 }, episodes: [] },
    { objectId: 900042, totalEpisodeCount: 0, content: { seasonNumber: 2, isReleased: false }, episodes: [] },
  ],
}
// a show JustWatch files under anime and no anime catalogue lists, last among its popular shows
const LISTED_ANIME = {
  node: {
    id: 'ts900300', objectId: 900300, objectType: 'SHOW', offers: [], seasons: [],
    content: { title: 'Spec Listed Anime', fullPath: '/us/tv-show/spec-listed-anime', posterUrl: null, shortDescription: null, genres: [{ shortName: 'ani', translation: 'Animation' }], productionCountries: ['JP'] },
  },
}
// a film, and JustWatch's node of it with its TMDB id and seven services that link out, so its chips run past a phone's
// width
const FILM = {
  id: 900050, type: 'ANIME', format: 'MOVIE', status: 'FINISHED', title: { english: 'Spec Film' },
  description: 'A summer, a forest and a sea that should not be there. '.repeat(8), startDate: { year: 2018, month: 8, day: 17 },
}
const FILM_OFFERS = {
  tbv: 'https://tubitv.com/movies/900051',
  plx: 'https://watch.plex.tv/movie/spec-film?utm_content=5d77708f594b2b001e74d1ea',
  hop: 'https://www.hoopladigital.com/title/900052',
  rkc: 'https://therokuchannel.roku.com/details/900053',
  ptv: 'https://pluto.tv/on-demand/movies/5d77708f594b2b001e74d1eb',
  hdv: 'https://www.hidive.com/interstitial/900054',
  phl: 'https://www.philo.com/player/show/900055',
}
const FILM_NODE = {
  id: 'tm900050', objectId: 900050, objectType: 'MOVIE',
  content: { title: 'Spec Film', fullPath: '/us/movie/spec-film', originalReleaseYear: 2018, posterUrl: null, shortDescription: null, externalIds: { tmdbId: '900050' } },
  offers: Object.entries(FILM_OFFERS).map(([shortName, standardWebURL]) => ({ monetizationType: 'FREE', standardWebURL, package: { shortName } })),
}
// a film JustWatch finds on Prime Video's Japanese site, which stub plays for a viewer in Japan, and on Tubi
const PRIME_FILM = { ...FILM, id: 900070, title: { english: 'Spec Prime Film' } }
const PRIME = 'https://watch.amazon.co.jp/detail?gti=amzn1.dv.gti.900070'
const PRIME_FILM_NODE = {
  ...FILM_NODE, id: 'tm900070', objectId: 900070, content: { ...FILM_NODE.content, externalIds: null, title: PRIME_FILM.title.english, fullPath: '/us/movie/spec-prime-film' },
  offers: [
    { monetizationType: 'FLATRATE', standardWebURL: PRIME, deeplinkURL: PRIME, package: { shortName: 'amp' } },
    { monetizationType: 'FREE', standardWebURL: 'https://tubitv.com/movies/900071', package: { shortName: 'tbv' } },
  ],
}
// a film only JustWatch knows a place to watch, answered after every other source's 30 s bound
const LATE_FILM = { ...FILM, id: 900060, title: { english: 'Spec Late Film' } }
const LATE_FILM_NODE = {
  ...FILM_NODE, id: 'tm900060', objectId: 900060, content: { ...FILM_NODE.content, externalIds: null, title: LATE_FILM.title.english, fullPath: '/us/movie/spec-late-film' },
  offers: [{ monetizationType: 'FREE', standardWebURL: 'https://tubitv.com/movies/900061', package: { shortName: 'tbv' } }],
}
const JUSTWATCH = [[RATED, RATED_NODE], [FILM, FILM_NODE], [PRIME_FILM, PRIME_FILM_NODE], [LATE_FILM, LATE_FILM_NODE]] as const
// three books as AniList answered them, read signed out on 2026-12-07
const BOOKS = [CHAINSAW_MAN, OMNISCIENT_READER, MUSHOKU_NOVEL]
// each as a browse lists it, with the fields of a listing and none of a page's
const BROWSED_BOOKS = BOOKS.map(({ data: { Media: { relations, recommendations, characters, staff, studios, externalLinks, upcoming, ...listed } } }) => listed)
// a relation's node as AniList names a book beside an anime
const bookNode = ({ data: { Media: { id, idMal, type, format, status, episodes, siteUrl, title, coverImage, startDate } } }: (typeof BOOKS)[number]) =>
  ({ id, idMal, type, format, status, episodes, siteUrl, title, coverImage, startDate })
// Chainsaw Man with no MyAnimeList id, as many webtoons and novels have, so its address stays one of AniList ids alone,
// and its English reader under a long name, with one in Arabic beside it, so a page right to left has a Read
const SPEC_LONG_READER = { data: { Media: {
  ...CHAINSAW_MAN.data.Media, id: 900160, idMal: null, title: { ...CHAINSAW_MAN.data.Media.title, english: 'Spec Long Reader' },
  externalLinks: [...CHAINSAW_MAN.data.Media.externalLinks, { ...CHAINSAW_MAN.data.Media.externalLinks.find(link => link.site === 'MANGA Plus')!, language: 'Arabic' }]
    .map(link => link.site === 'MANGA Plus' ? { ...link, site: 'MANGA Plus by SHUEISHA Global Reading Service' } : link),
} } }
// No recorded title has both platforms in English. Keep the made title separate from both recordings.
const SPEC_TWO_READERS = { data: { Media: {
  ...SOLO_LEVELING.data.Media, id: 900161, idMal: null, title: { ...SOLO_LEVELING.data.Media.title, english: 'Spec Two Readers' },
  externalLinks: [
    ...SOLO_LEVELING.data.Media.externalLinks,
    ...OMNISCIENT_READER.data.Media.externalLinks.filter(link => link.site === 'WEBTOON' && ['English', 'French'].includes(link.language ?? ''))
      .map(link => ({ ...link, url: link.language === 'English' ? 'https://www.webtoons.com/en/action/spec/list?title_no=900161' : 'https://www.webtoons.com/fr/action/spec/list?title_no=900162' })),
  ],
} } }
// Chainsaw Man with books alone beside it, Mushoku Tensei's light novel as its side story and Omniscient Reader after it
const SPEC_SHELF = { data: { Media: {
  ...CHAINSAW_MAN.data.Media, id: 900170, idMal: null, title: { ...CHAINSAW_MAN.data.Media.title, english: 'Spec Shelf' },
  relations: { edges: [{ relationType: 'SIDE_STORY', node: bookNode(MUSHOKU_NOVEL) }, { relationType: 'SEQUEL', node: bookNode(OMNISCIENT_READER) }] },
} } }
// Look Back, read without its credits, with Chainsaw Man's, so its page settles as the others' do
const LOOK_BACK = { data: { Media: { ...ONE_SHOT.data.Media, characters: CHAINSAW_MAN.data.Media.characters, staff: CHAINSAW_MAN.data.Media.staff } } }
const SPEC_PLUGIN_BOOK = { data: { Media: {
  ...CHAINSAW_MAN.data.Media, id: 900180, idMal: null, title: { english: 'Spec Plugin Book' }, externalLinks: [],
} } }
const SPEC_PUBLISHER_BOOK = { data: { Media: {
  ...CHAINSAW_MAN.data.Media, id: 900181, idMal: null, title: { english: 'Spec Publisher Book' },
  externalLinks: [{ site: 'Omoi', url: 'https://www.azuki.co/series/bird', language: 'English', type: 'STREAMING', isDisabled: false }],
} } }
const BOOK_PAGES = [...BOOKS, SPEC_LONG_READER, SPEC_TWO_READERS, SPEC_SHELF, SPEC_PLUGIN_BOOK, SPEC_PUBLISHER_BOOK, LOOK_BACK, SOLO_LEVELING]
// a show adapted from Chainsaw Man's manga, with Mushoku Tensei's light novel beside it and Spec Sequel after it
const ADAPTED = { id: 900150, type: 'ANIME', format: 'TV', status: 'FINISHED', title: { english: 'Spec Adapted' } }
const ADAPTED_RELATIONS = [
  { relationType: 'SEQUEL', node: SEQUEL },
  { relationType: 'SOURCE', node: bookNode(CHAINSAW_MAN) },
  { relationType: 'SIDE_STORY', node: bookNode(MUSHOKU_NOVEL) },
]
const SEQUEL_THEMES = {
  data: {
    findAnimeByExternalSite: [{
      id: SEQUEL.id,
      slug: 'spec_sequel',
      animethemes: many(14, number => ({
        type: 'OP',
        sequence: number,
        song: { title: { romaji: `Sequel Song ${number}`, native: null }, performances: [{ artist: { name: { main: 'Spec Band' } } }] },
        animethemeentries: number === 1 ? [
          { version: 1, episodes: '1-3, 5', nsfw: false, spoiler: false, resources: [{ site: 'YOUTUBE', link: 'https://youtu.be/specTheme01' }] },
          { version: 2, episodes: '6-8', nsfw: false, spoiler: true, resources: [{ site: 'YOUTUBE', link: 'https://youtu.be/specTheme02' }] },
        ] : number === 2 ? [
          { version: 1, episodes: '9-10', nsfw: false, spoiler: false, resources: [{ site: 'YOUTUBE', link: 'https://youtu.be/specTheme03' }] },
          { version: 2, episodes: '11', nsfw: false, spoiler: false, resources: [] },
        ] : [],
      })),
    }],
  },
}

// a show TVmaze alone answers, two seasons of two episodes, with the IMDb id a real show carries
const MAZE = {
  id: 900200, name: 'Spec Maze', type: 'Scripted', language: 'English', genres: ['Drama'], summary: '<p>Two ways out of one maze.</p>', externals: { imdb: 'tt9002000' },
  _embedded: {
    episodes: [1, 2].flatMap(season => [1, 2].map(number => ({ id: 900200 + season * 10 + number, name: `Turn ${season}.${number}`, season, number, airdate: `202${season}-01-0${number}` }))),
    cast: [],
    crew: [],
  },
}

const TMDB: Record<string, string> = {
  '/tv/93405': SQUID_GAME_SHOW,
  '/tv/93405/seasons': SQUID_GAME_SEASONS,
  '/tv/93405/season/1': '<div class="card" data-episode-number="1"><h3><a href="#">Red Light, Green Light</a></h3><span class="date">September 17, 2021</span><div class="overview"><p>Hundreds of cash-strapped players accept a strange invitation to compete in children\'s games for a tempting prize, with deadly high stakes.</p></div></div>',
  '/tv/93405/season/2': '<div class="card" data-episode-number="1"><h3><a href="#">Bread and Lottery</a></h3><span class="date">December 26, 2024</span></div>',
  '/tv/209867': FRIEREN_SHOW,
  '/tv/209867/seasons': FRIEREN_SEASONS,
}

// What tests/title-page.spec.ts builds the app with in place of src/utils/fetch.ts: AniList's public
// API answers every work with Cowboy Bebop's credits and one sequel, Spec Sequel (anilist:900001), whose
// own characters, staff, relations and songs each run past a page, AniZip with 26 dated episodes (1,100
// for mal:21) and Frieren's TMDB, TheTVDB and IMDb ids, AnimeThemes with Frieren's songs,
// so no title, cover or date changes under the page, IMDb with Breaking Bad for tt0903747
// alone, Anna Gunn with no photo, and TMDB with Squid Game's three seasons and Frieren's one, each season's own page empty but
// Squid Game's first two, which list one episode each, JustWatch with its four most popular films or shows
// when asked for either, those carrying a genre asked when asked any, and with The Boys as it answered the
// countries asked (prime-countries.json), MyAnimeList with Cowboy Bebop's title and credits pages for mal:1,
// Watchmode with its quick search for "breaking bad" as recorded 2026-10-13 and the details of Inception: The Cobol Job
// (watchmode:01670721), a film no other source here knows, as recorded 2026-12-18, and TVmaze with Spec Maze's two seasons
// for tvmaze:900200; every other request goes where it always went. AniList gives a bundled work the format and
// season of its record in the current season, or else of its first record, so a film stays a film and a work stays
// in the season the home page lists, and answers Spec Late (anilist:900010, mal:900010) five seconds late, with its
// description, facts and four relations, so its page draws AniZip's title and episodes first; AniZip names Spec Late's
// AniList id, as api.ani.zip names a work's, so its MAL address reaches AniList too.
// AniList names The Apothecary Diaries season 3's relations for anilist:900020, and One Piece's for anilist:900030,
// and AniList and MyAnimeList date Spec Year Film (anilist:900100, mal:900100) by its year alone, and name Spec Merge
// (anilist:900130, mal:900130) in English differently.
// AniList describes Spec Brief (anilist:900140) in 9 lines, Spec Beside (anilist:900141) in 16 and Spec Over
// (anilist:900142) in 120, the last two with sixty genres.
// AniList describes Spec Unsafe (anilist:900110) with a script, an onerror, a handler, a javascript: link, a style
// attribute, a style sheet and a form, and a remote image.
// AniList schedules Spec Airing (anilist:900080, mal:900080) from its 4th episode a day out, weekly, when asked for
// its schedule, and AniZip dates its first 3 episodes and lists 4 to 6 undated.
// AniList answers Spec Rated (anilist:900040, mal:900040) with its score, its official site and two places it streams,
// and JustWatch finds its show by that title and answers it five seconds later, with four ratings, and no film of its
// number. AniList answers Spec Film (anilist:900050), a film with a description and one relation, and JustWatch finds
// its film by that title and answers it five seconds later, with its TMDB id and seven offers;
// Spec Prime Film (anilist:900070) the same, with Prime Video on amazon.co.jp and Tubi, and Spec Late Film
// (anilist:900060) with Tubi alone, forty seconds later.
// AniList answers three books as it did on 2026-12-07: Chainsaw Man (anilist:105778), a finished manga with its counts
// and readers, Omniscient Reader (anilist:119257), a Korean webtoon still releasing with no counts, and Mushoku Tensei's
// light novel (anilist:85470), which has its publisher's page and no reader; a browse of books lists those of them its
// formats and search name, and Spec Adapted (anilist:900150), a show, names the manga as its source and the novel beside it.
// Spec Long Reader (anilist:900160) is Chainsaw Man with no MyAnimeList id and a reader of a long name, listed by no browse.
// Spec Shelf (anilist:900170) is Chainsaw Man related to two books and to nothing that plays, listed by no browse.
// Look Back (anilist:136807), a one-shot read signed out on 2026-12-06, answers by id alone with Chainsaw Man's credits,
// listed by no browse, and so does Solo Leveling (anilist:105398), a Korean webtoon read signed out on 2026-12-11 with
// its credits. A book asked by its MyAnimeList manga id, as a manga, answers as by its AniList id.
// AniList's browse of a season lists the works a spec wrote to the origin's storage, and answers each by id
// (`specAnilist`); with none written it lists nothing.
// Empty catalogues still answer. A refused connection would cost four attempts per Kitsu page.
// The reading platforms answer as recorded: Shonen Jump+ Chainsaw Man's two parts (so Spec Long Reader's too) and Look
// Back, Omniscient Reader on WEBTOON in its seven editions and on Naver Webtoon, and Tapas Solo Leveling's comic; and
// WEBTOON ten chapters' pages, a Fast Pass chapter's 404, and no other address on www.webtoons.com but those a spec
// answers itself through the page's `specWebtoon`; and Tapas four episodes' pages, a missing episode's 404, and no other
// episode but those a spec answers itself through the page's `specTapas`.
export const answer = async (input: RequestInfo | URL, init?: FetchInit): Promise<Response | undefined> => {
  const catalogue = (globalThis as { specCatalogue?: (url: string, body: string) => Promise<Response | undefined> }).specCatalogue
  if (catalogue && typeof input === 'string' && typeof init?.body === 'string') {
    const response = await catalogue(input, init.body)
    if (response) return response
  }
  if (typeof input === 'string' && input.startsWith('https://kitsu.io/api/edge/mappings?')) return Response.json({ data: [] })
  if (typeof input === 'string' && input.startsWith('https://kitsu.io/api/edge/anime?')) return Response.json({ data: [] })
  if (typeof input === 'string' && input.startsWith('https://uts-api.itunes.apple.com/uts/v3/search?')) {
    return Response.json({ data: { canvas: { shelves: [] } } })
  }
  if (input === 'https://api.simkl.com/redirect?to=simkl&anilist=900040') {
    return new Response(null, { status: 301, headers: { location: 'https://simkl.com/anime/40002/spec-rated' } })
  }
  if (input === 'https://api.simkl.com/anime/40002?extended=full') {
    return Response.json({ ids: { simkl: 40002, anilist: '900040', mal: '900040' }, title: 'Spec Rated' })
  }
  if (input === 'https://www.omoi.com/series/bird') {
    return new Response(['ffc78700', 'abc78700'].map((prefix, index) =>
      `<div class="m-chapter-row">
         <a class="a-card-link" data-ga-item-id="chapter-${prefix}" href="/series/bird/read/${prefix}-79ec-45d8-834f-82a3d8cc1384">
           <span class="m-chapter-row__title-cluster">Chapter ${index + 1}</span>
         </a>
         <span class="m-chapter-row__${index ? 'premium-badge' : 'free'}"></span>
       </div>`).join(''))
  }
  if (typeof input === 'string' && READING_PAGES[input]) return new Response(READING_PAGES[input])
  const webtoon = typeof input === 'string' ? /^https:\/\/m\.webtoons\.com\/api\/v1\/webtoon\/(\d+)\/episodes\?pageSize=500$/.exec(input)?.[1] : undefined
  if (webtoon) return Response.json(WEBTOON_LISTS[webtoon] ?? UNKNOWN_TITLE)
  if (typeof input === 'string' && (input.startsWith('https://www.webtoons.com/') || input.startsWith('https://comic.naver.com/webtoon/detail?'))) return webtoonPage(input)
  if (typeof input === 'string' && input.startsWith('https://tapas.io/episode/')) return tapasPage(input)
  const malId = typeof input === 'string' ? input.match(/^https:\/\/api\.ani\.zip\/mappings\?mal_id=(\d+)/)?.[1] : undefined
  if (malId) {
    // api.ani.zip's answer for an id it does not know, as for a film not out yet
    if (malId === String(YEAR_FILM.idMal)) return Response.json('Not Found')
    const airing = malId === String(AIRING.idMal)
    const count = malId === '21' ? 1100 : airing ? 6 : 26
    const episodes = Object.fromEntries(Array.from({ length: count }, (_, index) => [index + 1, { title: { en: `Session ${index + 1}: Misunderstandings` }, airdate: airing && index >= 3 ? '' : '2023-09-29' }]))
    const late = malId === String(LATE.idMal)
    return Response.json({ titles: late ? { en: LATE.title.english } : {}, episodes, episodeCount: count, mappings: { anidb_id: Number(malId), mal_id: Number(malId), ...late ? { anilist_id: LATE.id } : {}, type: 'TV', ...FRIEREN_IDS } })
  }
  if (input === 'https://graphql.animethemes.moe/') {
    const variables = typeof init?.body === 'string' ? JSON.parse(init.body).variables : undefined
    // The theme service can answer before AniList. Giving a manga Frieren's themes makes it appear to be a video.
    if (variables?.site === 'ANILIST' && BOOK_PAGES.some(({ data }) => data.Media.id === variables.id)) return Response.json({ data: { findAnimeByExternalSite: [] } })
    return Response.json(variables?.id === SEQUEL.id ? SEQUEL_THEMES : FRIEREN_THEMES)
  }
  if (input === 'https://myanimelist.net/anime/1') return new Response(BEBOP_MAL)
  if (input === 'https://myanimelist.net/anime/61968') return new Response(MONOGATARI_MAL)
  if (input === 'https://myanimelist.net/anime/1/_/episode') {
    return new Response(['Filler', 'Recap'].map((kind, i) => `
      <tr class="episode-list-data">
        <td class="episode-number nowrap" data-raw="${i + 2}">${i + 2}</td>
        <td class="episode-title fs12"><span class="fl-r di-ib pr4 icon-episode-type-bg">${kind}</span>
          <a href="https://myanimelist.net/anime/1/Spec/episode/${i + 2}">Session ${i + 2}</a></td>
      </tr>`).join(''))
  }
  if (input === 'https://myanimelist.net/anime/1/_/characters') return new Response(BEBOP_MAL_CREDITS)
  if (input === `https://myanimelist.net/anime/${YEAR_FILM.idMal}`) return new Response(YEAR_FILM_MAL)
  if (input === `https://myanimelist.net/anime/${MERGE.idMal}`) return new Response(MERGE_MAL)
  if (input === 'https://apis.justwatch.com/graphql' && typeof init?.body === 'string') {
    const { variables } = JSON.parse(init.body)
    const [objectType] = variables?.searchTitlesFilter?.objectTypes ?? []
    const genres: string[] = variables?.searchTitlesFilter?.genres ?? []
    const popular = objectType === 'MOVIE' ? POPULAR_MOVIES.data.popularTitles.edges : objectType === 'SHOW' ? [...POPULAR_SHOWS.data.popularTitles.edges, LISTED_ANIME] : undefined
    if (popular) {
      const edges = popular.filter(({ node }) => !genres.length || node.content.genres.some(genre => genres.includes(genre.shortName)))
      return Response.json({ data: { popularTitles: { edges } } })
    }
    if (variables?.nodeId === 'ts224087') return Response.json({ data: { node: TED_LASSO.ts224087 } })
    const theBoys = PRIME_COUNTRIES['the-boys'] as Record<string, unknown>
    if (variables?.nodeId === 'ts78125') {
      // An in-app watch route carries the episode id, which is the same in Canada and the UK.
      Object.assign(globalThis, { specPrimeCountry: variables.offerCountry })
      return Response.json(theBoys[`${variables.offerCountry},${variables.extraCountry}`] ?? { data: { node: null } })
    }
    const searched = JUSTWATCH.find(([media]) => media.title.english === variables?.searchTitlesFilter?.searchQuery)
    if (searched) return Response.json({ data: { popularTitles: { edges: [{ node: searched[1] }] } } })
    const node = JUSTWATCH.map(([, node]) => node).find(({ id }) => id === variables?.nodeId)
    if (node) {
      await new Promise(resolve => setTimeout(resolve, node === LATE_FILM_NODE ? 40_000 : 5_000))
      return Response.json({ data: { node } })
    }
    if (variables?.nodeId === `tm${RATED_NODE.objectId}`) return Response.json({ data: { node: null } })
  }
  if (typeof input === 'string' && input.startsWith('https://gateway.watchmode.com/trpc/gateway.quickSearch?')
    && JSON.parse(new URL(input).searchParams.get('input') ?? '{}')[0]?.json?.q === 'breaking bad') {
    return Response.json([WATCHMODE_BREAKING_BAD])
  }
  if (typeof input === 'string' && input.startsWith('https://gateway.watchmode.com/trpc/gateway.fetchTitleDetails?')
    && JSON.parse(new URL(input).searchParams.get('input') ?? '{}')[0]?.json?.combinedTitleID === '01670721') {
    return Response.json([WATCHMODE_COBOL_JOB])
  }
  if (input === 'https://api4.thetvdb.com/web/search/queries') return Response.json({ results: [{ hits: [] }] })
  if (typeof input === 'string' && input.startsWith('https://www.themoviedb.org/')) return new Response(TMDB[new URL(input).pathname] ?? '')
  if (typeof input === 'string' && input.startsWith(`https://api.tvmaze.com/shows/${MAZE.id}?`)) return Response.json(MAZE)
  if (input === 'https://caching.graphql.imdb.com/' && typeof init?.body === 'string' && JSON.parse(init.body).variables?.id === 'tt0903747') {
    return Response.json(BREAKING_BAD_ANSWER)
  }
  if (input !== 'https://graphql.anilist.co/' || typeof init?.body !== 'string') return undefined
  const { query, variables } = JSON.parse(init.body) as { query: string, variables: { id?: number, idMal?: number, format_in?: string[], search?: string, season?: string, seasonYear?: number, sort?: string[], genre_in?: string[] } }
  const manga = variables.idMal !== undefined && query.includes('idMal: $idMal, type: MANGA')
  if (query.includes('query HomeAnime(')) {
    const key = variables.genre_in?.[0] ?? variables.sort?.[0]
    const ranking = key && (await specAnilist())?.rankings?.[key]
    return Response.json({ data: { Page: { media: ranking || [] } } })
  }
  if (query.includes('Page(') && query.includes('type: MANGA')) {
    let spec = await specAnilist()
    for (let i = 0; spec?.books === 'waiting' && i < 200; i++) {
      await new Promise(resolve => setTimeout(resolve, 100))
      spec = await specAnilist()
    }
    if (spec?.books === 'error') return Response.json({ data: null, errors: [{ message: 'Unavailable' }] })
    if (spec?.books === 'empty') return Response.json({ data: { Page: { pageInfo: { lastPage: 1 }, media: [] } } })
    const ranking = variables.sort?.[0]
    if (ranking === 'START_DATE_DESC') {
      const now = new Date()
      const startDate = { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1, day: now.getUTCDate() }
      const media = BROWSED_BOOKS.slice(0, 2).map((book, index) => ({
        ...book, id: 990200 + index, idMal: null, startDate,
        title: { english: index ? 'New Webtoon' : 'New Manga' },
      }))
      return Response.json({ data: { Page: { pageInfo: { lastPage: 1 }, media } } })
    }
    const ids = ranking === 'TRENDING_DESC' && spec?.bookRanking
    // Each synthetic book needs independent artwork even when it was derived from the same recording.
    const titles = ids ? ids.flatMap(id => BOOK_PAGES.filter(({ data }) => data.Media.id === id).map(({ data }) =>
      id >= 900_000 ? { ...data.Media, bannerImage: `https://s4.anilist.co/banner-${id}.jpg` } : data.Media))
      : ranking === 'TRENDING_DESC' ? [SOLO_LEVELING.data.Media, LOOK_BACK.data.Media] : BROWSED_BOOKS
    const media = titles.filter(book => (!variables.format_in || variables.format_in.includes(book.format))
      && (!variables.search || Object.values(book.title).some(title => title?.toLowerCase().includes(variables.search!.toLowerCase()))))
    return Response.json({ data: { Page: { pageInfo: { lastPage: 1 }, media } } })
  }
  if (query.includes('Page(')) {
    while (variables.season && (await specAnilist())?.held) await new Promise(resolve => setTimeout(resolve, 200))
    if (variables.search) {
      const media = (await specAnilist())?.matches ?? []
      return Response.json({ data: { Page: { pageInfo: { lastPage: 1 }, media } } })
    }
    const season = variables.season ? (await specAnilist())?.season ?? [] : []
    return Response.json({ data: { Page: { pageInfo: { lastPage: 1 }, media: season.map(media => ({ ...media, season: variables.season, seasonYear: variables.seasonYear })) } } })
  }
  const { characters, staff, studios } = BEBOP
  const credits = query.includes('characters(') ? { characters, staff, studios } : {}
  const spec = variables.id === undefined ? undefined : await specAnilist()
  const specMedia = [...spec?.season ?? [], ...spec?.more ?? []].find(({ id }) => id === variables.id)
  if (specMedia) return Response.json({ data: { Media: { ...specMedia, ...credits } } })
  if (variables.id === SEQUEL.id) return Response.json({ data: { Media: { ...SEQUEL, ...query.includes('characters(') ? SEQUEL_CREDITS : {}, relations: { edges: SEQUEL_RELATIONS } } } })
  if (variables.id === THIRD.id) return Response.json({ data: { Media: { ...THIRD, ...credits } } })
  if (variables.id === UNSAFE.id) return Response.json({ data: { Media: { ...UNSAFE, ...credits } } })
  const described = DESCRIBED.find(({ id }) => id === variables.id)
  if (described) return Response.json({ data: { Media: { ...described, ...credits } } })
  if (variables.id === YEAR_FILM.id || variables.idMal === YEAR_FILM.idMal) return Response.json({ data: { Media: { ...YEAR_FILM, ...credits } } })
  if (variables.id === MERGE.id || variables.idMal === MERGE.idMal) return Response.json({ data: { Media: { ...MERGE, ...credits } } })
  for (const [media, edges] of [[APOTHECARY, APOTHECARY_RELATIONS], [ONE_PIECE, ONE_PIECE_RELATIONS], [ADAPTED, ADAPTED_RELATIONS]] as const) {
    if (variables.id === media.id) return Response.json({ data: { Media: { ...media, ...credits, relations: { edges } } } })
  }
  const book = BOOK_PAGES.find(({ data }) => data.Media.id === variables.id || (manga && data.Media.idMal === variables.idMal))
  if (book) return Response.json(book)
  const relations = { edges: [{ relationType: 'SEQUEL', node: SEQUEL }] }
  if (variables.id === RATED.id) return Response.json({ data: { Media: { ...RATED, ...credits, relations } } })
  if (variables.id === AIRING.id) {
    const upcoming = query.includes('notYetAired') ? { upcoming: { nodes: [4, 5, 6].map(episode => ({ episode, airingAt: airsAt(episode) })) } } : {}
    return Response.json({ data: { Media: { ...AIRING, ...credits, ...upcoming, nextAiringEpisode: { episode: 4, airingAt: airsAt(4) }, relations } } })
  }
  const film = [FILM, PRIME_FILM, LATE_FILM].find(({ id }) => id === variables.id)
  if (film) return Response.json({ data: { Media: { ...film, ...credits, relations } } })
  if (variables.id === LATE.id) {
    await new Promise(resolve => setTimeout(resolve, 5_000))
    return Response.json({ data: { Media: { ...LATE, ...credits, relations: { edges: LATE_RELATIONS } } } })
  }
  const now = mediaSeasonNow()
  const { seasons } = (await import('../src/generated/anime-seasons')).default
  const listed = Object.entries(seasons).flatMap(([key, records]) =>
    records.filter(record => record.al === variables.id).map(record => ({ format: record.ty, ...parseSeasonKey(key) })))
  const bundled = listed.find(({ season, year }) => season === now.season && year === now.year) ?? listed[0]
  return Response.json({ data: { Media: { id: variables.id, format: bundled?.format, season: bundled?.season, seasonYear: bundled?.year, relations, ...credits } } })
}

/**
 * These suites run offline. An address with no fixture has no data. Asking the absent
 * broker for it would leave every lookup waiting for the worker's 30 second deadline.
 * Tests of the pending state release their missing sources after checking that state.
 */
export const fetch = async (input: RequestInfo | URL, init?: FetchInit) => {
  const page = globalThis as { specRelayed?: string[], specMissingSources?: PromiseWithResolvers<void> }
  const requested = page.specRelayed ??= []
  requested.push(input instanceof Request ? input.url : String(input))
  const response = await answer(input, init)
  if (response) return response
  await page.specMissingSources?.promise
  return new Response(null, { status: 404 })
}
