// FIRST: ../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from '../components/dom'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vite-plus/test'
import { print } from 'graphql'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { Route, Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { getRouterRoutePath, Route as AppRoute } from '../../../src/router/path'
import { releaseDateLabel } from '../../../src/utils/release-date'
import { share } from '../components/share'
import { memoryStorage } from '../party/fake-room'
import { TitlePreferenceProvider } from '../../../src/utils/use-title-preference'
import { setTitlePreference } from '../../../src/utils/title-preference'

// The preview and the title page against the details the worker has answered for each uri, the origins `origins`
// answers for each list of ids (undefined while that answer is out), and nothing for every other subscription. As urql
// 4.2.2's `computeNextState` does, a subscription keeps its last answer, and the operation it answered, while a new one
// starts. `tracked` is every uri a tracking subscription was asked on, unpaused, `trackedAs` the medium each named, and
// `asked` every input the details were asked by, unpaused. `units` is every input a book's chapters were asked by,
// unpaused, answered from `unitsByUri`. A book's tracking answers its summary in `bookSummaryByUri`, null where nothing
// tracks the book, with no tracker's.
const answers = vi.hoisted(() => ({ byUri: {} as Record<string, unknown>, origins: (_: string[]): unknown[] | undefined => undefined, tracked: [] as string[], trackedAs: [] as string[], asked: [] as unknown[], units: [] as unknown[], unitsByUri: {} as Record<string, unknown>, bookSummaryByUri: {} as Record<string, unknown> }))
vi.mock('urql', async () => {
  const { useRef } = await import('preact/hooks')
  return {
    useSubscription: ({ query, variables, pause }: { query: { definitions: { name?: { value: string } }[] }, variables: { input?: { uri?: string, ids?: string[], medium?: string } }, pause?: boolean }) => {
      const last = useRef<{ data?: unknown, operation?: unknown }>({})
      if (!pause && query.definitions[0]?.name?.value === 'MediaTracking') {
        answers.tracked.push(variables.input?.uri ?? '')
        answers.trackedAs.push(variables.input?.medium ?? 'no medium')
        const summary = variables.input?.medium === 'BOOK' ? answers.bookSummaryByUri[variables.input.uri ?? ''] : undefined
        if (summary !== undefined) last.current = { data: { tracking: { _id: `tracking:book:${variables.input?.uri}`, disagreements: [], summary, answers: [] } }, operation: { variables } }
      }
      const nodes = !pause && query.definitions[0]?.name?.value === 'GetMediaOrigins' ? answers.origins(variables.input?.ids ?? []) : undefined
      if (nodes) last.current = { data: { originPage: { nodes } }, operation: { variables } }
      if (!pause && query.definitions[0]?.name?.value === 'GetMediaDetails') answers.asked.push(variables.input)
      const media = !pause && query.definitions[0]?.name?.value === 'GetMediaDetails' ? answers.byUri[variables.input?.uri ?? ''] : undefined
      if (media) last.current = { data: { media }, operation: { variables } }
      if (!pause && query.definitions[0]?.name?.value === 'GetMediaUnits') {
        answers.units.push(variables.input)
        const units = answers.unitsByUri[variables.input?.uri ?? '']
        if (units) last.current = { data: { media: units }, operation: { variables } }
      }
      return [last.current]
    },
    useMutation: () => [{}, async () => ({})],
  }
})
vi.mock('lucide-react', () => Object.fromEntries(
  ['BookOpen', 'Check', 'ChevronDown', 'ExternalLink', 'MessageCircle', 'ChevronLeft', 'ChevronRight', 'ChevronsLeftRight', 'ChevronsRightLeft', 'Clapperboard', 'Frown', 'LayoutList', 'List', 'LoaderCircle', 'Lock', 'LucidePause', 'LucidePlay', 'LucideStar', 'Maximize', 'Meh', 'Minimize', 'Minus', 'Network', 'Plus', 'Search', 'Share2', 'Smile', 'Square', 'Star', 'User', 'Volume', 'Volume1', 'Volume2', 'VolumeX', 'X']
    .map(name => [name, () => null])))
vi.mock('../../../src/worker', () => ({
  trackerCheck: async () => {},
  fetchImdbTitleCredits: async () => undefined,
}))
vi.mock('../../../src/tracking/site-sessions', () => ({ trackerSignInChoices: { read: () => undefined, watch: () => () => {} }, isSiteConnected: () => false }))
vi.mock('../../../src/tracking/site-status', () => ({
  recordTrackerAnswers: () => {},
  siteStatuses: { record: () => {}, read: () => undefined, watch: () => () => {} },
}))
vi.mock('../../../src/components/yt-minimal-player', () => ({ default: () => null }))
vi.mock('../../../src/components/media-franchise', () => ({ default: () => null }))
// the labels each tracking row was last drawn with, the row itself drawn as ever
const rows = vi.hoisted(() => ({ labels: [] as unknown[] }))
vi.mock('../../../src/components/media-tracking', async importOriginal => {
  const { default: MediaTracking } = await importOriginal<typeof import('../../../src/components/media-tracking')>()
  return {
    default: (props: Parameters<typeof MediaTracking>[0]) => {
      rows.labels.push(props.labels)
      return <MediaTracking {...props}/>
    },
  }
})

const { default: MediaModal } = await import('../../../src/router/home/media-modal')
const { default: TitlePage } = await import('../../../src/router/title/index')
const { GET_MEDIA_DETAILS } = await import('../../../src/router/home/media-details')
const { startLanguage } = await import('../../../src/i18n')
const { OPEN_IN_NEW_TAB_KEY } = await import('../../../src/utils/open-in-new-tab')

const work = (id: number, title: string) => ({
  _id: `cl:${id}`,
  uri: `ag:(anilist:${id})`,
  origin: 'ag',
  id: String(id),
  handles: [],
  titles: [{ title, language: 'en', score: 1 }, { title: `${title} (second)`, language: 'ja', score: 1 }, { title: `${title} (third)`, language: 'en', score: 1 }],
  descriptions: [{ language: 'en', description: `${title}, described.` }],
  covers: [],
  banners: [],
  trailers: [],
  categories: ['ANIME'],
  type: 'TV',
  status: 'FINISHED',
  season: 'FALL',
  seasonYear: 2023,
  startDate: '2023-09-29',
  duration: 24,
  studios: ['Madhouse'],
  sourceMaterial: 'MANGA',
  genres: ['Fantasy'],
  tags: ['Travel'],
  relations: [],
  episodeCount: 2,
  settled: false,
  episodes: [1, 2].map(number => ({ _id: `ep:${id}-${number}`, uri: `ag:(anilist:${id}-${number})`, origin: 'ag', id: `${id}-${number}`, episodeNumber: number, titles: [{ title: `Episode ${number}` }], handles: [] })),
})
// the first source's answer: a title and a count, and nothing yet of the rest
const partial = (id: number) => ({
  ...work(id, ''), titles: [], descriptions: [], type: null, status: null, season: null, seasonYear: null, startDate: null, duration: null,
  studios: [], sourceMaterial: null, genres: [], tags: [], episodeCount: null, episodes: [],
})
const film = (id: number) => ({ ...work(id, 'Spirited Away'), type: 'MOVIE', categories: ['ANIME', 'MOVIE'], episodes: [] })
// Penguin Highway's modal, 2026-10-19: the answer naming the film's sources and the one saying every source has
// answered can land 17 ms apart, and the origins of those sources answer 34 ms after the answer naming them
const streamed = (settled: boolean) => ({
  ...film(3),
  settled,
  episodes: [{
    _id: 'ep:3-1', uri: 'ag:(anilist:3-1)', origin: 'ag', id: '3-1', episodeNumber: 1, titles: [],
    handles: settled ? [{ relation: 'SAME_AS', node: { uri: 'cr:GX1', origin: 'cr', url: 'https://www.crunchyroll.com/watch/GX1' } }] : [],
  }],
})
// Crunchyroll's origin, once `ready`
const crunchyroll = (ready: () => boolean) => (ids: string[]) =>
  !ids.includes('cr') ? [] : ready() ? [{ id: 'cr', name: 'Crunchyroll', icon: null, color: null }] : undefined
const sequel = { relation: 'SEQUEL', format: 'TV', node: { _id: 'anilist:9', uri: 'anilist:9', titles: [{ title: 'Frieren 2' }], covers: [] } }
// the worker's merged card for AniList's first pick beside Frieren, 2026-10-29
const violet = {
  rating: 1209,
  node: {
    _id: 'ag:(anilist:21827,mal:33352)', uri: 'ag:(anilist:21827,mal:33352)', origin: 'ag', id: '(anilist:21827,mal:33352)', url: null, handles: [],
    type: 'TV', status: 'FINISHED', startDate: '2018-01-11', titles: [{ title: 'Violet Evergarden' }], covers: [],
  },
}

beforeEach(() => {
  vi.stubGlobal('Image', class { onload?: () => void; set src (_: string) { setTimeout(() => this.onload?.()) } })
  // the pages carry the query string across a rewrite, read off the window, and name their address on its origin
  vi.stubGlobal('location', { search: '', origin: 'https://anime.fkn.app' })
})
const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  answers.byUri = {}
  answers.origins = () => undefined
  answers.tracked = []
  answers.trackedAs = []
  answers.asked = []
  answers.units = []
  answers.unitsByUri = {}
  answers.bookSummaryByUri = {}
  rows.labels = []
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const open = (path: string, page: () => preact.JSX.Element) => {
  const { hook, searchHook, navigate, history } = memoryLocation({ path, record: true })
  const tree = () => <Router hook={hook} searchHook={searchHook}><Route path={getRouterRoutePath(path.startsWith('/media/') ? AppRoute.MEDIA : AppRoute.TITLE)} component={page}/></Router>
  const host = mount(withIntl(tree()))
  hosts.push(host)
  return {
    host,
    history: history!,
    answer: (media: { uri: string, settled?: boolean }, asked = media.uri) => act(() => { answers.byUri[asked] = media; render(withIntl(tree()), host) }),
    navigate: (to: string) => act(() => { navigate(to) }),
  }
}
const preview = (uri: string) => open(`/media/${uri}`, () => <MediaModal mediaNodes={[]}/>)
const titlePage = (uri: string) => open(`/title/${uri}`, TitlePage)
// the modal draws in a portal on the page's body
const modal = () => document.body.querySelector('.modal')!

// each element's own classes, without emotion's
const classes = (elements: Iterable<Element>) => [...elements]
  .map(element => element.className.split(' ').filter(name => name && !name.startsWith('css-')).join('.'))
// The page's title, details and episodes. The separate tracker subscription never answers in this fixture.
// Its loading chips and their accessible names are covered in media-tracking-watched.test.tsx.
const pending = (root: Element) => classes([...root.querySelectorAll('[aria-hidden="true"]')]
  .filter(element => !element.parentElement!.closest('[aria-hidden="true"], .tracking-compact')))
// the lines of facts every anime has, each held until it arrives, the genres' and the tags' as tall as their pills
const HELD_FACTS = [...Array<string>(8).fill('fact.placeholder'), 'fact.placeholder.pills', 'fact.placeholder.pills', 'fact.placeholder']
// each fact's label, and its value or that it is held
const facts = (root: Element) => [...root.querySelectorAll('.facts > div')]
  .map(line => `${line.querySelector('dt')!.textContent}: ${line.classList.contains('placeholder') ? 'held' : line.querySelector('dd')!.textContent}`)

// each pill's words and where it leads, nothing for one that is no link
const pills = (root: Element) => [...root.querySelectorAll('.chips > .chip')].map(pill => [pill.textContent, pill.getAttribute('href')])
const click = (element: Element) => act(() => { element.dispatchEvent(Object.assign(new Event('click', { bubbles: true, cancelable: true }), { button: 0 })) })

test.each(['title', 'media'])('the %s heading changes language without changing the canonical or the work', route => {
  vi.stubGlobal('localStorage', memoryStorage())
  const media = { ...work(1, 'Frieren'), titles: [
    { language: 'en', title: 'Frieren' }, { language: 'jp-en', title: 'Sousou no Frieren' }, { language: 'jp', title: '葬送のフリーレン' },
  ] }
  const { host, answer, history } = open(`/${route}/${media.uri}`, () =>
    <TitlePreferenceProvider>{route === 'media' ? <MediaModal mediaNodes={[]}/> : <TitlePage/>}</TitlePreferenceProvider>)
  answer(media)
  const heading = () => route === 'media' ? modal().querySelector('.hero .stack > .title')! : host.querySelector('h1')!
  expect(heading().textContent).toBe('Frieren')
  act(() => setTitlePreference('jp'))
  expect(heading().textContent).toBe('葬送のフリーレン')
  if (route === 'title') {
    expect(heading().getAttribute('lang')).toBe('ja')
    expect(host.querySelector('.second')?.textContent).toBe('Frieren')
    expect(facts(host)).toContain('Also known as: Sousou no Frieren')
  }
  expect(history).toEqual([`/${route}/${media.uri}/frieren`])
  expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://anime.fkn.app/title/ag:(anilist:1)/frieren')
  expect(media.titles[0]?.title).toBe('Frieren')
})

describe('the preview', () => {
  test('offers Browse sources once the current video settles with no episodes, never for the next book', () => {
    const show = work(1, 'Frieren')
    const { answer, navigate } = preview(show.uri)
    const browse = () => modal().querySelector('.links button.browse')
    answer(show)
    expect(browse()).toBeNull()
    const missing = { ...show, episodes: [], settled: true }
    answer(missing)
    expect(browse()?.textContent).toBe('Browse sources')
    const book = { ...work(2, 'Blue Box'), categories: ['MANGA'], type: 'MANGA', episodes: [], settled: true }
    navigate('/media/' + book.uri)
    expect(browse()).toBeNull()
    answer(book)
    expect(browse()).toBeNull()
  })

  test('holds its title and description until the worker answers, then draws them', () => {
    const { answer } = preview(work(1, 'Frieren').uri)
    expect(pending(modal())).toEqual(['title-pending', 'description.pending'])

    answer(work(1, 'Frieren'))
    expect(pending(modal())).toEqual([])
    expect(modal().querySelector('.hero .stack > .title')!.textContent).toBe('Frieren')
    expect(modal().querySelectorAll('.episode')).toHaveLength(2)
  })

  test('holds each until its own field arrives, or every source has answered without it', () => {
    const { answer } = preview(work(1, 'Frieren').uri)
    answer(partial(1))
    expect(pending(modal())).toEqual(['title-pending', 'description.pending', 'episode.placeholder', 'episode.placeholder', 'episode.placeholder'])

    answer({ ...partial(1), settled: true })
    expect(pending(modal())).toEqual([])
  })

  // STUB-359. The worker says settled once every source has answered, one that failed or ran past its bound counted
  // (tests/unit/worker/media-settled.test.ts), so a settled answer missing a source's fields is that source failing.
  test('marks its sources loading over its title until every one has answered, a failed one counted', () => {
    const mark = () => modal().querySelector('.hero .stack > .line [role="img"]')?.getAttribute('aria-label')
    const { answer } = preview(work(1, 'Frieren').uri)
    answer(partial(1))
    expect(mark()).toBe('Loading')
    answer(work(1, 'Frieren'))
    expect(mark(), 'a first answer is not every one').toBe('Loading')

    answer({ ...partial(1), settled: true })
    expect(mark()).toBeUndefined()
    expect(modal().querySelector('.hero .stack > .line'), 'the control: its line still drawn').not.toBeNull()
  })

  test('marks each released episode row\'s sources loading until every source has answered and their origins have', () => {
    let ready = false
    answers.origins = crunchyroll(() => ready)
    const frieren = work(1, 'Frieren')
    // the second episode airs later, so it has no sources to wait for
    const named = (settled: boolean) => ({
      ...frieren,
      settled,
      status: 'RELEASING',
      nextAiringEpisode: { episodeNumber: 2, airingAt: '2099-01-01T00:00:00Z' },
      episodes: frieren.episodes.map(episode => ({ ...episode, handles: [{ relation: 'SAME_AS', node: { uri: `cr:${episode.id}`, origin: 'cr', url: `https://www.crunchyroll.com/watch/${episode.id}` } }] })),
    })
    const marks = () => [...modal().querySelectorAll('.episode')].map(row => row.querySelector('.origins [role="img"]')?.getAttribute('aria-label'))
    const { answer } = preview(frieren.uri)
    answer(named(false))
    expect(marks()).toEqual(['Loading', undefined])

    answer(named(true))
    expect(marks(), 'settled, before its sources\' origins answer').toEqual(['Loading', undefined])

    ready = true
    answer(named(true))
    expect(marks()).toEqual([undefined, undefined])
    expect(modal().querySelector('.episode .origins a')?.getAttribute('title'), 'the control: its source drawn').toBe('Watch on Crunchyroll')
  })

  test('does not mark the rows loading again when a source joins after the preview settled, as over its title', () => {
    let hidive = false
    answers.origins = ids => {
      const cr = crunchyroll(() => true)(ids)
      return !ids.includes('hidive') ? cr : hidive ? [...cr!, { id: 'hidive', name: 'HIDIVE', icon: null, color: null }] : undefined
    }
    const frieren = work(1, 'Frieren')
    const named = (settled: boolean, origins: string[]) => ({
      ...frieren,
      settled,
      episodes: frieren.episodes.map(episode => ({
        ...episode,
        handles: origins.map(origin => ({ relation: 'SAME_AS', node: { uri: `${origin}:${episode.id}`, origin, url: `https://${origin}.example/${episode.id}` } })),
      })),
    })
    const marks = () => [...modal().querySelectorAll('.episode')].map(row => row.querySelector('.origins [role="img"]')?.getAttribute('aria-label'))
    const line = () => modal().querySelector('.hero .stack > .line [role="img"]')
    const { answer } = preview(frieren.uri)
    answer(named(true, ['cr']))
    expect(marks()).toEqual([undefined, undefined])

    // a source past its bound joins, naming an origin that has not answered yet
    answer(named(false, ['cr', 'hidive']))
    expect(line(), 'over its title').toBeNull()
    expect(marks()).toEqual([undefined, undefined])

    hidive = true
    answer(named(false, ['cr', 'hidive']))
    expect(modal().querySelectorAll('.episode .origins span[title="HIDIVE"]'), 'the control: the joined source drawn').toHaveLength(2)
  })

  // HOR-1017: the owner, "Probably put the release date somewhere like, under the titles"; HOR-830 moved it into
  // the line over a series' title, round 3's Cinematic
  test('draws a series\' release date in the line over its title and beside its description, its season without a day, and nothing without either', () => {
    const frieren = work(1, 'Frieren')
    const { answer } = preview(frieren.uri)
    const line = () => modal().querySelector('.hero .stack > .line + .title')?.previousElementSibling?.textContent
    answer(frieren)
    expect(line()).toBe(`TV Show · ${releaseDateLabel('2023-09-29')} · 2 Episodes`)
    expect(facts(modal())).toEqual([`Aired: ${releaseDateLabel('2023-09-29')}`])
    const seasonOnly = { ...frieren, startDate: null, settled: true }
    answer(seasonOnly)
    expect(line()).toBe('TV Show · Fall 2023 · 2 Episodes')
    expect(facts(modal())).toContain('Aired: Fall 2023')
    const undated = { ...seasonOnly, season: null, seasonYear: null }
    answer(undated)
    expect(line()).toBe('TV Show · 2 Episodes')
    expect(facts(modal())).toEqual([])
  })

  // HOR-1059: the owner, "there's spacing between "More details" and the tracking elements. I don't want that."
  test('draws a series\' tracking first in its description\'s column, beside the facts and links', () => {
    const { answer } = preview(work(1, 'Frieren').uri)
    answer(work(1, 'Frieren'))
    expect(classes(modal().querySelector('.content > .columns > .main')!.children)).toEqual(['tracking-compact', 'description'])
    expect(classes(modal().querySelector('.content > .columns > .side')!.children)).toEqual(['chips', 'facts', 'links'])
  })

  // the owner, 2026-10-30: "for the movie, I think in the end I actually prefer the same as series, so 1: cinematic"
  test('draws a film\'s title over its trailer with Play and the tracking on one row under it, its services under its description', () => {
    const { answer } = preview(film(3).uri)
    answer(film(3))
    expect(classes(modal().querySelector('.hero.film > .over')!.children)).toEqual(['stack', 'movie'])
    expect(modal().querySelector('.over > .stack > .title')!.textContent).toBe('Spirited Away')
    expect(classes(modal().querySelector('.over > .movie > .actions')!.children)).toEqual(['play-pending', 'tracking-compact'])
    expect(classes(modal().querySelector('.content > .columns > .main')!.children)).toEqual(['description', 'sources'])
    expect(classes(modal().querySelector('.content > .columns > .side')!.children)).toEqual(['chips', 'links'])
  })

  // "could we keep the same tag looking categories, same looking score as the 2: Split header example"
  test('draws a film\'s format, release and length over its title, its score and categories as chips beside its column', () => {
    const scored = { ...film(3), averageScore: 81 }
    const { answer } = preview(scored.uri)
    answer(scored)
    expect(modal().querySelector('.over > .stack > .line')!.textContent).toBe(`Movie · ${releaseDateLabel('2023-09-29')} · 24m`)
    expect(modal().querySelector('.side > .score')!.textContent).toBe('81%')
    expect(classes(modal().querySelectorAll('.side > .chips > *'))).toEqual(['chip.genre', 'chip.tag'])
    expect([...modal().querySelectorAll('.side > .chips > *')].map(chip => chip.textContent)).toEqual(['Fantasy', 'Travel'])
    expect(modal().querySelector('.facts'), 'no series facts').toBeNull()
  })

  test('renders site rating chips in preview sidebar while keeping .side > .score direct', () => {
    const rated = {
      ...film(3),
      averageScore: 84,
      ratings: [
        { source: 'IMDb', value: 8.6, scale: 10 },
        { source: 'Rotten Tomatoes', value: 92, scale: 100 },
      ],
    }
    const { answer } = preview(rated.uri)
    answer(rated)
    expect(modal().querySelector('.side > .score')!.textContent).toBe('84%')
    expect([...modal().querySelectorAll('.side > .ratings > .rating-chip')].map(el => el.textContent)).toEqual(['IMDb 8.6', 'Rotten Tomatoes 92%'])
    expect([...modal().querySelectorAll('.side > .ratings .rating-source')].map(el => el.textContent)).toEqual(['IMDb', 'Rotten Tomatoes'])
    expect([...modal().querySelectorAll('.side > .ratings .rating-value')].map(el => el.textContent)).toEqual(['8.6', '92%'])
  })

  // STUB-362: the owner, "Genre tags on media-preview/details should be clickable and redirect on genre search"
  test('draws each genre the site lists by as a link to the search for it, in the page\'s language, which leaves the preview for the search page', async () => {
    const frieren = { ...work(1, 'Frieren'), genres: ['Comedy', 'Award Winning'] }
    const { answer, history } = preview(frieren.uri)
    try {
      await startLanguage({ language: 'de', languages: ['de-DE'] })
      answer(frieren)
      expect(pills(modal().querySelector('.side')!), 'a genre a site lists by, one no source lists by outside a season, and a tag').toEqual([
        ['Komödie', '/search?genre=Comedy'], ['Award Winning', null], ['Travel', null],
      ])
    } finally {
      await startLanguage({ language: 'en', languages: ['en-US'] })
    }

    click(modal().querySelector('.side a.genre')!)
    expect(history.at(-1)).toBe('/search?genre=Comedy')
    expect(document.body.querySelector('.modal'), 'the preview closed').toBeNull()
  })

  test('exposes an accessible dialog that closes on Escape or via its Close button', () => {
    const { answer, history } = preview(work(1, 'Frieren').uri)
    answer(work(1, 'Frieren'))
    const dialog = modal()
    expect(dialog.getAttribute('role')).toBe('dialog')
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    const labelledBy = dialog.getAttribute('aria-labelledby')
    expect(labelledBy).toBeTruthy()
    expect(document.getElementById(labelledBy!)?.textContent).toBe('Frieren')

    const more = dialog.querySelector('.links > .more')!
    act(() => { more.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), { key: 'Escape' })) })
    expect(document.body.querySelector('.modal')).toBeNull()
    expect(history.at(-1)).toBe('/')

    const second = preview(work(2, 'Dungeon Meshi').uri)
    second.answer(work(2, 'Dungeon Meshi'))
    const closeBtn = modal().querySelector('button.close')!
    expect(closeBtn.getAttribute('aria-label')).toBe('Close')
    click(closeBtn)
    expect(document.body.querySelector('.modal')).toBeNull()
    expect(second.history.at(-1)).toBe('/')
  })

  // a source joining later turns the media unsettled again, as JustWatch answering after the rest have does
  test('holds nothing a second time once every source has answered, though a source joins later', () => {
    const late = { ...partial(3), type: 'MOVIE' }
    const { answer } = preview(late.uri)
    answer(late)
    expect(pending(modal()), 'the control: held while a source is out').toEqual(['title-pending', 'play-pending', 'description.pending', ...Array<string>(3).fill('source-pending')])

    answer({ ...late, settled: true })
    expect(pending(modal())).toEqual([])
    answer({ ...late, settled: false })
    expect(pending(modal())).toEqual([])
    expect(modal().querySelector('.main > .none')!.textContent).toBe('No sources yet')
  })

  test('a film settled before its sources\' origins answer holds Play\'s place, and never reads No sources yet', () => {
    let ready = false
    answers.origins = crunchyroll(() => ready)
    const { answer } = preview(film(3).uri)
    answer(streamed(false))
    expect(modal().querySelector('.play-pending'), 'the control: held while a source is out').not.toBeNull()

    answer(streamed(true))
    expect(modal().querySelector('.main > .none')).toBeNull()
    expect(modal().querySelector('.play-pending')).not.toBeNull()

    ready = true
    answer(streamed(true))
    expect(modal().querySelector('.actions > a.play'), 'the control: Play, once its origin answers').not.toBeNull()
    expect(modal().querySelector('.main > .none')).toBeNull()
  })

  test('a film whose answered source gives none holds Play\'s place while a source named later is out', () => {
    let ready = false
    answers.origins = ids => ids.includes('cr') ? crunchyroll(() => ready)(ids) : ids.length ? [] : undefined
    const anilist = { relation: 'SAME_AS', node: { uri: 'anilist:3-1', origin: 'anilist', url: 'https://anilist.co/anime/3' } }
    const naming = (settled: boolean, ...handles: unknown[]) => ({ ...film(3), settled, episodes: [{ ...streamed(true).episodes[0]!, handles }] })
    const { answer } = preview(film(3).uri)
    answer(naming(false, anilist))
    answer(naming(true, anilist, ...streamed(true).episodes[0]!.handles))
    expect(modal().querySelector('.main > .none')).toBeNull()
    expect(modal().querySelector('.play-pending')).not.toBeNull()

    ready = true
    answer(naming(true, anilist, ...streamed(true).episodes[0]!.handles))
    expect(modal().querySelector('.actions > a.play'), 'the control: Play, once its origin answers').not.toBeNull()
  })

  // the worker answers no origins for an empty list of ids
  test('a film whose episode names no source reads No sources yet once settled', () => {
    answers.origins = ids => ids.length ? [] : undefined
    const { answer } = preview(film(3).uri)
    answer({ ...streamed(false), settled: true })
    expect(modal().querySelector('.main > .none')!.textContent).toBe('No sources yet')
  })

  test('draws no episode rows for a film, nor their placeholders before the worker says it is one', () => {
    const { answer } = preview(film(3).uri)
    expect(modal().querySelectorAll('.episode, .episodes')).toHaveLength(0)

    answer(film(3))
    expect(modal().querySelectorAll('.episode, .episodes')).toHaveLength(0)
    expect(modal().querySelector('.movie'), 'the control: drawn as a film').not.toBeNull()
  })

  const header = () => modal().querySelector('.trailer')!.getAttribute('style') ?? ''
  const posterOnly = { ...work(1, 'Frieren'), covers: [{ language: 'en', url: 'https://img.test/frieren-cover.jpg' }] }
  const trailer = { uri: 'yt:a', origin: 'yt', id: 'a', url: 'https://www.youtube.com/watch?v=a' }
  const withBanner = (url: string, trailers: typeof trailer[] = []) => ({ ...posterOnly, banners: [{ language: 'en', url }], trailers })
  const loads = () => act(() => new Promise(resolve => setTimeout(resolve, 10)))
  // the probe caches each url for the whole file, so every test names banners of its own
  const images = (fails = (_: string) => false) => {
    const requested: string[] = []
    vi.stubGlobal('Image', class {
      onload?: () => void
      onerror?: () => void
      set src (url: string) {
        requested.push(url)
        setTimeout(() => fails(url) ? this.onerror?.() : this.onload?.())
      }
    })
    return requested
  }

  test('heads with the banner when the work has one', async () => {
    const { answer } = preview(posterOnly.uri)
    answer(withBanner('https://img.test/frieren-banner.jpg'))
    await loads()
    expect(header()).toContain('https://img.test/frieren-banner.jpg')
  })

  test('heads with the poster when it has none', async () => {
    const { answer } = preview(posterOnly.uri)
    answer(posterOnly)
    await loads()
    expect(header()).toContain('https://img.test/frieren-cover.jpg')
  })

  test('heads with the poster when no banner loads', async () => {
    images(url => url.includes('broken'))
    const { answer } = preview(posterOnly.uri)
    answer(withBanner('https://img.test/frieren-broken-banner.jpg'))
    await loads()
    expect(header()).toContain('https://img.test/frieren-cover.jpg')
  })

  test('loads no banner while a trailer plays', async () => {
    const requested = images()
    const { answer } = preview(posterOnly.uri)
    answer(withBanner('https://img.test/frieren-trailer-banner.jpg', [trailer]))
    await loads()
    expect(header()).not.toContain('url(')
    expect(requested).not.toContain('https://img.test/frieren-trailer-banner.jpg')

    answer(withBanner('https://img.test/frieren-trailer-banner.jpg'))
    await loads()
    expect(requested, 'the control: loaded once no trailer plays').toContain('https://img.test/frieren-trailer-banner.jpg')
    expect(header()).toContain('https://img.test/frieren-trailer-banner.jpg')
  })

  describe('trailer fullscreen', () => {
    let savedEnabled: PropertyDescriptor | undefined
    let savedElement: PropertyDescriptor | undefined
    let savedExit: PropertyDescriptor | undefined
    let savedRequest: PropertyDescriptor | undefined
    let active: Element | null
    let requestSpy: ReturnType<typeof vi.fn>
    let exitSpy: ReturnType<typeof vi.fn>

    const setFullscreen = (element: Element | null) => {
      active = element
      act(() => { document.dispatchEvent(new Event('fullscreenchange')) })
    }

    const stubFullscreen = (enabled: boolean) => {
      active = null
      requestSpy = vi.fn(async function (this: Element) { setFullscreen(this) })
      exitSpy = vi.fn(async () => { setFullscreen(null) })
      Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => enabled })
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => active })
      Object.defineProperty(document, 'exitFullscreen', { configurable: true, writable: true, value: exitSpy })
      Object.defineProperty(Element.prototype, 'requestFullscreen', { configurable: true, writable: true, value: requestSpy })
    }

    beforeEach(() => {
      savedEnabled = Object.getOwnPropertyDescriptor(document, 'fullscreenEnabled')
      savedElement = Object.getOwnPropertyDescriptor(document, 'fullscreenElement')
      savedExit = Object.getOwnPropertyDescriptor(document, 'exitFullscreen')
      savedRequest = Object.getOwnPropertyDescriptor(Element.prototype, 'requestFullscreen')
    })

    afterEach(() => {
      const restore = (target: object, key: string, descriptor: PropertyDescriptor | undefined) => {
        if (descriptor) Object.defineProperty(target, key, descriptor)
        else delete (target as Record<string, unknown>)[key]
      }
      restore(document, 'fullscreenEnabled', savedEnabled)
      restore(document, 'fullscreenElement', savedElement)
      restore(document, 'exitFullscreen', savedExit)
      restore(Element.prototype, 'requestFullscreen', savedRequest)
    })

    test('toggles trailer fullscreen and updates button label', async () => {
      stubFullscreen(true)
      const { answer } = preview(posterOnly.uri)
      answer(withBanner('https://img.test/frieren-fs-banner.jpg', [trailer]))

      const button = modal().querySelector('.trailer .player-controls button.fullscreen')!
      expect(button).not.toBeNull()
      expect(button.getAttribute('aria-label')).toBe('Enter fullscreen')

      click(button)
      await loads()
      const trailerBox = modal().querySelector('.trailer')!
      expect(requestSpy).toHaveBeenCalledTimes(1)
      expect(requestSpy.mock.instances[0]).toBe(trailerBox)
      expect(button.getAttribute('aria-label')).toBe('Exit fullscreen')

      click(button)
      await loads()
      expect(exitSpy).toHaveBeenCalledTimes(1)
      expect(button.getAttribute('aria-label')).toBe('Enter fullscreen')
    })

    test('ignores Escape in the modal while trailer is fullscreen and closes after exit', async () => {
      stubFullscreen(true)
      const { answer, history } = preview(posterOnly.uri)
      answer(withBanner('https://img.test/frieren-fs-esc.jpg', [trailer]))

      const button = modal().querySelector('.trailer .player-controls button.fullscreen')!
      click(button)
      await loads()
      expect(active).toBe(modal().querySelector('.trailer'))

      act(() => {
        modal().dispatchEvent(Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), { key: 'Escape' }))
      })
      expect(document.body.querySelector('.modal'), 'Escape while fullscreen keeps modal open').not.toBeNull()

      setFullscreen(null)
      act(() => {
        modal().dispatchEvent(Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), { key: 'Escape' }))
      })
      expect(document.body.querySelector('.modal'), 'Escape after exit closes modal').toBeNull()
      expect(history.at(-1)).toBe('/')
    })

    test('hides fullscreen button when document fullscreen is disabled', () => {
      stubFullscreen(false)
      const { answer } = preview(posterOnly.uri)
      answer(withBanner('https://img.test/frieren-fs-off.jpg', [trailer]))

      expect(modal().querySelector('.trailer .player-controls button.playback')).not.toBeNull()
      expect(modal().querySelector('.trailer .player-controls button.fullscreen')).toBeNull()
    })

    test('exits fullscreen if the trailer disappears while fullscreen', async () => {
      stubFullscreen(true)
      const { answer } = preview(posterOnly.uri)
      answer(withBanner('https://img.test/frieren-fs-drop.jpg', [trailer]))

      const button = modal().querySelector('.trailer .player-controls button.fullscreen')!
      click(button)
      await loads()
      expect(active).toBe(modal().querySelector('.trailer'))

      answer(withBanner('https://img.test/frieren-fs-drop.jpg', []))
      await loads()
      expect(exitSpy).toHaveBeenCalledTimes(1)
      expect(active).toBeNull()
    })

    test('restores modal focus on fullscreen exit only when focus fell to body', async () => {
      stubFullscreen(true)
      const { answer } = preview(posterOnly.uri)
      answer(withBanner('https://img.test/frieren-fs-focus.jpg', [trailer]))

      const dialog = modal() as HTMLElement
      const button = dialog.querySelector('.trailer .player-controls button.fullscreen') as HTMLButtonElement
      const savedActive = Object.getOwnPropertyDescriptor(document, 'activeElement')
      const focusSpy = vi.spyOn(dialog, 'focus')
      let focused: Element = document.body
      Object.defineProperty(document, 'activeElement', { configurable: true, get: () => focused })
      try {
        click(button)
        await loads()
        expect(active).toBe(dialog.querySelector('.trailer'))
        focusSpy.mockClear()

        focused = button
        setFullscreen(null)
        expect(focusSpy).not.toHaveBeenCalled()

        click(button)
        await loads()
        focused = document.body
        setFullscreen(null)
        expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true })
      } finally {
        focusSpy.mockRestore()
        if (savedActive) Object.defineProperty(document, 'activeElement', savedActive)
        else delete (document as unknown as Record<string, unknown>).activeElement
      }
    })
  })
})

describe('the title page', () => {
  test('holds its season, title, second title, chips, description, play button and relations until the worker answers, then draws them', () => {
    const frieren = { ...work(1, 'Frieren'), relations: [sequel] }
    const { host, answer } = titlePage(frieren.uri)
    expect(pending(host)).toEqual(['pending', 'pending', 'pending', 'pending', 'description', 'play-pending', ...HELD_FACTS, 'relations.placeholder'])
    expect(host.querySelector('[data-episodes]'), 'no Episodes heading before the work is known not to be a film').toBeNull()

    answer(frieren)
    expect(pending(host)).toEqual([])
    expect(host.querySelector('h1')!.textContent).toBe('Frieren')
    expect(host.querySelectorAll('[data-episodes] .episode')).toHaveLength(2)
    expect(host.querySelector('[data-relations] .relation-card')!.textContent).toContain('Frieren 2')
  })

  test('holds each until its own field arrives, or every source has answered without it', () => {
    const { host, answer } = titlePage(work(1, 'Frieren').uri)
    answer(partial(1))
    expect(pending(host)).toEqual(['pending', 'pending', 'pending', 'pending', 'description', ...HELD_FACTS, 'relations.placeholder', 'episode.placeholder', 'episode.placeholder', 'episode.placeholder'])

    answer({ ...partial(1), settled: true })
    expect(pending(host)).toEqual([])
  })

  test('holds nothing a second time once every source has answered, though a source joins later', () => {
    const late = { ...partial(3), type: 'MOVIE' }
    const { host, answer } = titlePage(late.uri)
    answer(late)
    // less Format, which it names, and Episodes, which a film has no line for
    expect(pending(host), 'the control: held while a source is out').toEqual(['pending', 'pending', 'pending', 'description', 'pending', ...HELD_FACTS.slice(2), 'relations.placeholder'])

    answer({ ...late, settled: true })
    expect(pending(host)).toEqual([])
    answer({ ...late, settled: false })
    expect(pending(host)).toEqual([])
  })

  test('a film settled before its sources\' origins answer holds its buttons\' place until they do', () => {
    let ready = false
    answers.origins = crunchyroll(() => ready)
    const { host, answer } = titlePage(film(3).uri)
    answer(streamed(false))
    expect(host.querySelector('.watch.film .pending'), 'the control: held while a source is out').not.toBeNull()

    answer(streamed(true))
    expect(host.querySelector('.watch.film .pending')).not.toBeNull()

    ready = true
    answer(streamed(true))
    expect([...host.querySelectorAll('.watch.film a .name')].map(name => name.textContent)).toEqual(['Crunchyroll'])
  })

  // STUB-362
  test('draws each genre the site lists by as a link to the search for it, in the page\'s language, and each tag as no link', async () => {
    const frieren = { ...work(1, 'Frieren'), genres: ['Comedy', 'Sport', 'Award Winning'] }
    const { host, answer, history } = titlePage(frieren.uri)
    try {
      await startLanguage({ language: 'de', languages: ['de-DE'] })
      answer(frieren)
      expect(pills(host.querySelector('.facts')!), 'JustWatch\'s Sport by stub.fkn.app\'s spelling').toEqual([
        ['Komödie', '/search?genre=Comedy'], ['Sport', '/search?genre=Sports'], ['Award Winning', null], ['Travel', null],
      ])
    } finally {
      await startLanguage({ language: 'en', languages: ['en-US'] })
    }

    click(host.querySelectorAll('.facts a.genre')[1]!)
    expect(history.at(-1)).toBe('/search?genre=Sports')
  })

  test('holds a line for each fact every anime has in its place, until it arrives or every source has answered without it', () => {
    const { host, answer } = titlePage(work(1, 'Frieren').uri)
    const first = { ...partial(1), type: 'TV', genres: ['Fantasy'] }
    answer(first)
    expect(facts(host)).toEqual([
      'Format: TV Show', 'Episodes: held', 'Episode length: held', 'Status: held', 'Aired: held', 'Season: held', 'Studios: held',
      'Source: held', 'Genres: Fantasy', 'Tags: held', 'Also known as: held',
    ])

    answer({ ...first, settled: true })
    expect(facts(host)).toEqual(['Format: TV Show', 'Genres: Fantasy'])
  })

  test('names its sections, its controls and its credits in English', () => {
    const voice = (name: string, language: string) => ({ name, language, image: null, url: null })
    const credited = {
      ...work(1, 'Frieren'),
      relations: [sequel],
      recommendations: [violet],
      trailers: [{ uri: 'yt:a', origin: 'yt', id: 'a', url: 'https://www.youtube.com/watch?v=a' }],
      characters: [
        { name: 'Frieren', role: 'MAIN', image: null, url: null, voiceActors: [voice('Atsumi Tanezaki', 'ja'), voice('Mallorie Rodak', 'en')] },
        { name: 'Himmel', role: 'SUPPORTING', image: null, url: null, voiceActors: [voice('Nobuhiko Okamoto', 'ja')] },
        { name: 'Flamme', role: 'BACKGROUND', image: null, url: null, voiceActors: [] },
      ],
      staff: [{ name: 'Keiichirou Saitou', roles: ['Director', 'Storyboard'], image: null, url: null }],
      themes: [{ kind: 'OP', sequence: 1, title: 'Yuusha', artists: ['YOASOBI', 'Ayase'], video: 'https://v.animethemes.moe/a.webm' }],
    }
    const { host, answer } = titlePage(credited.uri)
    answer(credited)
    const texts = (selector: string) => [...host.querySelectorAll(selector)].map(element => element.textContent)
    const attributes = (selector: string, name: string) => [...host.querySelectorAll(selector)].map(element => element.getAttribute(name))
    expect(texts('.heading > .chips > .chip')).toEqual(['2 Episodes', 'TV Show', 'Finished'])
    expect(texts('[data-relations] h2 > span, [data-episodes] > h2, [data-recommendations] h2 > span, [data-characters] h2 > span, [data-staff] > h2, [data-themes] > h2'))
      .toEqual(['Relations', 'Episodes', 'Recommendations', 'Characters', 'Staff', 'Themes'])
    expect(texts('[data-relations] .relation-card .relation')).toEqual(['Sequel'])
    expect(attributes('[data-characters] select', 'aria-label')).toEqual(['Language'])
    expect(texts('[data-characters] option')).toEqual(['Japanese', 'English'])
    expect(texts('.person:not(.actor) .detail')).toEqual(['Main', 'Supporting', 'Background', 'Director, Storyboard'])
    expect(host.querySelector('.person.actor a.name')?.getAttribute('href')).toBe('/person/name:Atsumi%20Tanezaki/atsumi-tanezaki?from=Frieren')
    expect(host.querySelector('[data-staff] .person a.name')?.getAttribute('href')).toBe('/person/name:Keiichirou%20Saitou/keiichirou-saitou?from=Frieren')
    expect(texts('[data-themes] .theme > span')).toEqual(['OP1', 'Yuusha', 'YOASOBI, Ayase'])
    expect(host.querySelector('[data-themes] li :is(button, a, video, audio, iframe)'), 'an older answer still has its video URL').toBeNull()
    expect(['aria-label', 'title'].flatMap(name => attributes('.actions .icon', name))).toEqual(['Share', 'Trailer', 'Share', 'Trailer'])

    const searchInput = host.querySelector('[data-characters-search]') as HTMLInputElement
    act(() => {
      searchInput.value = 'okamoto'
      searchInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect([...host.querySelectorAll('[data-characters] .credits > li')]).toHaveLength(1)
    expect(host.querySelector('[data-characters] .credits > li .person:not(.actor) .name')?.textContent).toBe('Himmel')

    act(() => {
      searchInput.value = 'nobody match'
      searchInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(host.querySelector('[data-characters] .empty')?.textContent).toBe('No matching characters')
  })

  test('renders a theme version badge only for grouped variants', () => {
    const withVariants = {
      ...work(1, 'One Piece'),
      themes: [
        { kind: 'OP', sequence: 1, group: null, title: 'We Are!', artists: ['Hiroshi Kitadani'], video: null },
        { kind: 'OP', sequence: 1, group: 'English Version', title: 'We Are!', artists: [], video: null },
        { kind: 'OP', sequence: 1, group: 'English Version - 4Kids', title: 'One Piece Theme', artists: [], video: null },
      ],
    }
    const { host, answer } = titlePage(withVariants.uri)
    answer(withVariants)
    const rows = [...host.querySelectorAll('[data-themes] .theme')]
    expect(rows).toHaveLength(3)
    expect(rows[0]!.querySelector('.group')).toBeNull()
    expect(rows[1]!.querySelector('.group')?.textContent).toBe('English Version')
    expect(rows[1]!.querySelector('.group')?.getAttribute('dir')).toBe('auto')
    expect(rows[2]!.querySelector('.group')?.textContent).toBe('English Version - 4Kids')
  })

  test('holds a full page of relations: three cards and the page buttons under them', () => {
    const { host } = titlePage(work(1, 'Frieren').uri)
    expect(host.querySelectorAll('.relations.placeholder > .grid > *')).toHaveLength(3)
    expect(host.querySelector('.relations.placeholder > .grid + .pages')).not.toBeNull()
  })

  test('holds a place for relations on an address naming any anime catalogue, as AniList joins one later', () => {
    const { host } = titlePage('ag:(mal:21)')
    expect(pending(host)).toContain('relations.placeholder')
  })

  test('holds no place for relations on an address naming no anime catalogue, as AniList, the one source naming them, describes none', () => {
    const show = { ...work(4, 'The Boys'), uri: 'ag:(jw:ts78125)' }
    const { host, answer } = titlePage(show.uri)
    expect(pending(host), 'the control: the rest held').toEqual(['pending', 'pending', 'pending', 'description', 'play-pending'])

    answer(show)
    expect(host.querySelector('h1')!.textContent, 'the control: answered, with sources still out').toBe('The Boys')
    expect(pending(host)).toEqual([])
  })

  // only the clock is faked, so nothing but its tick draws the page again
  test('draws Play on the clock\'s next tick once the first episode has aired', () => {
    vi.useFakeTimers({ now: Date.parse('2026-10-16T13:59:50Z'), toFake: ['Date', 'setInterval', 'clearInterval'] })
    const airing = { ...work(1, 'Frieren'), status: 'RELEASING', nextAiringEpisode: { episodeNumber: 1, airingAt: '2026-10-16T14:00:00Z' } }
    const { host, answer } = titlePage(airing.uri)
    answer(airing)
    expect(host.querySelector('.episode.unreleased .number')?.textContent, 'the control: the first is not out yet').toBe('1')
    expect(host.querySelector('.play')).toBeNull()

    act(() => { vi.advanceTimersByTime(30_000) })
    expect(host.querySelector('.episode.unreleased .number')?.textContent, 'the control: its row lit up').toBe('2')
    expect(host.querySelector('.play')?.getAttribute('href')).toBe(`/watch/${airing.uri}/ag:(anilist:1-1)`)
  })

  // a film with its one episode, dated as given
  const dated = (startDate: string, releaseDate?: string) => ({
    ...film(3),
    startDate,
    episodes: [{ _id: 'ep:3-1', uri: 'ag:(anilist:3-1)', origin: 'ag', id: '3-1', episodeNumber: 1, titles: [], handles: [], releaseDate }],
  })

  test('a film not out yet reads Releases and draws no Play, as the modal does', () => {
    vi.useFakeTimers({ now: Date.parse('2026-10-17T03:00:00Z'), toFake: ['Date', 'setInterval', 'clearInterval'] })
    const out = titlePage(dated('2001-07-20').uri)
    out.answer(dated('2001-07-20'))
    expect(facts(out.host), 'the control: a film out reads Aired').toContain('Aired: Jul 20, 2001')
    expect(out.host.querySelector('.play'), 'the control: and draws Play').not.toBeNull()
    unmount(hosts.pop()!)

    const { host, answer } = titlePage(dated('2027-03-05').uri)
    answer(dated('2027-03-05'))
    expect(facts(host)).toContain('Releases: Mar 5, 2027')
    expect(facts(host).some(fact => fact.startsWith('Aired'))).toBe(false)
    expect(host.querySelector('.play')).toBeNull()
  })

  test('a film whose episode is dated days from its own day is out by its own day', () => {
    vi.useFakeTimers({ now: Date.parse('2026-10-17T03:00:00Z'), toFake: ['Date', 'setInterval', 'clearInterval'] })
    // its own day ahead, its episode's time weeks behind it (a screening)
    const { host, answer } = titlePage(dated('2026-12-24', '2026-10-01T12:00:00Z').uri)
    answer(dated('2026-12-24', '2026-10-01T12:00:00Z'))
    expect(host.querySelector('h1')!.textContent, 'the control: answered').toBe('Spirited Away')
    expect(host.querySelector('.play')).toBeNull()
  })

  test('draws no Episodes section for a film, before or after the worker answers', () => {
    const { host, answer } = titlePage(film(3).uri)
    expect(host.querySelector('[data-episodes]')).toBeNull()

    answer(film(3))
    expect(host.querySelector('h1')!.textContent, 'the control: answered').toBe('Spirited Away')
    expect(host.querySelector('[data-episodes]')).toBeNull()
  })

  test('names no episode count in a film\'s chips or facts', () => {
    const one = { ...film(3), episodeCount: 1, settled: true }
    const { host, answer } = titlePage(one.uri)
    answer(one)
    expect([...host.querySelectorAll('.heading > .chips > .chip')].map(chip => chip.textContent)).toEqual(['Movie', 'Finished'])
    expect(facts(host).filter(line => line.startsWith('Episodes'))).toEqual([])
    expect(facts(host)[0], 'the control: its facts drawn').toBe('Format: Movie')
  })

  // the sites beside Play and the film's buttons each ask for their origins, and the sites' answer can land first
  test('draws none of a film\'s services beside Play, though the sites there have their origins before its buttons do', () => {
    const sites = { anilist: 'AniList', hoopla: 'Hoopla', tubi: 'Tubi' }
    const offered = { ...dated('2001-07-20'), handles: Object.keys(sites).map(origin => ({ relation: 'SAME_AS', node: { uri: `${origin}:3`, origin, url: `https://${origin}.test/3` } })) }
    const nodes = (ids: string[]) => Object.entries(sites).filter(([id]) => ids.includes(id)).map(([id, name]) => ({ id, name, icon: `https://${id}.test/icon.png`, color: null }))
    answers.origins = ids => ids.includes('anilist') ? nodes(ids) : undefined
    const { host, answer } = titlePage(offered.uri)
    answer(offered)
    const row = () => [...host.querySelectorAll('.actions .origins > .origin')].map(site => site.getAttribute('title'))
    expect(host.querySelectorAll('.heading > .watch .source'), 'the control: the buttons have no origins yet').toHaveLength(0)
    expect(row()).toEqual(['AniList'])

    answers.origins = nodes
    answer(offered)
    expect([...host.querySelectorAll('.heading > .watch .source .name')].map(name => name.textContent), 'the control: the buttons name them').toEqual(['Hoopla', 'Tubi'])
    expect(row()).toEqual(['AniList'])
  })
})

// AniList numbers anime and manga in one space, and a book with no MyAnimeList id (many webtoons and novels) has an
// address of AniList ids alone, as every relation card links to, whose copy files no category until AniList answers
describe('a book opened at an address of AniList ids alone', () => {
  const book = { ...work(119257, 'Omniscient Reader'), categories: ['MANGA'], type: 'MANGA', episodes: [], episodeCount: null, streamingLinks: [] }
  const copy = { ...book, titles: book.titles.slice(0, 1), descriptions: [], categories: [], type: null }
  const anime = work(1, 'Frieren')

  for (const [name, open, root] of [['the title page', titlePage, (host: HTMLElement) => host], ['the preview', preview, () => modal()]] as const) {
    test(`${name} draws no tracking row and asks no tracker as the relation's copy, and a book's row, asked as a book, once filed a manga`, () => {
      const { host, answer } = open(book.uri)
      expect(root(host).querySelector('.tracking-compact'), 'before any answer').toBeNull()
      answer(copy)
      expect(root(host).querySelector('.tracking-compact'), "the relation's copy").toBeNull()
      expect(answers.tracked).toEqual([])
      answer({ ...book, settled: true })
      expect(root(host).querySelector('.tracking-compact option[value="WATCHING"]')?.textContent, 'filed a manga').toBe('Reading')
      expect(answers.tracked).toContain(book.uri)
      expect([...new Set(answers.trackedAs)]).toEqual(['BOOK'])
    })

    test(`${name} draws an anime's tracking row and asks the trackers once its source files it, at the same kind of address`, () => {
      const { host, answer } = open(anime.uri)
      answer(anime)
      expect(root(host).querySelector('.tracking-compact option[value="WATCHING"]')?.textContent).toBe('Watching')
      expect(answers.tracked).toContain(anime.uri)
      expect([...new Set(answers.trackedAs)], 'asked as it always was').toEqual(['no medium'])
    })
  }
})

// A book's chapters are asked for apart from its details, with `units`, so the details an anime's preview shares with the
// banner over it are asked as before
describe('a book\'s chapter list', () => {
  const book = { ...work(105778, 'Chainsaw Man'), categories: ['MANGA'], type: 'MANGA', episodes: [], episodeCount: null, streamingLinks: [], settled: true }
  const chapter = (unitNumber: number) => ({
    _id: `ch${unitNumber}`, uri: `ag:(jumpplus:ja.e1-${unitNumber})`, unit: 'CHAPTER', unitNumber,
    handles: [{ relation: 'SAME_AS', node: { _id: `j${unitNumber}`, uri: `jumpplus:ja.e1-${unitNumber}`, origin: 'jumpplus', url: `https://shonenjumpplus.com/episode/${unitNumber}`, language: 'ja', access: 'PAID', releaseDate: '2026-01-01T00:00:00Z', titles: [{ title: `第${unitNumber}話` }], thumbnails: [] } }],
  })
  const anime = work(1, 'Frieren')

  for (const [name, open, root] of [['the title page', titlePage, (host: HTMLElement) => host], ['the preview', preview, () => modal()]] as const) {
    test(`${name} asks a book's chapters with units and draws them newest first, and asks an anime's details as before and no chapters`, () => {
      const { host, answer } = open(book.uri)
      answer(book)
      expect(answers.units.length, 'asked').toBeGreaterThan(0)
      expect(answers.units.every(input => (input as { uri: string, units: boolean }).uri === book.uri && (input as { units: boolean }).units)).toBe(true)
      expect(answers.asked.every(input => !('units' in (input as object))), 'the details, as before').toBe(true)
      expect(root(host).querySelector('[data-chapters]'), 'no section while no platform has listed a chapter').toBeNull()
      answers.unitsByUri[book.uri] = { _id: book._id, uri: book.uri, episodes: [chapter(1), chapter(2)] }
      answer(book)
      expect([...root(host).querySelectorAll('[data-chapters] .chapter .label')].map(label => label.textContent)).toEqual(['Ch 2', 'Ch 1'])

      answers.units = []
      const shown = open(anime.uri)
      shown.answer(anime)
      expect(answers.units, 'an anime\'s').toEqual([])
    })
  }

  // anime.fkn.app answers a book's page beside the anime it relates to, and no site but stub.fkn.app asks the platforms
  test('a site that asks no reading platform mounts no chapter list, so asks no book\'s chapters', async () => {
    const { setSite } = await import('../../../src/site')
    answers.unitsByUri[book.uri] = { _id: book._id, uri: book.uri, episodes: [chapter(1), chapter(2)] }
    try {
      for (const site of ['anime', 'movie', 'series', 'stub'] as const) {
        setSite(site)
        for (const [name, open, root] of [['the title page', titlePage, (host: HTMLElement) => host], ['the preview', preview, () => modal()]] as const) {
          answers.units = []
          const { host, answer } = open(book.uri)
          answer(book)
          const drawn = root(host).querySelectorAll('[data-chapters] .chapter').length
          expect([answers.units.length > 0, drawn], `${site}, ${name}`).toEqual(site === 'stub' ? [true, 2] : [false, 0])
          unmount(hosts.pop()!)
        }
      }
    } finally {
      setSite('stub')
    }
  })

  // hand-made: chapter 4 on three of the shared reader's sites in Japanese, each needing something else to read it
  const locked = {
    _id: 'ch4', uri: 'ag:(jumpplus:ja.e1-4)', unit: 'CHAPTER', unitNumber: 4,
    handles: ([['jumpplus', 'PAID'], ['comicdays', 'ACCOUNT'], ['sundaywebry', null]] as const).map(([origin, access]) => ({ relation: 'SAME_AS', node: {
      _id: `${origin}4`, uri: `${origin}:ja.e1-4`, origin, url: `https://${origin}.example/episode/4`, language: 'ja', access, releaseDate: '2026-01-01T00:00:00Z', titles: [{ title: '第4話' }], thumbnails: [],
    } })),
  }
  /** Each icon of the list's first row: its words, whether it carries the lock, and whether a screen reader skips it. */
  const icons = (host: HTMLElement) => [...host.querySelectorAll('[data-chapters] .chapter')][0]!.querySelectorAll('a.platform').values().map(icon => ({
    title: icon.getAttribute('title'),
    named: icon.getAttribute('aria-label') === icon.getAttribute('title'),
    lock: icon.querySelector('.lock')?.getAttribute('aria-hidden') ?? null,
  })).toArray()

  test('an icon whose platform needs an account or a payment for its chapter carries a lock its words name, and the row opens the one anyone reads', () => {
    const { host, answer } = titlePage(book.uri)
    answers.unitsByUri[book.uri] = { _id: book._id, uri: book.uri, episodes: [chapter(3), locked] }
    answer(book)
    expect(icons(host), 'its platforms, the one anyone reads first').toEqual([
      { title: 'Read on Sunday Webry in Japanese', named: true, lock: null },
      { title: 'Read on Comic Days in Japanese, Account', named: true, lock: 'true' },
      { title: 'Read on Shonen Jump+ in Japanese, Premium', named: true, lock: 'true' },
    ])
    expect(host.querySelector('[data-chapters] .chapter a.open')!.getAttribute('href')).toBe('/read/ag:(anilist:105778)/sundaywebry:ja.e1-4')
    const paid = [...host.querySelectorAll('[data-chapters] .chapter')][1]!.querySelector('a.platform')!
    expect([paid.getAttribute('title'), Boolean(paid.querySelector('.lock'))], 'the control: chapter 3, PAID on Shonen Jump+ alone').toEqual(['Read on Shonen Jump+ in Japanese, Premium', true])
    expect(host.querySelectorAll('[data-chapters] .chapter .label .lock, [data-chapters] .chapter > .lock'), 'the row carries it nowhere else').toHaveLength(0)
  })

  describe('in Japanese', () => {
    beforeAll(() => startLanguage({ language: 'ja', languages: ['ja-JP'] }))
    afterAll(() => startLanguage({ language: 'en', languages: ['en-US'] }))

    test('an icon\'s words read what it needs in the page\'s language, after where it opens, as the row\'s name is joined', () => {
      const { host, answer } = titlePage(book.uri)
      answers.unitsByUri[book.uri] = { _id: book._id, uri: book.uri, episodes: [locked] }
      answer(book)
      expect(icons(host).map(icon => icon.title)).toEqual(['Sunday Webry で読む', 'Comic Days で読む, アカウント', 'Shonen Jump+ で読む, プレミアム'])
    })
  })

  test('past seven pages a box takes a chapter\'s number and shows its page, its row focused', async () => {
    const { host, answer } = titlePage(book.uri)
    answers.unitsByUri[book.uri] = { _id: book._id, uri: book.uri, episodes: Array.from({ length: 85 }, (_, index) => chapter(index + 1)) }
    answer(book)
    const box = host.querySelector<HTMLInputElement>('[data-chapters] form input[type="number"]')
    expect(box, '85 chapters, past seven pages of 12').not.toBeNull()
    expect(box!.closest('label')?.textContent).toBe('Chapter')
    // a number box with no step refuses a decimal as out of step, and never submits it
    expect(box!.getAttribute('step'), 'a decimal chapter, 115.5, is a number it takes').toBe('any')
    // the page's DOM moves no focus, so the row is read off the element `focus` was called on
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    box!.value = '10'
    await act(() => { box!.closest('form')!.dispatchEvent(new Event('submit', { cancelable: true })) })
    expect([...host.querySelectorAll('[data-chapters] .chapter .label')].map(label => label.textContent)).toEqual(['Ch 13', 'Ch 12', 'Ch 11', 'Ch 10', 'Ch 9', 'Ch 8', 'Ch 7', 'Ch 6', 'Ch 5', 'Ch 4', 'Ch 3', 'Ch 2'])
    expect((focus.mock.contexts.at(-1) as HTMLElement | undefined)?.closest('.chapter')?.querySelector('.label')?.textContent).toBe('Ch 10')
    focus.mockRestore()
    answers.unitsByUri[book.uri] = { _id: book._id, uri: book.uri, episodes: Array.from({ length: 84 }, (_, index) => chapter(index + 1)) }
    answer(book)
    expect(host.querySelector('[data-chapters] form'), 'the control: seven pages, no box').toBeNull()
  })
})

// A book's big button reads Continue from the viewer's tracking where it is handed the book's chapters, and a light
// novel's, whose tracking counts its volumes, is handed none
describe('a book\'s big button', () => {
  const reader = [{ site: 'Seven Seas', url: 'https://reader.example/book', icon: null, country: null, language: 'en', reads: true }]
  const book = (id: number, title: string, type: string) => ({ ...work(id, title), categories: [type], type, episodes: [], episodeCount: null, streamingLinks: reader, settled: true })

  for (const [name, open, root] of [['the title page', titlePage, (host: HTMLElement) => host], ['the preview', preview, () => modal()]] as const) {
    test(`${name}: a tracked manga continues in Stub and the deferred novel has no reader`, () => {
      for (const [media, label] of [[book(105778, 'Chainsaw Man', 'MANGA'), 'Continue'], [book(85470, 'Mushoku Tensei', 'NOVEL'), undefined]] as const) {
        answers.bookSummaryByUri[media.uri] = { _id: `summary:book:${media.uri}`, status: 'WATCHING', progress: 5, score: null, episodeCount: null, progressVolumes: 2 }
        const { host, answer } = open(media.uri)
        answer(media)
        const read = root(host).querySelector('.actions a.play.read')
        expect(read?.getAttribute('href'), `${media.type}: its reader`).toBe(label ? `/read/${media.uri}` : undefined)
        expect(read?.textContent, media.type).toBe(label)
        unmount(hosts.pop()!)
      }
    })
  }

  // hand-made: Chainsaw Man's first four chapters on Shonen Jump+, which lets anyone read the first three and rents the
  // fourth, and a reader in Japanese
  const chainsawMan = { ...book(105778, 'Chainsaw Man', 'MANGA'), streamingLinks: [{ ...reader[0]!, site: '少年ジャンプ+', language: 'ja' }] }
  const units = {
    _id: chainsawMan._id, uri: chainsawMan.uri, episodes: [1, 2, 3, 4].map(unitNumber => ({
      _id: `ch${unitNumber}`, uri: `ag:(jumpplus:ja.e1-${unitNumber})`, unit: 'CHAPTER', unitNumber,
      handles: [{ relation: 'SAME_AS', node: {
        _id: `j${unitNumber}`, uri: `jumpplus:ja.e1-${unitNumber}`, origin: 'jumpplus', url: `https://shonenjumpplus.com/episode/${unitNumber}`, language: 'ja',
        access: unitNumber < 4 ? 'NONE' : 'PAID', releaseDate: '2026-01-01T00:00:00Z', titles: [{ title: `第${unitNumber}話` }], thumbnails: [],
      } }],
    })),
  }

  describe('in Japanese', () => {
    beforeAll(() => startLanguage({ language: 'ja', languages: ['ja-JP'] }))
    afterAll(() => startLanguage({ language: 'en', languages: ['en-US'] }))

    for (const [name, open, root] of [['the title page', titlePage, (host: HTMLElement) => host], ['the preview', preview, () => modal()]] as const) {
      test(`${name}: Continue at chapter 3 opens the rented 4th, its tooltip saying so as the row's icon does, and Read with no tracking and Continue past the list read as before`, () => {
        answers.unitsByUri[chainsawMan.uri] = { ...units, settled: true }
        answers.bookSummaryByUri[chainsawMan.uri] = null
        /** The big button's label, address and tooltip, and the tooltip of the list's icon that opens the same page. */
        const drawn = () => {
          const { host, answer } = open(chainsawMan.uri)
          answer(chainsawMan)
          const read = root(host).querySelector('.actions a.play.read')!
          const icon = [...root(host).querySelectorAll('[data-chapters] .chapter a.platform')].find(link => link.getAttribute('href') === read.getAttribute('href'))
          const seen = [read.textContent, read.getAttribute('href'), read.getAttribute('title'), icon?.getAttribute('title')]
          unmount(hosts.pop()!)
          return seen
        }
        const tracked = (progress: number) => {
          answers.bookSummaryByUri[chainsawMan.uri] = { _id: `summary:book:${chainsawMan.uri}`, status: 'WATCHING', progress, score: null, episodeCount: null, progressVolumes: null }
        }
        expect(drawn(), 'no tracking: the first chapter, which anyone reads').toEqual(['読む', '/read/ag:(anilist:105778)/jumpplus:ja.e1-1', 'Shonen Jump+ で読む', 'Shonen Jump+ で読む'])
        tracked(3)
        expect(drawn(), 'at chapter 3: the 4th, rented').toEqual(['続きから読む', '/read/ag:(anilist:105778)/jumpplus:ja.e1-4', 'Shonen Jump+ で読む, プレミアム', 'Shonen Jump+ で読む, プレミアム'])
        tracked(4)
        expect(drawn(), 'the control, at chapter 4: no 5th listed, so the reader, named alone').toEqual(['続きから読む', '/read/ag:(anilist:105778)', '少年ジャンプ+ で読む', undefined])
      })
    }
  })
})

// A chapter of a platform stub's reader reads opens there, from its row, its icon and the big button alike, in this tab
// or with "episodes open in a new tab" on in a new one; another platform's opens its page in a new tab, as ever. The
// big button names the chapter the book's own reader address would open (src/router/read/resolve.ts) once the page has
// the rows and the count, and opens that address, which names the chapter itself, before.
// Hand-made: chapter 1 on WEBTOON in English and on Shonen Jump+ in Japanese
describe('a chapter stub\'s reader opens', () => {
  const reader = [{ site: 'WEBTOON', url: 'https://www.webtoons.com/en/action/omniscient-reader/list?title_no=2154', icon: null, country: null, language: 'en', reads: true }]
  const book = { ...work(119257, 'Omniscient Reader'), categories: ['MANGA'], type: 'MANGA', episodes: [], episodeCount: null, streamingLinks: reader, settled: true }
  const node = (origin: string, uri: string, url: string, language: string) =>
    ({ _id: uri, uri, origin, url, language, access: 'NONE', releaseDate: '2026-01-01T00:00:00Z', titles: [{ title: 'Episode 1' }], thumbnails: [] })
  const units = { _id: book._id, uri: book.uri, episodes: [{ _id: 'ch1', uri: 'ag:(webtoon:en.2154-2)', unit: 'CHAPTER', unitNumber: 1, handles: [
    { relation: 'SAME_AS', node: node('webtoon', 'webtoon:en.2154-2', 'https://www.webtoons.com/en/action/omniscient-reader/episode-1/viewer?title_no=2154&episode_no=2', 'en') },
    { relation: 'SAME_AS', node: node('jumpplus', 'jumpplus:ja.e1-1', 'https://shonenjumpplus.com/episode/1', 'ja') },
  ] }] }
  const READER = '/read/ag:(anilist:119257)/webtoon:en.2154-2'
  const BOOK_READER = '/read/ag:(anilist:119257)'
  /** Where the list's row, each of its icons and the big button lead, and whether each opens a new tab. */
  const links = (root: Element) => [
    root.querySelector('[data-chapters] .chapter a.open')!, ...root.querySelectorAll('[data-chapters] .chapter a.platform'), root.querySelector('.actions a.play.read')!,
  ].map(link => [link.getAttribute('href'), link.getAttribute('target')])

  for (const [name, open, root] of [['the title page', titlePage, (host: HTMLElement) => host], ['the preview', preview, () => modal()]] as const) {
    test(`${name}: the row, its WEBTOON icon and the big button open the reader in this tab, including the Japanese edition, and all respect the new-tab setting`, () => {
      answers.unitsByUri[book.uri] = units
      // nothing tracks the book, so the count is known: the button names the chapter as the row does
      answers.bookSummaryByUri[book.uri] = null
      const { host, answer } = open(book.uri)
      answer(book)
      expect(links(root(host))).toEqual([[READER, null], [READER, null], [BOOK_READER + '/jumpplus:ja.e1-1', null], [READER, null]])
      expect(root(host).querySelector('.actions a.play.read')?.getAttribute('title'), 'where it reads, in its tooltip as before').toBe('Read on WEBTOON')
      unmount(hosts.pop()!)

      const stored = new Map([[OPEN_IN_NEW_TAB_KEY, 'on']])
      vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: () => {}, removeItem: () => {} })
      const shown = open(book.uri)
      shown.answer(book)
      expect(links(root(shown.host)), 'episodes open in a new tab').toEqual([[READER, '_blank'], [READER, '_blank'], [BOOK_READER + '/jumpplus:ja.e1-1', '_blank'], [READER, '_blank']])
    })

    test(`${name}: Read opens a Korean Naver Webtoon book in stub before its chapters arrive`, async () => {
      const naver = { ...book, streamingLinks: [{ ...reader[0]!, site: 'Naver Webtoon', language: 'ko', url: 'https://comic.naver.com/webtoon/list?titleId=747269' }] }
      try {
        await startLanguage({ language: 'ko', languages: ['ko-KR'] })
        const { host, answer } = open(naver.uri)
        answer(naver)
        const link = root(host).querySelector('.actions a.play.read')!
        expect([link.getAttribute('href'), link.getAttribute('target')]).toEqual([BOOK_READER, null])
      } finally {
        await startLanguage({ language: 'en', languages: ['en-US'] })
      }
    })

    // Mutations: wait for the chapters before pointing inside; read only the link, or only the chapter's row; name the
    // chapter before the count is known, or one the address opens at its end.
    test(`${name}: Read opens the book in stub before WEBTOON lists chapters, and for a WEBTOON chapter even when the book links elsewhere`, () => {
      const read = (media: typeof book) => {
        const { host, answer } = open(media.uri)
        answer(media)
        const link = root(host).querySelector('.actions a.play.read')!
        const seen = [link.getAttribute('href'), link.getAttribute('target'), link.textContent]
        unmount(hosts.pop()!)
        return seen
      }
      expect(read(book), 'no chapter listed yet').toEqual([BOOK_READER, null, 'Read'])
      const external = { ...book, streamingLinks: [{ ...reader[0]!, site: 'Seven Seas', url: 'https://reader.example/book' }] }
      expect(read(external), 'the external reader before any chapter is listed').toEqual([BOOK_READER, null, 'Read'])
      answers.unitsByUri[book.uri] = units
      expect(read(external), 'its first chapter on WEBTOON in English').toEqual([BOOK_READER, null, 'Read'])
      expect(read(book), 'the chapter listed, the count not known yet').toEqual([BOOK_READER, null, 'Read'])
      answers.bookSummaryByUri[book.uri] = null
      expect(read(book), 'listed and counted').toEqual([READER, null, 'Read'])
      answers.bookSummaryByUri[book.uri] = { _id: `summary:book:${book.uri}`, status: 'WATCHING', progress: 1, score: null, episodeCount: null, progressVolumes: null }
      expect(read(book), 'caught up: the address, which opens the chapter read at its end').toEqual([BOOK_READER, null, 'Continue'])
    })

    // Mutation: hand the button's rule the chapters as settled whatever their list says.
    test(`${name}: where an edition the book links lists no chapter, the big button opens the book's own reader address until the chapters settle`, () => {
      const german = { ...book, streamingLinks: [...reader, { ...reader[0]!, url: 'https://www.webtoons.com/de/action/omniscient-reader/list?title_no=2582', language: 'de' }] }
      const read = (settled: boolean) => {
        answers.unitsByUri[book.uri] = { ...units, settled }
        const { host, answer } = open(book.uri)
        answer(german)
        const link = root(host).querySelector('.actions a.play.read')!
        const seen = [link.getAttribute('href'), link.getAttribute('target')]
        unmount(hosts.pop()!)
        return seen
      }
      answers.bookSummaryByUri[book.uri] = null
      expect(read(false), 'English listed and counted, German still to come').toEqual([BOOK_READER, null])
      expect(read(true), 'settled with no German chapter').toEqual([READER, null])
    })

    // Mutation: hand the button the book of a novel.
    test(`${name}: a light novel has no external reading action`, () => {
      const novel = { ...book, categories: ['NOVEL'], type: 'NOVEL' }
      const { host, answer } = open(novel.uri)
      answer(novel)
      expect(root(host).querySelector('.actions a.play.read')).toBeNull()
    })
  }
})

// Post to Social keeps a title out by its genres, tags and adult mark, read off the details these pages already ask
describe("the tracking row's labels", () => {
  const anime = { ...work(1, 'Frieren'), genres: ['Fantasy'], tags: ['Nudity'], spoilerTags: ['Twist Villain'], isAdult: true }

  for (const [name, open, root] of [['the title page', titlePage, (host: HTMLElement) => host], ['the preview', preview, modal]] as const) {
    test(`${name} hands the row a title's genres, tags and adult mark once every source answered, and none before`, () => {
      const { host, answer } = open(anime.uri)
      answer(anime)
      expect(rows.labels.at(-1), 'a source still out').toBeUndefined()
      answer({ ...anime, settled: true })
      expect(rows.labels.at(-1)).toEqual({ genres: ['Fantasy'], tags: ['Nudity', 'Twist Villain'], adult: true })
      expect(root(host).textContent, 'a tag AniList marks as a spoiler is never drawn').not.toContain('Twist Villain')
      expect(root(host).textContent, 'the control: its other tag is').toContain('Nudity')
    })
  }

  test('the details both pages ask carry the spoiler tags and the adult mark', () => {
    expect(print(GET_MEDIA_DETAILS)).toMatch(/\n\s*genres\n\s*tags\n\s*spoilerTags\n\s*isAdult\n/)
  })
})

describe('after a navigation, before the next work has answered', () => {
  const empty = { ...work(1, 'Inferno Cop 2'), episodes: [], settled: true }
  const next = work(2, 'Frieren')

  test('the preview never says the work just left has no episodes', () => {
    const { answer, navigate } = preview(empty.uri)
    answer(empty)
    expect(modal().textContent, 'the control: said for the work it answered').toContain('No episodes found')

    navigate(`/media/${next.uri}`)
    expect(modal().textContent).not.toContain('No episodes found')
    expect(pending(modal()), 'its rows held').toContain('episode.placeholder')
  })

  test('nor does the title page', () => {
    const { host, answer, navigate } = titlePage(empty.uri)
    answer(empty)
    expect(host.textContent, 'the control: said for the work it answered').toContain('No episodes found')

    navigate(`/title/${next.uri}`)
    expect(host.textContent).not.toContain('No episodes found')
    expect(pending(host), 'its rows held').toContain('episode.placeholder')
  })
})

// Steel Ball Run's second stage, welded to the first stage's rows for a pass and split apart by the next
describe('the url after a split', () => {
  const opened = 'ag:(anilist:210482)'
  const welded = 'ag:(anilist:210482,mal:61469,offline:mal-61469)'
  const split = 'ag:(anilist:210482,offline:mal-63825)'
  const stage = (uri: string) => ({ ...work(210482, 'Steel Ball Run'), uri })

  for (const [page, route] of [[preview, 'media'], [titlePage, 'title']] as const) {
    test(`/${route}: an address the page grew follows its card back down, so a reload opens that card`, () => {
      const { answer, history } = page(opened)
      answer(stage(welded), opened)
      expect(history, 'the control: grown to the welded card').toEqual([`/${route}/${welded}/steel-ball-run`])

      answer(stage(split), opened)
      expect(history).toEqual([`/${route}/${split}/steel-ball-run`])
    })

    test(`/${route}: a link the reader opened is left as it is`, () => {
      const { answer, history } = page(welded)
      answer(stage(split), welded)
      expect(history, 'named, its uri as it was').toEqual([`/${route}/${welded}/steel-ball-run`])
    })
  }
})

// STUB-360 (preview, title page and share addresses carry the work's name)
describe('the address names the work', () => {
  const frieren = work(1, 'Frieren')
  const NAMED = '%E8%91%AC%E9%80%81%E3%81%AE%E3%83%95%E3%83%AA%E3%83%BC%E3%83%AC%E3%83%B3'

  test('More details follows new catalogue IDs while the preferred spelling stays out of both URLs', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    setTitlePreference('jp')
    const { answer, history } = open('/media/' + frieren.uri, () =>
      <TitlePreferenceProvider><MediaModal mediaNodes={[]}/></TitlePreferenceProvider>)
    const titles = [frieren.titles[0]!, { language: 'jp', title: '葬送のフリーレン', score: 1 }]
    for (const uri of [frieren.uri, 'ag:(anilist:1,mal:2)']) {
      const current = { ...frieren, titles, uri }
      answer(current, frieren.uri)
      expect(modal().querySelector('.hero .stack > .title')?.textContent).toBe('葬送のフリーレン')
      expect(history).toEqual([`/media/${uri}/frieren`])
      const details = modal().querySelector('a.more')
      expect(details?.textContent).toBe('More details')
      expect(details?.getAttribute('href')).toBe(`/title/${uri}/frieren`)
    }
  })

  for (const [route, page] of [['media', (path: string) => open(`/media/${path}`, () => <MediaModal mediaNodes={[]}/>)], ['title', (path: string) => open(`/title/${path}`, TitlePage)]] as const) {
    const drawn = (host: HTMLElement) => (route === 'media' ? modal() : host).textContent

    // Mutation: leave the name out of `movedAddress`, or compare the address's own name with nothing.
    test.each([
      ['with no name', frieren.uri],
      ['with an old one', `${frieren.uri}/sousou-no-frieren`],
    ])(`/${route}: an address %s opens the work and ends on its name`, (_, path) => {
      const { host, answer, history } = page(path)
      answer(frieren, frieren.uri)
      expect(history).toEqual([`/${route}/${frieren.uri}/frieren`])
      expect(drawn(host)).toContain('Frieren')
    })

    // Mutation: name the address from a work with no title yet.
    test(`/${route}: keeps the address's name until the work's is known`, () => {
      const { answer, history } = page(`${frieren.uri}/frieren`)
      answer(partial(1), frieren.uri)
      expect(history).toEqual([`/${route}/${frieren.uri}/frieren`])
    })

    // Mutation: drop the title from the rewrite's dependencies.
    test(`/${route}: takes the work's name when it comes after the work`, () => {
      const { answer, history } = page(frieren.uri)
      answer(partial(1), frieren.uri)
      expect(history, 'the control: no name yet').toEqual([`/${route}/${frieren.uri}`])
      answer(frieren, frieren.uri)
      expect(history).toEqual([`/${route}/${frieren.uri}/frieren`])
    })

    // Mutation: drop the address's name from the rewrite's dependencies.
    test(`/${route}: a link to the same work under another name ends on its name`, () => {
      const { answer, history, navigate } = page(frieren.uri)
      answer(frieren, frieren.uri)
      navigate(`/${route}/${frieren.uri}/sousou-no-frieren`)
      expect(history.at(-1)).toBe(`/${route}/${frieren.uri}/frieren`)
    })

    // Mutation: drop `useCanonical`, or always add a link of its own.
    test(`/${route}: names the work's title page as its one address once the name is known, and no more once it is gone`, () => {
      const canonicals = () => [...document.head.querySelectorAll('link[rel="canonical"]')].map(link => link.getAttribute('href'))
      const { answer, navigate } = page(frieren.uri)
      answer(partial(1), frieren.uri)
      expect(canonicals(), 'none before the name').toEqual([])
      answer(frieren, frieren.uri)
      expect(canonicals()).toEqual(['https://anime.fkn.app/title/ag:(anilist:1)/frieren'])
      navigate('/elsewhere')
      expect(canonicals()).toEqual([])

      const written = document.createElement('link')
      written.setAttribute('rel', 'canonical')
      written.setAttribute('href', 'https://anime.fkn.app/title/ag:(anilist:1)/frieren')
      document.head.append(written)
      page(frieren.uri).answer(frieren, frieren.uri)
      expect(canonicals(), 'the link preview Function\'s link is taken over').toEqual(['https://anime.fkn.app/title/ag:(anilist:1)/frieren'])
    })

    test(`/${route}: a work titled in no Latin letters ends on its own letters, and stays there`, () => {
      const { answer, history } = page(frieren.uri)
      answer(work(1, '葬送のフリーレン'), frieren.uri)
      answer(work(1, '葬送のフリーレン'), frieren.uri)
      expect(history).toEqual([`/${route}/${frieren.uri}/${NAMED}`])
      expect(new URL(history[0]!, 'https://stub.fkn.app').pathname).toBe(history[0])
    })

    // Mutation: drop the check that the work in hand is the one the address names.
    test(`/${route}: after a navigation, the work just left never names the next address`, () => {
      const { answer, history, navigate } = page(frieren.uri)
      answer(frieren, frieren.uri)
      navigate(`/${route}/ag:(anilist:2)`)
      expect(history.at(-1)).toBe(`/${route}/ag:(anilist:2)`)
    })
  }
})

// The name a page's address spells, as wouter hands it over decoded, is what JustWatch tells a show from a film of one
// number by when the store holds neither (tests/unit/sources/justwatch/bare-address.test.ts).
describe('the name the details are asked by', () => {
  const TED_LASSO = 'ag:(jw:224087)'
  const card = { ...work(224087, 'Ted Lasso'), uri: TED_LASSO }
  // each input asked, once: urql tells two apart by their JSON, where a key left undefined is no key
  const asked = () => [...new Map(answers.asked.map(input => [JSON.stringify(input), input])).values()]

  test('the title page asks by its uri and its name, with the details, the name decoded', () => {
    titlePage(`${TED_LASSO}/ted-lasso`)
    titlePage('ag:(anilist:1)/%E8%91%AC%E9%80%81%E3%81%AE%E3%83%95%E3%83%AA%E3%83%BC%E3%83%AC%E3%83%B3')
    expect(asked()).toEqual([{ uri: TED_LASSO, slug: 'ted-lasso', details: true, episodeGuide: true }, { uri: 'ag:(anilist:1)', slug: '葬送のフリーレン', details: true, episodeGuide: true }])
  })

  // Mutation: ask by the uri alone once the listing comes.
  test('a preview opened cold asks by its name, and keeps asking so once the page lists its card', () => {
    let listing: unknown[] = []
    const { answer } = open(`/media/${TED_LASSO}/ted-lasso`, () => <MediaModal mediaNodes={listing as never}/>)
    expect(asked()).toEqual([{ uri: TED_LASSO, slug: 'ted-lasso', episodeGuide: true }])
    listing = [card]
    answer(card)
    expect(asked()).toEqual([{ uri: TED_LASSO, slug: 'ted-lasso', episodeGuide: true }])
  })

  // Mutation: send the name whatever the listing holds.
  test('a preview of a card the page lists requests an episode guide by its uri alone', () => {
    open(`/media/${TED_LASSO}/ted-lasso`, () => <MediaModal mediaNodes={[card] as never}/>)
    expect(asked()).toEqual([{ uri: TED_LASSO, episodeGuide: true }])
  })
})

// HOR-1003 (a series opened by a bare TVmaze id drew nothing). The show's answer carries its IMDb id, so its address grew in
// the very commit MediaSeasons sends a show to its first season, and the page and the modal both replaced that redirect
// with the show's grown address
describe('a show\'s own address', () => {
  const show = (id: number, seasons?: number[]) => ({
    ...work(id, 'Spec Maze'),
    uri: `ag:(imdb:tt${id},tvmaze:${id})`,
    handles: [`tvmaze:${id}`, `imdb:tt${id}`].map(uri => ({ relation: 'SAME_AS', node: { uri, origin: uri.split(':')[0] } })),
    seasons: seasons?.map(number => ({ number, uri: `tvmaze:${id}-s${number}` })),
  })

  for (const [page, route] of [[preview, 'media'], [titlePage, 'title']] as const) {
    test(`/${route}: goes to its first season though its address grows as it answers`, () => {
      const opened = page('ag:(tvmaze:900200)')
      opened.answer(show(900200, [1, 2]), 'ag:(tvmaze:900200)')
      expect(opened.history).toEqual([`/${route}/ag:(tvmaze:900200-s1)/spec-maze`])

      const control = page('ag:(tvmaze:900201)')
      control.answer(show(900201), 'ag:(tvmaze:900201)')
      expect(control.history, 'the control: with no seasons the address grows').toEqual([`/${route}/ag:(imdb:tt900201,tvmaze:900201)/spec-maze`])
    })

    // Mutation: link a season by its uri alone.
    test(`/${route}: links each season under the show's name`, () => {
      const season = { ...show(900202, [1, 2]), uri: 'ag:(tvmaze:900202-s1)', handles: [{ relation: 'SAME_AS', node: { uri: 'tvmaze:900202-s1', origin: 'tvmaze' } }] }
      const { host, answer } = page(season.uri)
      answer(season)
      const links = [...(route === 'media' ? modal() : host).querySelectorAll('[data-seasons] a')].map(link => link.getAttribute('href'))
      expect(links).toEqual([`/${route}/ag:(tvmaze:900202-s1)/spec-maze`, `/${route}/ag:(tvmaze:900202-s2)/spec-maze`])
    })
  }
})

describe('Relations', () => {
  const related = (relation: string, format: string, id: number, title: string) =>
    ({ relation, format, node: { _id: `anilist:${id}`, uri: `anilist:${id}`, titles: [{ title }], covers: [] } })
  // The Apothecary Diaries season 3's relations as AniList names them, 2026-10-17: a prequel, a sequel and three more
  // that play, and the novel and manga it adapts, each a card where the site keeps a book's page
  const apothecary = [
    related('ADAPTATION', 'NOVEL', 99026, 'The Apothecary Diaries'),
    related('PREQUEL', 'TV', 176301, 'The Apothecary Diaries Season 2'),
    related('SEQUEL', 'TV', 200927, 'Kusuriya no Hitorigoto 3rd Season Part 2'),
    related('SIDE_STORY', 'MOVIE', 200929, 'The Apothecary Diaries: The Late Lady’s Treasure'),
    related('ALTERNATIVE', 'MANGA', 99022, 'The Apothecary Diaries'),
    related('OTHER', 'MUSIC', 218387, 'AIYOU'),
    related('OTHER', 'MUSIC', 218390, 'Beyond the Clouds, Only Me Downwind'),
  ]
  // One Piece's 61 related works that play
  const onePiece = Array.from({ length: 61 }, (_, index) =>
    related(index % 4 ? 'SIDE_STORY' : 'SUMMARY', 'SPECIAL', 1_000 + index, `One Piece Special ${index + 1}`))

  const titles = (root: Element) => [...root.querySelectorAll('[data-relations] .relation-card .title')].map(title => title.textContent)
  const pageButtons = (root: Element) =>
    [...root.querySelectorAll('[data-relations] nav[aria-label="Relations pages"] button[aria-label^="Page "]')].map(button => button.textContent)
  const current = (root: Element) => root.querySelector('[data-relations] nav button[aria-current="page"]')?.textContent

  for (const [name, relations, pages] of [['The Apothecary Diaries season 3', apothecary, ['1', '2', '3']], ['One Piece', onePiece, ['1', '2', '3', '4', '5', '…', '21']]] as const) {
    test(`the preview draws ${name}'s as the title page does: a page of three in its order, and page buttons`, () => {
      const media = { ...work(1, name), relations }
      const { host, answer } = titlePage(media.uri)
      answer(media)
      expect(titles(host), 'the control: the title page draws a page of three').toHaveLength(3)
      expect(pageButtons(host)).toEqual(pages)

      preview(media.uri).answer(media)
      expect(titles(modal())).toEqual(titles(host))
      expect(pageButtons(modal())).toEqual(pages)
    })
  }

  // out of rank order, under the novel linked as the source, which ranks first
  const ranked = [...apothecary.slice(1), related('SOURCE', 'NOVEL', 99026, 'The Apothecary Diaries')].reverse()

  test('ranked by what the relation is, the source novel first and a sequel beside the prequel', () => {
    const media = { ...work(1, 'The Apothecary Diaries Season 3'), relations: ranked }
    preview(media.uri).answer(media)
    expect(titles(modal())).toEqual(['The Apothecary Diaries', 'The Apothecary Diaries Season 2', 'Kusuriya no Hitorigoto 3rd Season Part 2'])
    expect([...modal().querySelectorAll('[data-relations] .relation-card .meta')].map(meta => meta.textContent).at(0)).toBe('Light Novel')
  })

  // the owner's answer of 2026-12-07: movies.fkn.app and series.fkn.app keep no book, so a card would open nothing
  test('on movies.fkn.app, only the works that play', async () => {
    const { setSite } = await import('../../../src/site')
    setSite('movie')
    try {
      const media = { ...work(1, 'The Apothecary Diaries Season 3'), relations: ranked }
      preview(media.uri).answer(media)
      expect(titles(modal())).toEqual(['The Apothecary Diaries Season 2', 'Kusuriya no Hitorigoto 3rd Season Part 2', 'The Apothecary Diaries: The Late Lady’s Treasure'])
    } finally {
      setSite('stub')
    }
  })

  test('another work opened in the preview starts its relations on their first page', () => {
    const first = { ...work(1, 'One Piece'), relations: onePiece }
    const next = { ...work(2, 'One Piece Film'), relations: onePiece }
    const { answer, navigate } = preview(first.uri)
    answer(first)
    act(() => { modal().querySelector<HTMLButtonElement>('[data-relations] button[aria-label="Next page"]')!.click() })
    expect(current(modal()), 'the control: paged').toBe('2')

    navigate(`/media/${next.uri}`)
    answer(next)
    expect(current(modal())).toBe('1')
  })
})

describe('Recommendations', () => {
  const frieren = { ...work(1, 'Frieren'), recommendations: [violet] }

  test('the title page draws each as a card: its kind and year over its title, its status under it, opening its whole cluster', () => {
    const { host, answer } = titlePage(frieren.uri)
    answer(frieren)
    const card = host.querySelector('[data-recommendations] a.relation-card')!
    expect(card.getAttribute('href')).toBe('/title/ag:(anilist:21827,mal:33352)/violet-evergarden')
    expect([...card.querySelectorAll('.relation, .title, .meta')].map(line => line.textContent)).toEqual(['TV · 2018', 'Violet Evergarden', 'Finished'])
  })

  describe('in Japanese', () => {
    beforeAll(() => startLanguage({ language: 'ja', languages: ['ja-JP'] }))
    afterAll(() => startLanguage({ language: 'en', languages: ['en-US'] }))

    test('the year is written as the shown language writes a year alone', () => {
      const { host, answer } = titlePage(frieren.uri)
      answer(frieren)
      expect(host.querySelector('[data-recommendations] a.relation-card .relation')!.textContent).toBe('TV · 2018年')
    })
  })

  describe('in Arabic', () => {
    beforeAll(() => startLanguage({ language: 'ar', languages: ['ar'] }))
    afterAll(() => startLanguage({ language: 'en', languages: ['en-US'] }))

    test('a card\'s kind is isolated from its year and from its status, so a Latin kind keeps away from both', () => {
      const ended = { ...frieren, relations: [{ ...sequel, node: { ...sequel.node, status: 'FINISHED' } }] }
      const { host, answer } = titlePage(ended.uri)
      answer(ended)
      const recommended = host.querySelector('[data-recommendations] a.relation-card')!
      expect(recommended.querySelector('.relation')!.textContent).toBe('\u2068TV\u2069 · \u20682018\u2069')
      const finished = recommended.querySelector('.meta')!.textContent
      expect(host.querySelector('[data-relations] .relation-card .meta')!.textContent).toBe(`\u2068TV\u2069 · \u2068${finished}\u2069`)
    })
  })

  // the owner's answer of 2026-12-09: no list draws a novel, and AniList recommends within the MANGA type, novels included
  test('a manga\'s page draws no recommended novel, where a novel\'s own page keeps them', () => {
    const pick = (id: number, title: string, type: string) => ({ rating: 100, node: { ...violet.node, _id: `ag:(anilist:${id})`, uri: `ag:(anilist:${id})`, id: `(anilist:${id})`, type, titles: [{ title }] } })
    const picks = [pick(96877, 'Fire Punch', 'MANGA'), pick(85470, 'Mushoku Tensei', 'NOVEL')]
    const book = (id: number, title: string, type: string) => ({ ...work(id, title), categories: [type], type, episodes: [], episodeCount: null, streamingLinks: [], recommendations: picks })
    const recommended = (host: HTMLElement) => [...host.querySelectorAll('[data-recommendations] .relation-card .title')].map(title => title.textContent)
    for (const [media, drawn] of [[book(105778, 'Chainsaw Man', 'MANGA'), ['Fire Punch']], [book(86406, 'So I\'m a Spider, So What?', 'NOVEL'), ['Fire Punch', 'Mushoku Tensei']]] as const) {
      const { host, answer } = titlePage(media.uri)
      answer(media)
      expect(recommended(host), media.type).toEqual(drawn)
    }
  })

  test('none is no section, on the title page and in the preview, which draws them nowhere', () => {
    const none = { ...frieren, recommendations: null }
    const { host, answer } = titlePage(none.uri)
    answer(none)
    expect(host.querySelector('h1')!.textContent, 'the control: answered').toBe('Frieren')
    expect(host.querySelector('[data-recommendations], .recommendations')).toBeNull()

    preview(frieren.uri).answer(frieren)
    expect(modal().textContent, 'the control: the preview drew').toContain('Frieren')
    expect(modal().querySelector('[data-recommendations]')).toBeNull()
  })
})

// the title page's facts once wrote the shown language's dates while its episodes kept the browser's
describe('every date, in the shown language as the browser writes it: British English here', () => {
  beforeAll(() => startLanguage({ language: 'en', languages: ['en-GB'] }))
  afterAll(() => startLanguage({ language: 'en', languages: ['en-US'] }))
  const dated = () => {
    const frieren = work(1, 'Frieren')
    return { ...frieren, settled: true, episodes: frieren.episodes.map(episode => ({ ...episode, releaseDate: '2023-10-06' })) }
  }
  const british = (day: string) => releaseDateLabel(day, { locale: 'en-GB' })
  const episodeDays = (root: Element) => [...root.querySelectorAll('.episode time')].map(time => time.textContent)

  test('the control: British English writes a day otherwise than the runner\'s US English', () => {
    expect(british('2023-10-06')).not.toBe(releaseDateLabel('2023-10-06'))
  })

  test('on the title page, its facts and its episodes', () => {
    const { host, answer } = titlePage(dated().uri)
    answer(dated())
    expect(facts(host)).toContain(`Aired: ${british('2023-09-29')}`)
    expect(episodeDays(host)).toEqual([british('2023-10-06'), british('2023-10-06')])
  })

  test('on the preview, its release date and its episodes', () => {
    const { answer } = preview(dated().uri)
    answer(dated())
    expect(modal().querySelector('.hero .line')?.textContent).toBe(`TV Show · ${british('2023-09-29')} · 2 Episodes`)
    expect(facts(modal())).toContain(`Aired: ${british('2023-09-29')}`)
    expect(episodeDays(modal())).toEqual([british('2023-10-06'), british('2023-10-06')])
  })
})

// HOR-1065: the title page and the preview share the title page's own address, with the sources the address names
describe('Share', () => {
  const PLUGINS = '?plugins=https:source.test'

  // an address naming more than the work is never narrowed (shouldRewriteAddress), and Share names the work
  test('on the title page, a short link to the work it shows, with the sources the address names', async () => {
    const { host, answer } = titlePage('ag:(anilist:1,kitsu:1,mal:1)')
    answer({ ...work(1, 'Frieren'), uri: 'ag:(anilist:1,mal:1)' }, 'ag:(anilist:1,kitsu:1,mal:1)')
    const { link, opens } = await share(host.querySelector('.actions button[aria-label="Share"]'), `https://anime.fkn.app/title/ag:(anilist:1,kitsu:1,mal:1)${PLUGINS}&trace=1`)
    expect(link).toMatch(/^https:\/\/anime\.fkn\.app\/s\/[\w-]+\/frieren$/)
    expect(opens).toBe(`https://anime.fkn.app/title/ag:(anilist:1,mal:1)/frieren${PLUGINS}`)
  })

  test('on the preview, just before More details, a short link to the work\'s title page', async () => {
    const { answer } = preview(work(1, 'Frieren').uri)
    answer(work(1, 'Frieren'))
    expect(modal().querySelectorAll('.links > button[aria-label="Share"] + .more')).toHaveLength(1)
    const { link, opens } = await share(modal().querySelector('.links > button[aria-label="Share"]'), `https://anime.fkn.app/media/ag:(anilist:1)${PLUGINS}`)
    expect(link).toMatch(/^https:\/\/anime\.fkn\.app\/s\/[\w-]+\/frieren$/)
    expect(opens).toBe(`https://anime.fkn.app/title/ag:(anilist:1)/frieren${PLUGINS}`)
  })
})

test('episode row links carry accessible names for titled and untitled episodes', () => {
  const base = work(1, 'Steel Ball Run')
  const { answer } = preview(base.uri)
  const sbr = {
    ...base,
    episodes: base.episodes.map((episode, index) => ({
      ...episode,
      titles: index === 0 ? [{ title: 'Steel Ball Run' }] : [],
    })),
  }
  answer(sbr)
  const labels = [...modal().querySelectorAll('.episode-link')].map(link => link.getAttribute('aria-label'))
  expect(labels).toEqual(['1 Steel Ball Run', 'Episode 2'])
})
