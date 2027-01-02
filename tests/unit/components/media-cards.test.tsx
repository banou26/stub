// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from './dom'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { share } from './share'
import { memoryStorage } from '../party/fake-room'
import { TitlePreferenceProvider } from '../../../src/utils/use-title-preference'
import { setTitlePreference } from '../../../src/utils/title-preference'

// lucide-react is CommonJS and requires react under node; the score's star keeps its label, read here
vi.mock('lucide-react', async () => {
  const { h } = await import('preact')
  return { Check: () => null, Share2: () => null, Star: (props: object) => h('svg', props) }
})

// the trailer's frame reads the page's own address, which the test document has none of
vi.mock('../../../src/components/yt-minimal-player', async () => {
  const { h } = await import('preact')
  return { default: ({ className }: { className?: string }) => h('div', { className }) }
})

const { default: CategoryTabs } = await import('../../../src/components/category-tabs')
const { MediaCategory } = await import('../../../src/generated/graphql')
const { default: MediaCard } = await import('../../../src/components/media-card')
const { default: MediaRow } = await import('../../../src/components/media-row')
const { default: MediaTitle } = await import('../../../src/components/media-title')
const { MediaPreview } = await import('../../../src/components/media-preview')
const { kindOf } = await import('../../../src/components/kind-tag')
const { startLanguage } = await import('../../../src/i18n')

const NOW = Date.parse('2026-10-26T12:00:00Z')
const HOUR = 3_600_000

// One Piece's 1180th episode two days and three hours out, as the search page's card and list modes read it
const AIRING = {
  _id: 'cl:anilist:21', uri: 'anilist:21', titles: [{ title: 'One Piece' }], covers: [], genres: ['Action', 'Adventure', 'Comedy'],
  shortDescriptions: [{ shortDescription: 'A pirate.' }], averageScore: 82, popularity: 0.315, followers: 115797, episodeCount: 1180,
  type: 'TV', status: 'RELEASING', season: 'FALL', seasonYear: 1999,
  nextAiringEpisode: { episodeNumber: 1180, airingAt: new Date(NOW + 51 * HOUR).toUTCString() },
}
const FINISHED = { ...AIRING, status: 'FINISHED', nextAiringEpisode: null, episodeCount: 1, followers: 1 }

// A film, a live-action show TVmaze lists with no format, an anime show, and the shelf an anime
// catalogue files a work under when it could not type it
const MOVIE = { type: 'MOVIE', categories: ['MOVIE'] }
const SERIES = { type: null, categories: ['SERIES'] }
const ANIME_SERIES = { type: 'ONA', categories: ['ANIME', 'SERIES'] }
const UNKNOWN = { type: null, categories: ['ANIME', 'SERIES'] }
// JustWatch names an anime show by its shelf alone, and a film by its type
const JUSTWATCH = { handles: [{ relation: 'SAME_AS', node: { origin: 'jw', uri: 'jw:1' } }] }
const LISTED_ANIME = { ...UNKNOWN, ...JUSTWATCH }
const KINDS = [MOVIE, SERIES, ANIME_SERIES, UNKNOWN, LISTED_ANIME]

beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['Date'] }) })
const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.useRealTimers()
})

const draw = (vnode: preact.JSX.Element) => {
  const host = mount(withIntl(<Router hook={memoryLocation().hook}>{vnode}</Router>))
  hosts.push(host)
  const text = (selector: string) => [...host.querySelectorAll(selector)].map(element => element.textContent)
  return { host, text, label: (selector: string) => host.querySelector(selector)?.getAttribute('aria-label') }
}

test('a card names the next airing, the score, the format and the episodes in English', () => {
  const card = draw(<MediaCard media={AIRING as never} to="/media/anilist:21"/>)
  expect([card.text('.airing-label'), card.text('.airing-value'), card.text('.meta'), card.text('.chip')])
    .toEqual([['Ep 1180 airing in'], ['2 days, 3 hours'], ['TV Show • 1180 episodes'], ['Action', 'Adventure']])
  expect([card.text('.chips > .chip.genre'), card.label('.detail-top > .score > svg'), card.text('.detail-top > .score')]).toEqual([['Action', 'Adventure'], 'Score', ['82%']])
  const finished = draw(<MediaCard media={FINISHED as never} to="/media/anilist:21"/>)
  expect([finished.text('.airing-value'), finished.text('.meta')]).toEqual([['Finished'], ['TV Show • 1 episode']])
  const unknown = draw(<MediaCard media={{ ...FINISHED, status: null, type: null, episodeCount: null } as never} to="/media/anilist:21"/>)
  expect([unknown.text('.airing-value'), unknown.text('.meta')]).toEqual([[], []])
})

test('changing the title language updates the three search views, poster and lifted preview without changing links', () => {
  vi.stubGlobal('localStorage', memoryStorage())
  try {
    const titles = [
      { language: 'fr', title: 'Mon voisin Totoro' }, { language: 'en', title: 'My Neighbor Totoro' },
      { language: 'jp-en', title: 'Tonari no Totoro' }, { language: 'jp', title: 'となりのトトロ' },
    ]
    const media = { ...AIRING, titles, genres: [], trailers: [] }
    const props = { media: media as never, to: '/media/anilist:21/totoro' }
    const { host, text } = draw(<TitlePreferenceProvider>
      <MediaTitle {...props} ellipsis={false}/><MediaCard {...props}/><MediaRow {...props}/>
      <MediaTitle {...props} layout="poster"/>
      <MediaPreview media={{ ...media, titles: titles.slice(0, 1) } as never} details={media as never}/>
    </TitlePreferenceProvider>)
    const links = () => [...host.querySelectorAll('a')].map(link => link.getAttribute('href'))
    const original = links()
    for (const { language, title } of [...titles.slice(1), { language: '', title: titles[0]!.title }]) {
      act(() => setTitlePreference(language))
      expect(text('.title')).toEqual(Array(5).fill(title))
      expect(links()).toEqual(original)
    }
    expect(media.titles[0]!.language).toBe('fr')
  } finally {
    vi.unstubAllGlobals()
  }
})

// STUB-382: no live-action source gives a status or a season, only a start, so every film and series card read Unknown status
const LIVE_FILM = { ...FINISHED, ...MOVIE, status: null, season: null, seasonYear: null }

test('a card no source gives a status names the year it started, and nothing when no source dates it', () => {
  const film = (startDate: string | null) => draw(<MediaCard media={{ ...LIVE_FILM, startDate } as never} to="/media/jw:1"/>).text('.airing-value')
  expect([film('2021-10-22'), film('1984'), film(null)]).toEqual([['2021'], ['1984'], []])
  const anime = draw(<MediaCard media={{ ...FINISHED, status: null, startDate: '1999-10-20' } as never} to="/media/anilist:21"/>)
  expect([anime.text('.season'), anime.text('.airing-value')], 'a year its cover already names').toEqual([['Fall 1999'], []])
  const seasonless = draw(<MediaCard media={{ ...FINISHED, season: null, seasonYear: null, startDate: '2016-08-26' } as never} to="/media/anilist:21"/>)
  expect(seasonless.text('.airing-value'), 'a status before the year').toEqual(['Finished'])
})

test('a row names the score\'s users grouped, the episodes and the next airing to one unit, in English', () => {
  const row = draw(<MediaRow media={AIRING as never} to="/media/anilist:21"/>)
  expect([row.text('.score .secondary'), row.text('.format > span'), row.text('.airing'), row.text('.chip')])
    .toEqual([['115,797 users'], ['TV Show', '1180 episodes'], ['Ep 1180 airing in 2 days'], ['Action', 'Adventure', 'Comedy']])
  expect([row.text('.chips > .chip.genre'), row.label('.column > .score > svg'), row.text('.column > .score')]).toEqual([['Action', 'Adventure', 'Comedy'], 'Score', ['82%']])
  // a lone user read "1 users" until the plural was a message
  expect(draw(<MediaRow media={FINISHED as never} to="/media/anilist:21"/>).text('.score .secondary, .format > span, .airing'))
    .toEqual(['1 user', 'TV Show', '1 episode'])
})

test('a preview names only known episode counts and lists distinct genres', () => {
  const preview = (episodeCount: number | null) =>
    draw(<MediaPreview ref={{ current: null }} media={{ ...AIRING, trailers: [], episodeCount } as never}/>).text('.episodes')
  // a lone episode read "1 Episodes" until the plural was a message
  expect([preview(1180), preview(1), preview(null)]).toEqual([['1180 Episodes'], ['1 Episode'], []])
  const row = draw(<MediaPreview media={{ ...AIRING, trailers: [], genres: ['Action', 'Action', 'Comedy'] } as never}/>)
  expect(row.text('.genres')).toEqual(['Action · Comedy'])
})

// a film is one work, so it names no episode count, the one a source gave or a question mark
const FILM = { ...FINISHED, type: 'MOVIE', categories: ['ANIME', 'MOVIE'] }
const SPECIAL = { ...FINISHED, type: 'SPECIAL', categories: ['ANIME', 'SERIES'] }
const card = (media: object) => draw(<MediaCard media={media as never} to="/media/anilist:21"/>).text('.meta')
const row = (media: object) => draw(<MediaRow media={media as never} to="/media/anilist:21"/>).text('.format > span')
const previewed = (media: object) => draw(<MediaPreview ref={{ current: null }} media={{ ...media, trailers: [] } as never}/>).text('.episodes')

test('a film\'s card, row and preview name no episode count', () => {
  expect([card(FILM), row(FILM), previewed(FILM)]).toEqual([[], ['Movie'], []])
  expect(previewed({ ...FILM, episodeCount: null }), 'nor a question mark').toEqual([])
  const shelved = { ...FILM, type: null, categories: ['MOVIE'] }
  expect([card(shelved), row(shelved), previewed(shelved)], 'a film only its shelf names').toEqual([[], [''], []])
})

test('a one-episode special keeps its count on its card, row and preview', () => {
  expect([card(SPECIAL), row(SPECIAL), previewed(SPECIAL)]).toEqual([['Special • 1 episode'], ['Special', '1 episode'], ['1 Episode']])
})

test('a media is a movie or a series by its format, and neither while no source names one', () => {
  expect(KINDS.map(kindOf)).toEqual(['MOVIE', 'SERIES', 'SERIES', undefined, 'SERIES'])
  expect(['TV', 'TV_SHORT', 'OVA', 'SPECIAL'].map(type => kindOf({ type, categories: ['ANIME', 'SERIES'] })))
    .toEqual(['SERIES', 'SERIES', 'SERIES', 'SERIES'])
  // a live-action film a catalogue files under movies with no format, and a media nothing names
  expect([kindOf({ type: null, categories: ['MOVIE'] }), kindOf({ type: null, categories: [] })]).toEqual(['MOVIE', undefined])
  expect(kindOf({ type: 'MOVIE', categories: ['ANIME', 'MOVIE'], ...JUSTWATCH }), 'the type outranks JustWatch\'s shelf').toBe('MOVIE')
  expect(kindOf({ ...UNKNOWN, handles: [{ node: { origin: 'cr' } }] }), 'Crunchyroll\'s shelf is the same on a film').toBeUndefined()
  // a device's own list row names a format and no shelf, or neither
  expect([kindOf({ type: 'ONA' }), kindOf({ type: null })]).toEqual(['SERIES', undefined])
})

const BOOKS = [{ type: 'MANGA', categories: ['MANGA'], countryOfOrigin: 'JP' }, { type: 'MANGA', categories: ['MANGA'], countryOfOrigin: 'KR' }]
const drawnKind = (media: object) => {
  const drawn = { ...FINISHED, ...media }
  return {
    card: draw(<MediaCard media={drawn as never} to="/media/anilist:21"/>).text('.cover > .kind-tag'),
    row: draw(<MediaRow media={drawn as never} to="/media/anilist:21"/>).text('.heading > .kind'),
  }
}

test('a search card tags its picture and a row names its kind under its title, as home\'s cards tag theirs', () => {
  expect([...KINDS, ...BOOKS].map(drawnKind))
    .toEqual([['Movie'], ['Series'], ['Series'], [], ['Series'], ['Manga'], ['Webtoon']].map(kind => ({ card: kind, row: kind })))
})

test('a card\'s line leaves out a format its tag already says, and keeps one that says more', () => {
  expect([card(FILM), card(AIRING), card(SPECIAL)]).toEqual([[], ['TV Show • 1180 episodes'], ['Special • 1 episode']])
  expect(BOOKS.map(card), 'a book\'s format is its tag').toEqual([[], []])
  expect(draw(<MediaCard media={FILM as never} to="/media/anilist:21"/>).text('.cover > .kind-tag'), 'the control: the tag says it').toEqual(['Movie'])
})

const tagOf = (media: object) =>
  draw(<MediaPreview ref={{ current: null }} media={{ ...AIRING, trailers: [], ...media } as never}/>).text('.top > .kind-tag')

test('a row\'s preview tags a movie, a series and an anime series, and leaves a format no source named untagged', () => {
  expect(KINDS.map(tagOf)).toEqual([['Movie'], ['Series'], ['Series'], [], ['Series']])
})

// HOR-1065: the card's text is one link to the preview, so Share sits beside it rather than in it
test('a row\'s preview shares a short link to the work\'s title page', async () => {
  const { host } = draw(<MediaPreview ref={{ current: null }} media={{ ...AIRING, trailers: [] } as never}/>)
  const button = host.querySelector('.title-hovercard > button.share')
  expect(button?.closest('a')).toBeNull()
  const { link, opens } = await share(button, 'https://anime.fkn.app/?plugins=https:source.test')
  expect(link).toMatch(/^https:\/\/anime\.fkn\.app\/s\//)
  expect(opens).toBe('https://anime.fkn.app/title/anilist:21/one-piece?plugins=https:source.test')
})

test('the home page\'s category tabs read in English, each handing its category, Reads every book', () => {
  const picked: unknown[] = []
  const tabs = draw(<CategoryTabs value={null} onChange={value => picked.push(value)}/>)
  expect(tabs.text('.tab')).toEqual(['All', 'Anime', 'Series', 'Movies', 'Reads'])
  for (const tab of tabs.host.querySelectorAll<HTMLButtonElement>('.tab')) tab.click()
  expect(picked).toEqual([null, MediaCategory.Anime, MediaCategory.Series, MediaCategory.Movie, 'BOOKS'])
})

// AniList's answers of 2026-12-07: Chainsaw Man, a finished manga with its counts, Omniscient Reader, a Korean webtoon
// still releasing with none, and Mushoku Tensei's light novel, each with a trailer AniList names
const BOOK = { ...FINISHED, categories: ['MANGA'], season: null, seasonYear: null, nextAiringEpisode: null, episodeCount: null, trailers: [{ uri: 'yt:x', url: 'https://www.youtube.com/watch?v=x' }] }
const CHAINSAW_MAN = { ...BOOK, type: 'MANGA', countryOfOrigin: 'JP', chapterCount: 232, volumeCount: 24 }
const OMNISCIENT_READER = { ...BOOK, type: 'MANGA', countryOfOrigin: 'KR', status: 'RELEASING', chapterCount: null, volumeCount: null }
const NOVEL = { ...BOOK, type: 'NOVEL', categories: ['NOVEL'], countryOfOrigin: 'JP', chapterCount: 334, volumeCount: 26 }

test('a book\'s home card is tagged Manga, a Korean one Webtoon, a novel Light Novel', () => {
  expect([CHAINSAW_MAN, OMNISCIENT_READER, NOVEL, { ...BOOK, type: 'ONE_SHOT', countryOfOrigin: 'JP' }].map(tagOf))
    .toEqual([['Manga'], ['Webtoon'], ['Light Novel'], ['One Shot']])
})

test('a book\'s preview plays no trailer and counts its chapters, a novel its volumes, and nothing while uncounted', () => {
  const drawn = (media: object) => draw(<MediaPreview ref={{ current: null }} media={media as never}/>)
  for (const book of [CHAINSAW_MAN, OMNISCIENT_READER, NOVEL]) {
    expect(drawn(book).host.querySelector('.title-hovercard-player'), book.type).toBeNull()
  }
  expect(drawn({ ...AIRING, trailers: BOOK.trailers }).host.querySelector('.title-hovercard-player'), 'the control: a show plays its trailer').not.toBeNull()
  expect([drawn(CHAINSAW_MAN).text('.episodes'), drawn(OMNISCIENT_READER).text('.episodes'), drawn(NOVEL).text('.episodes')])
    .toEqual([['232 Chapters'], [], ['26 Volumes']])
})

test('a book\'s search card and row name its format and its status in publishing words', () => {
  const state = (media: object) => draw(<MediaCard media={media as never} to="/media/anilist:1"/>).text('.airing-value')
  const tag = (media: object) => draw(<MediaCard media={media as never} to="/media/anilist:1"/>).text('.cover > .kind-tag')
  expect([tag(CHAINSAW_MAN), tag(OMNISCIENT_READER), tag(NOVEL)]).toEqual([['Manga'], ['Webtoon'], ['Light Novel']])
  expect([card(CHAINSAW_MAN), card(OMNISCIENT_READER), card(NOVEL)], 'not again in the line').toEqual([[], [], []])
  expect([state(CHAINSAW_MAN), state(OMNISCIENT_READER)]).toEqual([['Finished'], ['Publishing']])
  expect(draw(<MediaRow media={OMNISCIENT_READER as never} to="/media/anilist:1"/>).text('.format > span, .column:not(.score):not(.format) > span'))
    .toEqual(['Webtoon', 'Publishing'])
})

test('right to left, each part of a card\'s line is isolated', async () => {
  try {
    await startLanguage({ language: 'ar', languages: ['ar'] })
    expect(draw(<MediaCard media={{ ...FINISHED, type: 'ONA' } as never} to="/media/anilist:21"/>).text('.meta')).toEqual(['\u2068ONA\u2069 • \u2068حلقة واحدة\u2069'])
  } finally {
    await startLanguage({ language: 'en', languages: ['en-US'] })
  }
})

describe('in German', () => {
  beforeEach(() => startLanguage({ language: 'de', languages: ['de-DE'] }))
  afterEach(() => startLanguage({ language: 'en', languages: ['en-US'] }))

  test('a card and a row read German, their numbers and countdowns written the German way', () => {
    const card = draw(<MediaCard media={AIRING as never} to="/media/anilist:21"/>)
    expect([card.text('.airing-label'), card.text('.airing-value'), card.label('.detail-top > .score > svg'), card.text('.detail-top > .score')])
      .toEqual([['Bis Folge 1180:'], ['2 Tage, 3 Stunden'], 'Bewertung', ['82\u00a0%']])
    const row = draw(<MediaRow media={AIRING as never} to="/media/anilist:21"/>)
    expect([row.text('.score .secondary'), row.text('.airing')]).toEqual([['115.797 Nutzer'], ['Bis Folge 1180: 2 Tage']])
  })

  test('a card\'s and a row\'s genres read German, and are no links of their own', () => {
    const card = draw(<MediaCard media={AIRING as never} to="/media/anilist:21"/>)
    const row = draw(<MediaRow media={AIRING as never} to="/media/anilist:21"/>)
    expect([card.text('.chips > span.genre'), row.text('.chips > span.genre')]).toEqual([['Action', 'Abenteuer'], ['Action', 'Abenteuer', 'Komödie']])
    expect([card.host.querySelector('.chips a'), row.host.querySelector('.chips a')]).toEqual([null, null])
  })

  test('the home page\'s category tabs read German', () => {
    expect(draw(<CategoryTabs value={null} onChange={() => {}}/>).text('.tab')).toEqual(['Alle', 'Anime', 'Serien', 'Filme', 'Lesestoff'])
  })

  // one title, so not the tabs' plural Serien
  test('a preview\'s tag reads German', () => {
    expect([MOVIE, ANIME_SERIES].map(tagOf)).toEqual([['Film'], ['Serie']])
  })
})

describe('in Japanese', () => {
  beforeEach(() => startLanguage({ language: 'ja', languages: ['ja-JP'] }))
  afterEach(() => startLanguage({ language: 'en', languages: ['en-US'] }))

  test('a card\'s year reads the Japanese way', () => {
    expect(draw(<MediaCard media={{ ...LIVE_FILM, startDate: '2021-10-22' } as never} to="/media/jw:1"/>).text('.airing-value')).toEqual(['2021年'])
  })
})
