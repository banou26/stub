// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from '../components/dom'

import type { FragmentDefinitionNode } from 'graphql'

import { afterAll, afterEach, beforeEach, describe, expect, test, vi, type Mock } from 'vite-plus/test'
import { act } from 'preact/test-utils'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { memoryStorage } from '../party/fake-room'
import { showAdultTitles } from '../../../src/utils/adult-titles'
import { startLanguage } from '../../../src/i18n'
import { clearPictures, rememberPicture } from '../../../src/scene/picture-store'
import { setSite, site } from '../../../src/site'

// urql is faked as one stream: `publish` answers whatever subscription is running, and `started`
// records each one the page starts, by its input, in order.
const stream = vi.hoisted(() => ({
  data: undefined as unknown,
  started: [] as Record<string, unknown>[],
  running: undefined as string | undefined,
  listeners: new Set<() => void>(),
  pickers: {} as Record<string, { options: { value: string }[], onChange: (labels: string[]) => void, searchable?: string }>,
}))
vi.mock('urql', async () => {
  const { useEffect, useState } = await import('preact/hooks')
  return {
    useSubscription: ({ variables, pause }: { variables: { input: Record<string, unknown> }, pause?: boolean }) => {
      const [, setRenders] = useState(0)
      useEffect(() => {
        const render = () => setRenders(count => count + 1)
        stream.listeners.add(render)
        return () => { stream.listeners.delete(render) }
      }, [])
      const key = pause ? undefined : JSON.stringify(variables.input)
      if (key && key !== stream.running) stream.started.push(variables.input)
      stream.running = key
      return [{ data: stream.data }]
    },
  }
})
vi.mock('lucide-react', () => ({ LoaderCircle: () => null, Search: () => null, X: () => null, ScanSearch: () => null, LucidePlay: () => null }))
// trace.moe as the worker answers it, and the picture's code as the browser computes it
const scenes = vi.hoisted(() => ({ search: undefined as unknown as Mock<(code: string) => Promise<unknown>> }))
vi.mock('../../../src/worker', async () => {
  const { vi } = await import('vite-plus/test')
  scenes.search = vi.fn()
  return { searchScene: (code: string) => scenes.search(code) }
})
const saucenao = vi.hoisted(() => ({ search: undefined as unknown as Mock<(picture: Blob, currentSite: string) => Promise<unknown>> }))
vi.mock('../../../src/scene/saucenao', async importOriginal => {
  const real = await importOriginal<typeof import('../../../src/scene/saucenao')>()
  const { vi } = await import('vite-plus/test')
  saucenao.search = vi.fn().mockResolvedValue({ matches: [] })
  return { ...real, searchSauceNao: (picture: Blob, currentSite: string) => saucenao.search(picture, currentSite) }
})
vi.mock('../../../src/scene/code', () => ({
  pictureCode: async (file: File) => {
    if (!file.type.startsWith('image/')) throw new Error('not a picture')
    return CODE
  },
}))
const CODE = 'gwebWzth7oPe2UIubOJmozi1NDFp'
vi.mock('../../../src/components/display-mode-toggle', () => ({ default: () => null }))
vi.mock('../../../src/components/filter-select', async importOriginal => ({
  ...await importOriginal<object>(),
  default: (props: { label: string, options: { value: string }[], onChange: (labels: string[]) => void }) => {
    stream.pickers[props.label] = props
    return null
  },
  FilterField: ({ children }: { children: unknown }) => children,
}))
const Result = ({ media }: { media: { _id: string } }) => <a className="result">{media._id}</a>
vi.mock('../../../src/components/media-title', () => ({ default: Result }))
vi.mock('../../../src/components/media-card', () => ({ default: Result }))
vi.mock('../../../src/components/media-row', () => ({ default: Result }))

const { default: Search, SEARCH_CARD_FRAGMENT } = await import('../../../src/router/search')

type PublishNode = string | { _id: string, genres: string[], tags: string[], isAdult?: boolean | null }
const toPublishNodes = (nodes: PublishNode[]) =>
  nodes.map(node => typeof node === 'string' ? { _id: node, uri: node } : { ...node, uri: node._id })
const publish = (...nodes: PublishNode[]) => act(() => {
  stream.data = { mediaPage: { nodes: toPublishNodes(nodes) } }
  for (const listener of stream.listeners) listener()
})
const publishPage = (nodes: PublishNode[], settled?: boolean) => act(() => {
  stream.data = { mediaPage: { ...(settled === undefined ? {} : { settled }), nodes: toPublishNodes(nodes) } }
  for (const listener of stream.listeners) listener()
})
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  stream.data = undefined
  stream.started.length = 0
  stream.running = undefined
  scenes.search.mockReset()
  saucenao.search.mockReset()
  saucenao.search.mockResolvedValue({ matches: [] })
  clearPictures()
  delete (document as { activeElement?: Element }).activeElement
})

// what a browser reports while the reader is typing in the header's box: the header's first keystroke
// is what brought them to the search page
const typingInHeader = () => {
  const box = document.createElement('header').appendChild(document.createElement('input'))
  Object.defineProperty(document, 'activeElement', { configurable: true, get: () => box })
}

const open = (path: string, covered?: boolean) => {
  vi.useFakeTimers()
  const location = memoryLocation({ path, record: true })
  const host = mount(withIntl(<Router hook={location.hook} searchHook={location.searchHook}><Search covered={covered}/></Router>))
  hosts.push(host)
  const field = host.querySelector<HTMLInputElement>('input[aria-label="Search by title"]')!
  return {
    history: location.history!,
    results: () => [...host.querySelectorAll('.result')].map(result => result.textContent),
    status: () => host.querySelector('.status')?.textContent,
    searching: () => host.querySelector('.searching')?.textContent,
    // the placeholder items drawn while the search is out
    pending: () => host.querySelectorAll('.pending').length,
    field: () => field.value,
    // linkedom tracks no focus, so this says which element a browser would report as focused
    focus: () => Object.defineProperty(document, 'activeElement', { configurable: true, get: () => field }),
    type: (value: string) => act(() => {
      field.value = value
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }),
    // what the header's box does on each keystroke once the search page is open
    go: (path: string) => act(() => { location.navigate(path, { replace: true }) }),
  }
}

describe('the search page', () => {
  test('the Trending chip keeps genre refinements and can be removed or cleared with the category', async () => {
    const path = '/search?category=ANIME&sort=TRENDING'
    const page = open(path)
    const host = hosts.at(-1)!
    const chip = () => host.querySelector<HTMLButtonElement>('button[aria-label="Remove Trending"]')
    expect(chip()?.textContent).toBe('Trending')
    expect(page.field()).toBe('')
    expect(stream.started).toEqual([{ categories: ['ANIME'], animeShelf: 'TRENDING' }])
    await publish('featured', 'no-banner')
    expect(page.results()).toEqual(['featured', 'no-banner'])
    act(() => stream.pickers['Genres & Tags']!.onChange(['Comedy']))
    expect(page.history).toEqual([path + '&genre=Comedy'])
    expect(stream.started.at(-1)).toEqual({ categories: ['ANIME'], animeShelf: 'TRENDING', genres: ['Comedy'] })
    act(() => chip()!.click())
    expect(page.history).toEqual(['/search?category=ANIME&genre=Comedy'])
    expect(stream.started.at(-1)).toEqual({ categories: ['ANIME'], genres: ['Comedy'], sorts: ['POPULARITY_DESC'] })
    page.go(path)
    expect(chip()).toBeTruthy()
    act(() => host.querySelector<HTMLButtonElement>('.chip-clear')!.click())
    expect(page.history).toEqual(['/search'])
    expect(chip()).toBeNull()
    expect(stream.running).toBeUndefined()
  })

  test('picking a year leaves Anime Trending and keeps the selected genre for a regular browse', () => {
    const page = open('/search?category=ANIME&sort=TRENDING&genre=Comedy')
    act(() => stream.pickers['Year']!.onChange(['2026']))
    expect(page.history).toEqual(['/search?category=ANIME&year=2026&genre=Comedy'])
    expect(hosts.at(-1)!.querySelector('button[aria-label="Remove Trending"]')).toBeNull()
    expect(hosts.at(-1)!.querySelector('h1.heading')?.textContent).toBe('2026')
    expect(stream.started.at(-1)).toEqual({ categories: ['ANIME'], sorts: ['POPULARITY_DESC'], seasonYear: 2026, genres: ['Comedy'] })
  })

  test('typing from Trending starts a title search while keeping the category', async () => {
    const page = open('/search?category=ANIME&sort=TRENDING')
    await publish('featured')
    expect(page.results()).toEqual(['featured'])
    page.type('frieren')
    expect(page.history).toEqual(['/search?q=frieren&category=ANIME'])
    expect(page.results()).toEqual([])
    await wait(350)
    expect(stream.started.at(-1)).toEqual({ search: 'frieren', categories: ['ANIME'] })
  })

  test('typing from Webtoons Trending skips the unrelated popularity request during the debounce', async () => {
    const page = open('/search?category=WEBTOONS&sort=TRENDING')
    page.type('Tower')
    await wait(350)
    expect(stream.started).toEqual([
      { bookShelf: 'TRENDING', formats: ['MANGA'] },
      { search: 'Tower', formats: ['MANGA'] },
    ])
  })

  test('the catalogue switch filters cards and their facets without changing the search', async () => {
    vi.stubGlobal('localStorage', memoryStorage())
    const page = open('/search?q=sample')
    const marked = { _id: 'marked', isAdult: true, genres: [], tags: ['Only on this title'] }
    const tags = () => stream.pickers['Genres & Tags']!.options.map(option => option.value)
    await publishPage([marked, { _id: 'rated', isAdult: false, genres: [], tags: [] }, 'unrated'], true)
    expect(page.results()).toEqual(['rated', 'unrated'])
    expect(tags()).not.toContain('Only on this title')
    act(() => showAdultTitles.set(true))
    expect(page.results()).toEqual(['marked', 'rated', 'unrated'])
    expect(tags()).toContain('Only on this title')
    await publishPage([marked], true)
    act(() => showAdultTitles.set(false))
    expect(page.results()).toEqual([])
    expect(page.status()).toBe('No results found.')
    expect(stream.started).toHaveLength(1)
    expect(page.history).toEqual(['/search?q=sample'])
  })

  test('search cards ask the catalogue for its rating', () => {
    const { selectionSet } = SEARCH_CARD_FRAGMENT.definitions[0] as FragmentDefinitionNode
    expect(selectionSet.selections.flatMap(node => node.kind === 'Field' ? [node.name.value] : [])).toContain('isAdult')
  })

  test('a keystroke in its field writes the url at once', () => {
    const page = open('/search?q=mushoku&year=2020')
    page.type('naruto')
    expect(page.history).toEqual(['/search?q=naruto&year=2020'])
  })

  test('the url writes its field back, except while the reader is typing in it', () => {
    const page = open('/search?q=mushoku')
    page.go('/search?q=naruto')
    expect(page.field()).toBe('naruto')
    page.focus()
    page.type('naruto shi')
    page.go('/search?q=bleach')
    expect(page.field()).toBe('naruto shi')
  })

  test('typing hides the previous results at once, before the new query is even fetched', async () => {
    const page = open('/search?q=mushoku')
    await wait(350)
    await publish('mushoku-1')
    expect(page.results()).toEqual(['mushoku-1'])

    page.type('naruto')
    expect(page.results()).toEqual([])
    expect(page.pending()).toBeGreaterThan(0)
  })

  test('a url change hides them too, while the fetch still lags behind it', async () => {
    const page = open('/search?q=mushoku')
    await wait(350)
    await publish('mushoku-1')
    page.go('/search?q=naruto')
    expect(page.results()).toEqual([])
    await wait(350)
    expect(page.results()).toEqual([])
    await publish('naruto-1')
    expect(page.results()).toEqual(['naruto-1'])
  })

  test('a letter typed and deleted again brings back the results it already had, without fetching again', async () => {
    const page = open('/search?q=mushoku')
    await wait(350)
    await publish('mushoku-1')
    page.type('mushokux')
    expect(page.results()).toEqual([])
    await wait(100)
    page.type('mushoku')
    expect(page.results()).toEqual(['mushoku-1'])
    await wait(400)
    expect(stream.started).toEqual([expect.objectContaining({ search: 'mushoku' })])
  })

  test('a word typed letter by letter starts one subscription, for the whole word', async () => {
    typingInHeader()
    const page = open('/search?q=m')
    for (const query of ['mu', 'mus', 'mush', 'musho', 'mushok', 'mushoku']) {
      await wait(100)
      page.go(`/search?q=${query}`)
    }
    expect(stream.started).toEqual([])
    await wait(350)
    expect(stream.started).toEqual([expect.objectContaining({ search: 'mushoku' })])
  })

  test('a link, a reload or Back fetches its query at once', () => {
    open('/search?q=mushoku')
    expect(stream.started).toEqual([expect.objectContaining({ search: 'mushoku' })])
  })

  test('a filter control fetches at once', async () => {
    const page = open('/search?season=WINTER')
    expect(stream.started).toEqual([expect.objectContaining({ season: 'WINTER' })])
    await publish('winter-1')
    page.go('/search?season=SPRING')
    expect(page.results()).toEqual([])
    expect(stream.started.at(-1)).toEqual(expect.objectContaining({ season: 'SPRING' }))
  })

  test('no result is declared before the query actually fetched has had its 5 s', async () => {
    const page = open('/search?q=a')
    await wait(350)
    page.go('/search?q=ab')
    // in two steps, since act renders only once a step is over and the fetch starts on that render
    await wait(350)
    await wait(4_650)
    expect(page.status()).toBeUndefined()
    expect(page.pending()).toBeGreaterThan(0)
    await wait(350)
    expect(page.status()).toBe('No results found.')
    expect(page.pending()).toBe(0)
  })

  test('while the search is out, placeholders stand in the layout picked, and go once the results land', async () => {
    const page = open('/search?q=mushoku')
    expect(page.pending()).toBe(12)
    expect(page.searching()).toBe('Searching...')
    expect(page.status(), 'no line of text in their place').toBeUndefined()
    await publish('mushoku-1')
    expect(page.results()).toEqual(['mushoku-1'])
    expect(page.pending()).toBe(0)
    expect(page.searching()).toBeUndefined()
  })

  test('shows Searching... and trailing placeholders alongside partial results until mediaPage settles', async () => {
    const page = open('/search?q=mushoku')
    expect(page.searching()).toBe('Searching...')
    await publishPage(['mushoku-1'], false)
    expect(page.results()).toEqual(['mushoku-1'])
    expect(page.searching()).toBe('Searching...')
    expect(page.pending(), 'shows trailing placeholders beside partial results while unsettled').toBe(3)
    expect(hosts.at(-1)!.querySelector('h1.heading')?.textContent).toBe('Results for “mushoku”')

    await publishPage(['mushoku-1', 'mushoku-2'], true)
    expect(page.results()).toEqual(['mushoku-1', 'mushoku-2'])
    expect(page.searching()).toBeUndefined()
    expect(page.pending()).toBe(0)
  })

  test('declares no results as soon as mediaPage settles empty, and waits past 5s while unsettled', async () => {
    const page = open('/search?q=zzzzempty')
    await publishPage([], false)
    await wait(5_500)
    expect(page.searching()).toBe('Searching...')
    expect(page.status()).toBeUndefined()
    expect(page.pending()).toBe(12)

    await publishPage([], true)
    expect(page.searching()).toBeUndefined()
    expect(page.pending()).toBe(0)
    expect(page.status()).toBe('No results found.')
  })

  // outside a season Jikan's "Award Winning" and "Isekai" are genres no source lists by, and AniList lists "Isekai" as a tag
  test('outside a season the genres offered are the site\'s own, never one only the results carry, and a label AniList tags is a tag', async () => {
    const page = open('/search?q=frieren')
    await publish({ _id: 'frieren', genres: ['Adventure', 'Award Winning', 'Isekai'], tags: ['Travel', 'Isekai'] })
    const picker = stream.pickers['Genres & Tags']!
    const offered = picker.options.map(option => option.value)
    expect(offered).toEqual(expect.arrayContaining(['Adventure', 'Mecha', 'Kids & Family', 'Travel', 'Isekai']))
    expect(offered).not.toContain('Award Winning')
    act(() => picker.onChange(['Isekai']))
    expect(page.history.at(-1)).toBe('/search?q=frieren&tag=Isekai')
  })

  // MyAnimeList's season page gives its titles their themes and demographics as genres
  test('inside a season the genres its results carry are offered, and each writes genre=', async () => {
    const page = open('/search?season=FALL&year=2026')
    await publish({ _id: 'psyren', genres: ['Action', 'Suspense', 'Isekai'], tags: ['Isekai', 'Time Manipulation'] })
    const picker = stream.pickers['Genres & Tags']!
    expect(picker.options.map(option => option.value)).toEqual(expect.arrayContaining(['Suspense', 'Isekai', 'Time Manipulation']))
    act(() => picker.onChange(['Suspense', 'Isekai', 'Time Manipulation']))
    expect(page.history.at(-1)).toBe('/search?season=FALL&year=2026&genre=Suspense&genre=Isekai&tag=Time+Manipulation')
  })

  test('a season with no year names no season page, so the genres only its results carry are not offered', async () => {
    open('/search?season=FALL')
    await publish({ _id: 'psyren', genres: ['Action', 'Suspense'], tags: ['Time Manipulation'] })
    const offered = stream.pickers['Genres & Tags']!.options.map(option => option.value)
    expect(offered, 'the control: the results landed').toContain('Time Manipulation')
    expect(offered).not.toContain('Suspense')
  })

  // HOR-1081 (stub.fkn.app's genre picker offered Sport and Sports, Sci-Fi and Science-Fiction, as two options each)
  test('an old link to Sport asks every source for Sports, and a result\'s Science-Fiction is offered as Sci-Fi', async () => {
    open('/search?season=FALL&year=2026&genre=Sport')
    expect(stream.started.at(-1)).toEqual(expect.objectContaining({ genres: ['Sports'] }))
    await publish({ _id: 'lanterns', genres: ['Science-Fiction', 'Sport'], tags: [] })
    const offered = stream.pickers['Genres & Tags']!.options.map(option => option.value)
    expect(offered.filter(genre => ['Sci-Fi', 'Science-Fiction', 'Sport', 'Sports'].includes(genre))).toEqual(['Sci-Fi', 'Sports'])
  })

  test('on movies.fkn.app a link to Sport offers Sport once', () => {
    const before = site
    setSite('movie')
    try {
      open('/search?genre=Sport')
      const offered = stream.pickers['Genres & Tags']!.options.map(option => option.value)
      expect(offered.filter(genre => genre === 'Sport')).toEqual(['Sport'])
    } finally {
      setSite(before)
    }
  })

  test('a genre the url names stays a genre when another label is picked', () => {
    const page = open('/search?q=frieren&genre=Award+Winning')
    act(() => stream.pickers['Genres & Tags']!.onChange(['Award Winning', 'Travel']))
    expect(page.history.at(-1)).toBe('/search?q=frieren&genre=Award+Winning&tag=Travel')
  })

  // STUB-382: a film or series card names its year from its start, the one date a live-action source gives
  test('each result asks its start', () => {
    const { selectionSet } = SEARCH_CARD_FRAGMENT.definitions[0] as FragmentDefinitionNode
    expect(selectionSet.selections.flatMap(node => node.kind === 'Field' ? [node.name.value] : [])).toContain('startDate')
  })
})

// The owner's answer of 2026-12-07: stub.fkn.app's Format gains Manga and One Shot (Light Novel left it with the answer
// of 2026-12-09). With one picked the browse asks for books, the status reads in publishing words, the season filter goes
// away, and no video format stays
describe('books on stub.fkn.app', () => {
  const options = (label: string) => (stream.pickers[label]!.options as { value: string, label: string }[]).map(option => option.label)
  const text = (selector: string) => [...hosts.at(-1)!.querySelectorAll(selector)].map(element => element.textContent)
  // each picker drawn, by its label, so the labels of one page are read alone
  beforeEach(() => { stream.pickers = {} })
  afterEach(() => { stream.pickers = {} })

  test('changing category keeps the year, drops incompatible filters and asks for the listed book formats', () => {
    const page = open('/search?season=FALL&year=2026&format=TV')
    act(() => stream.pickers['Category']!.onChange(['MANGA']))
    expect(page.history.at(-1)).toBe('/search?category=MANGA&year=2026')
    expect(options('Format')).toEqual(['Manga', 'One Shot'])
    expect(stream.started.at(-1)).toEqual({ sorts: ['POPULARITY_DESC'], categories: ['MANGA'], seasonYear: 2026, formats: ['MANGA', 'ONE_SHOT'] })
    act(() => stream.pickers['Format']!.onChange(['ONE_SHOT']))
    act(() => stream.pickers['Category']!.onChange(['WEBTOONS']))
    expect(page.history.at(-1)).toBe('/search?category=WEBTOONS&year=2026')
    expect(stream.started.at(-1)).toEqual({ sorts: ['POPULARITY_DESC'], seasonYear: 2026, formats: ['MANGA'] })
    act(() => stream.pickers['Category']!.onChange(['ANIME']))
    expect(stream.started.at(-1)).toEqual({ sorts: ['POPULARITY_DESC'], categories: ['ANIME'], seasonYear: 2026 })
  })

  test('a book format asks for books, with a Status in publishing words and no Season', () => {
    open('/search?format=MANGA&status=RELEASING')
    expect(stream.started.at(-1)).toEqual({ sorts: ['POPULARITY_DESC'], status: 'RELEASING', formats: ['MANGA'] })
    expect(options('Status')).toEqual(['Publishing', 'Finished', 'Not yet published', 'Cancelled', 'Hiatus'])
    expect(text('.chips > button')).toEqual(['Publishing', 'Manga', 'Clear filters'])
  })

  test('the filters drawn are those of a book: no Season, and Status in place of Airing Status', () => {
    open('/search?format=ONE_SHOT')
    expect(Object.keys(stream.pickers)).toEqual(['Genres & Tags', 'Year', 'Format', 'Status', 'Category'])
    stream.pickers = {}
    open('/search?format=TV')
    expect(Object.keys(stream.pickers), 'the control: a video format').toEqual(['Genres & Tags', 'Year', 'Season', 'Format', 'Airing Status', 'Category'])
  })

  test('picking a book format drops the video formats and the season, and picking a video format drops the books', () => {
    const page = open('/search?season=FALL&year=2026&format=TV&format=MOVIE')
    act(() => stream.pickers['Format']!.onChange(['TV', 'MOVIE', 'MANGA']))
    expect(page.history.at(-1)).toBe('/search?year=2026&format=MANGA')
    act(() => stream.pickers['Format']!.onChange(['MANGA', 'ONE_SHOT']))
    expect(page.history.at(-1)).toBe('/search?year=2026&format=MANGA&format=ONE_SHOT')
    act(() => stream.pickers['Format']!.onChange(['MANGA', 'ONE_SHOT', 'OVA']))
    expect(page.history.at(-1)).toBe('/search?year=2026&format=OVA')
  })
})

// HOR-1026 (stub in the viewer's language): the page's English on stub.fkn.app, pinned before it moves into messages
describe('its English', () => {
  const options = (label: string) => (stream.pickers[label]!.options as { value: string, label: string }[]).map(option => [option.value, option.label])
  const text = (selector: string) => [...hosts.at(-1)!.querySelectorAll(selector)].map(element => element.textContent)

  test('the pickers, their options and the field', () => {
    open('/search')
    expect(Object.keys(stream.pickers)).toEqual(['Genres & Tags', 'Year', 'Season', 'Format', 'Airing Status', 'Category'])
    expect(options('Season')).toEqual([['WINTER', 'Winter'], ['SPRING', 'Spring'], ['SUMMER', 'Summer'], ['FALL', 'Fall']])
    expect(options('Format')).toEqual([
      ['TV', 'TV Show'], ['MOVIE', 'Movie'], ['TV_SHORT', 'TV Short'], ['SPECIAL', 'Special'], ['OVA', 'OVA'], ['ONA', 'ONA'],
      ['MANGA', 'Manga'], ['ONE_SHOT', 'One Shot'],
    ])
    expect(options('Airing Status')).toEqual([
      ['RELEASING', 'Airing'], ['FINISHED', 'Finished'], ['NOT_YET_RELEASED', 'Not yet aired'], ['CANCELLED', 'Cancelled'], ['HIATUS', 'Hiatus'],
    ])
    expect(options('Category')).toEqual([['ANIME', 'Anime'], ['SERIES', 'Series'], ['MOVIE', 'Movies'], ['MANGA', 'Manga'], ['WEBTOONS', 'Webtoons']])
    const genres = [
      'Action', 'Action & Adventure', 'Adventure', 'Animation', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Ecchi', 'Fantasy',
      'History', 'Horror', 'Kids & Family', 'Mahou Shoujo', 'Mecha', 'Music', 'Music & Musical', 'Mystery', 'Mystery & Thriller',
      'Psychological', 'Reality TV', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller', 'War & Military',
      'Western',
    ]
    expect(options('Genres & Tags')).toEqual(genres.map(genre => [genre, genre]))
    expect(options('Year').at(0)).toEqual([String(new Date().getFullYear() + 5), String(new Date().getFullYear() + 5)])
    expect([stream.pickers['Genres & Tags']!.searchable, stream.pickers['Year']!.searchable]).toEqual(['Filter genres & tags', 'Filter year'])
    const field = hosts.at(-1)!.querySelector('.text-field input')!
    expect([field.getAttribute('placeholder'), field.getAttribute('aria-label')]).toEqual(['Any title', 'Search by title'])
    expect(text('h1.heading')).toEqual(['Search'])
    expect(text('.status')).toEqual(['Search by title, or pick a filter.'])
  })

  test('each heading the filters give', () => {
    const headings = [
      ['/search?q=frieren&season=FALL&year=2026', 'Results for “frieren”'],
      ['/search?season=FALL&year=2026', 'Fall 2026'],
      ['/search?season=SPRING', 'Spring seasons'],
      ['/search?year=2026', '2026'],
      ['/search?category=ANIME', 'Browsing'],
    ]
    for (const [path, heading] of headings) {
      open(path!)
      expect(text('h1.heading'), path).toEqual([heading])
    }
    expect(text('.status'), 'the category alone asks nothing').toEqual(['Add a title or another filter.'])
  })

  test('the chips, what they clear and their Clear filters', () => {
    open('/search?q=x&year=2026&season=FALL&status=RELEASING&category=ANIME&format=TV&format=OVA&genre=Action&tag=Isekai')
    expect(text('.chips > button')).toEqual(['2026', 'Fall', 'Airing', 'Anime', 'TV Show', 'OVA', 'Action', 'Isekai', 'Clear filters'])
    expect([...hosts.at(-1)!.querySelectorAll('.chip')].map(chip => chip.getAttribute('aria-label'))).toEqual([
      'Remove 2026', 'Remove Fall', 'Remove Airing', 'Remove Anime', 'Remove TV Show', 'Remove OVA', 'Remove Action', 'Remove Isekai',
    ])
  })
})

// a chip's value comes in the nominative, and a verb before it would ask another case of a feminine one
describe('a chip\'s name in Russian and Polish', () => {
  afterAll(() => startLanguage({ language: 'en', languages: ['en-US'] }))
  const named = {
    ru: ['Убрать фильтр «Зима»', 'Убрать фильтр «Комедия»'],
    pl: ['Usuń filtr „Zima”', 'Usuń filtr „Komedia”'],
  }

  for (const [language, names] of Object.entries(named)) {
    test(language, async () => {
      await startLanguage({ language, languages: [language] })
      open('/search?season=WINTER&genre=Comedy')
      expect([...hosts.at(-1)!.querySelectorAll('.chip')].map(chip => chip.getAttribute('aria-label'))).toEqual(names)
    })
  }
})

// a picture's color code asked of trace.moe, its address /search?scene=<code>
describe('the scene search', () => {
  const rabbit = { matches: [{ anilist: 21034, moments: [{ episode: 1, from: 272.19 }, { episode: 2, from: 5 }] }] }
  const showMedia = () => act(() => {
    stream.data = { media: { _id: 'rabbit', uri: 'ag:(anilist:21034)', type: 'TV', episodes: [{ _id: 'e1', uri: 'ep:1', episodeNumber: 1 }] } }
    for (const listener of stream.listeners) listener()
  })
  const flush = () => act(async () => { await Promise.resolve() })
  const pasted = (file?: File, types = file ? ['Files'] : ['text/plain'], text = '') => {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    const getData = (type: string) => type === 'text/plain' ? text : ''
    Object.defineProperty(event, 'clipboardData', { value: { files: file ? [file] : [], types, getData } })
    act(() => { document.dispatchEvent(event) })
    return event
  }
  const picture = () => new File([new Uint8Array([1])], 'shot.png', { type: 'image/png' })
  const notPicture = () => new File(['text'], 'notes.txt', { type: 'text/plain' })

  test('its address asks trace.moe once, names it, and asks no text search', async () => {
    scenes.search.mockResolvedValue(rabbit)
    const page = open(`/search?scene=${CODE}&q=frieren`)
    await flush()
    expect(scenes.search).toHaveBeenCalledExactlyOnceWith(CODE)
    const host = hosts.at(-1)!
    expect(host.querySelector('.heading')?.textContent).toBe('Scene search')
    expect(host.querySelector('.credit')?.textContent).toBe('Scenes found by trace.moe')
    expect(host.querySelector('.credit a')?.getAttribute('href')).toBe('https://trace.moe')
    expect(stream.started).toEqual(expect.arrayContaining([{ uri: 'anilist:21034' }]))
    expect(stream.started.filter(input => !('uri' in input)), 'no text search').toEqual([])
    page.go(`/search?scene=${CODE}`)
    await flush()
    expect(scenes.search, 'the same address, not asked again').toHaveBeenCalledOnce()
  })

  test('a hidden scene result also hides its playback links, and can come back without resubmitting the picture', async () => {
    vi.stubGlobal('localStorage', memoryStorage())
    scenes.search.mockResolvedValue(rabbit)
    const page = open(`/search?scene=${CODE}`)
    await flush()
    await act(() => {
      stream.data = { media: { _id: 'hidden', uri: 'ag:(anilist:21034)', isAdult: true, type: 'TV', episodes: [{ uri: 'ep:1', episodeNumber: 1 }] } }
      for (const listener of stream.listeners) listener()
    })
    expect(page.results()).toEqual([])
    expect(hosts.at(-1)!.querySelector('.moment')).toBeNull()
    act(() => showAdultTitles.set(true))
    expect(page.results()).toEqual(['hidden'])
    expect(hosts.at(-1)!.querySelector('a.moment')).not.toBeNull()
    expect(scenes.search).toHaveBeenCalledOnce()
  })

  test('each show it found is its card, with a link per episode that opens it at the scene', async () => {
    scenes.search.mockResolvedValue(rabbit)
    open(`/search?scene=${CODE}`)
    await flush()
    const host = hosts.at(-1)!
    expect(host.querySelectorAll('.pending').length, 'the show is still being read').toBe(1)
    await showMedia()
    expect([...host.querySelectorAll('.result')].map(result => result.textContent)).toEqual(['rabbit'])
    const moments = [...host.querySelectorAll('.moment')]
    expect(moments.map(moment => [moment.tagName, moment.textContent, moment.getAttribute('href')])).toEqual([
      ['A', 'Episode 1, 4:32', '/watch/ag:(anilist:21034)/ep:1?t=272'],
      ['SPAN', 'Episode 2, 0:05', null],
    ])
  })

  test('a film plays from the time alone, and a special with no episode opens only the show', async () => {
    scenes.search.mockResolvedValue({ matches: [{ anilist: 50, moments: [{ episode: null, from: 3723.9 }] }] })
    open(`/search?scene=${CODE}`)
    await flush()
    const host = hosts.at(-1)!
    const moments = () => [...host.querySelectorAll('.moment')].map(moment => [moment.textContent, moment.getAttribute('href')])
    await act(() => {
      stream.data = { media: { _id: 'film', uri: 'ag:(anilist:50)', type: 'MOVIE', episodes: [{ _id: 'f', uri: 'ep:film', episodeNumber: null }] } }
      for (const listener of stream.listeners) listener()
    })
    expect(moments()).toEqual([['1:02:03', '/watch/ag:(anilist:50)/ep:film?t=3723']])
    await act(() => {
      stream.data = { media: { _id: 'special', uri: 'ag:(anilist:50)', type: 'SPECIAL', episodes: [{ _id: 's', uri: 'ep:s', episodeNumber: null }] } }
      for (const listener of stream.listeners) listener()
    })
    expect([...host.querySelectorAll('.result')].map(result => result.textContent)).toEqual(['special'])
    expect(moments()).toEqual([])
  })

  test('nothing at 0.9 or more is no result, and a refusal is its one line', async () => {
    scenes.search.mockResolvedValue({ matches: [] })
    const page = open(`/search?scene=${CODE}`)
    expect(page.pending(), 'while trace.moe is asked').toBe(12)
    await flush()
    expect(page.status()).toBe('No results found.')

    for (const [error, said] of [
      ['limit', "trace.moe's daily limit is reached. Try again tomorrow."],
      ['busy', 'trace.moe is busy. Try again in a moment. Retry'],
      ['failed', 'trace.moe could not search this picture. Retry'],
    ] as const) {
      scenes.search.mockResolvedValue({ error })
      page.go(`/search?scene=${error.padEnd(28, '-')}`)
      await flush()
      expect(page.status(), error).toBe(said)
    }
  })

  test('a search the worker cannot answer says trace.moe is busy', async () => {
    scenes.search.mockRejectedValueOnce(new Error('the worker closed'))
    const page = open(`/search?scene=${CODE}`)
    await flush()
    expect(page.status()).toBe('trace.moe is busy. Try again in a moment. Retry')
    scenes.search.mockResolvedValue({ matches: [] })
    act(() => { hosts.at(-1)!.querySelector<HTMLButtonElement>('.status button')!.click() })
    expect(page.pending(), 'while it is asked again').toBe(12)
    await flush()
    expect(page.status()).toBe('No results found.')
    expect(scenes.search).toHaveBeenCalledTimes(2)
  })

  test('a pasted picture opens its scene address as a new step, and a paste of text is the field\'s', async () => {
    const page = open('/search?q=mushoku')
    expect(pasted().defaultPrevented, 'no file').toBe(false)
    expect(page.history).toEqual(['/search?q=mushoku'])
    const event = pasted(picture())
    await flush()
    expect(event.defaultPrevented).toBe(true)
    expect(page.history).toEqual(['/search?q=mushoku', `/search?scene=${CODE}`])
  })

  test('under a preview the page takes no pasted picture, so the header\'s bar takes it alone', async () => {
    const page = open('/search?q=mushoku', true)
    const event = pasted(picture())
    await flush()
    expect(event.defaultPrevented).toBe(false)
    expect(page.history).toEqual(['/search?q=mushoku'])
  })

  test('a paste of text with a picture beside it, as Word and Excel copy, is the field\'s', async () => {
    const page = open('/search?q=mushoku')
    for (const text of ['Mushoku Tensei', 'Frieren\r\n', 'see https://example.com/shot.png', 'https://example.com/shot.png the cover']) {
      const event = pasted(picture(), ['text/plain', 'text/html', 'Files'], text)
      await flush()
      expect(event.defaultPrevented, text).toBe(false)
    }
    expect(page.history).toEqual(['/search?q=mushoku'])
  })

  test('a picture copied in Safari, its address the text beside it, opens its scene address', async () => {
    const page = open('/search?q=mushoku')
    for (const text of [
      'https://example.com/shot.png',
      'http://example.com/shot.png',
      'data:image/png;base64,iVBORw0KGgo=',
      'blob:https://example.com/0c4f8a2e-7d1b-4f3a-9b6e-2a5c8d1e3f40',
      'file:///home/me/shot.png',
    ]) {
      const event = pasted(picture(), ['text/plain', 'text/uri-list', 'Files'], text)
      await flush()
      expect(event.defaultPrevented, text).toBe(true)
    }
    expect(page.history).toEqual(['/search?q=mushoku', `/search?scene=${CODE}`])
  })

  test('a new code draws placeholders until its own answer, never the last code\'s', async () => {
    scenes.search.mockResolvedValueOnce(rabbit)
    const page = open(`/search?scene=${CODE}`)
    await flush()
    await showMedia()
    expect(page.results()).toEqual(['rabbit'])
    let answer!: (value: unknown) => void
    scenes.search.mockReturnValueOnce(new Promise(resolve => { answer = resolve }))
    page.go('/search?scene=eOOEIPhB0IQhB8IQg-TPYQg-D0IQ')
    await flush()
    expect(page.results()).toEqual([])
    expect(page.pending()).toBe(12)
    answer({ matches: [] })
    await flush()
    expect(page.status()).toBe('No results found.')
  })

  test('a file that is no picture says so in one line, and asks nothing', async () => {
    const page = open('/search')
    pasted(notPicture())
    await flush()
    expect(page.status()).toBe('This picture could not be read.')
    expect(scenes.search).not.toHaveBeenCalled()
    page.type('frieren')
    expect(page.status(), 'gone once the address moves on').not.toBe('This picture could not be read.')
  })

  test('the same picture again after a file that is no picture draws its results again, in the same step', async () => {
    scenes.search.mockResolvedValue(rabbit)
    const page = open(`/search?scene=${CODE}`)
    await flush()
    await showMedia()
    pasted(notPicture())
    await flush()
    expect(page.status()).toBe('This picture could not be read.')
    pasted(picture())
    await flush()
    expect(page.status()).toBeUndefined()
    expect(page.results()).toEqual(['rabbit'])
    expect(page.history).toEqual([`/search?scene=${CODE}`])
  })

  test('the search field has the picture button', () => {
    open('/search')
    expect(hosts.at(-1)!.querySelector('.text-field button[aria-label="Search by picture"]')).not.toBeNull()
    expect(hosts.at(-1)!.querySelector('.text-field input[type="file"][accept="image/*"]')).not.toBeNull()
  })

  test('on movies.fkn.app and series.fkn.app a pasted picture asks SauceNAO alone and resolves season/episode', async () => {
    const before = site
    setSite('series')
    try {
      saucenao.search.mockResolvedValue({
        matches: [{ uri: 'omdb:tt1475582', moments: [{ season: 1, episode: 2, from: 3910 }] }],
      })
      const page = open('/search')
      pasted(picture())
      await flush()
      await flush()
      expect(scenes.search).not.toHaveBeenCalled()
      expect(saucenao.search).toHaveBeenCalledTimes(1)
      expect(saucenao.search.mock.calls[0]?.[1]).toBe('series')
      expect(stream.started).toEqual(expect.arrayContaining([{ uri: 'omdb:tt1475582' }]))
      const host = hosts.at(-1)!
      expect(host.querySelector('.credit')?.textContent).toBe('Scenes found by SauceNAO')
      expect(host.querySelector('.credit a')?.getAttribute('href')).toBe('https://saucenao.com')
      await act(() => {
        stream.data = {
          media: {
            _id: 'sherlock',
            uri: 'ag:(omdb:tt1475582)',
            type: 'TV',
            episodes: [{ _id: 'e2', uri: 'ep:2', seasonNumber: 1, episodeNumber: 2 }],
          },
        }
        for (const listener of stream.listeners) listener()
      })
      const moment = host.querySelector('.moment')
      expect(moment?.textContent).toBe('Season 1, Episode 2, 1:05:10')
      expect(moment?.getAttribute('href')).toBe('/watch/ag:(omdb:tt1475582)/ep:2?t=3910')

      // Reload without remembered image asks to re-select/paste.
      clearPictures()
      page.go('/search?scene=eOOEIPhB0IQhB8IQg-TPYQg-D0IQ')
      await flush()
      expect(page.status()).toBe('Select or paste the picture again to search SauceNAO.')
    } finally {
      setSite(before)
    }
  })

  test('a Movies scene link waits for the picture and accepts it even when its code matches the address', async () => {
    const before = site
    setSite('movie')
    try {
      const page = open(`/search?scene=${CODE}`)
      await flush()
      expect(page.status()).toBe('Select or paste the picture again to search SauceNAO.')
      expect(saucenao.search).not.toHaveBeenCalled()
      const answer = Promise.withResolvers<unknown>()
      saucenao.search.mockReturnValueOnce(answer.promise)
      const file = picture()
      pasted(file)
      await flush()
      expect(saucenao.search).toHaveBeenCalledExactlyOnceWith(file, 'movie')
      expect(page.pending()).toBe(12)
      answer.resolve({ matches: [] })
      await flush()
      expect(page.status()).toBe('No results found.')
      expect(page.history).toEqual([`/search?scene=${CODE}`])
    } finally {
      setSite(before)
    }
  })

  test('on movies.fkn.app Retry searches SauceNAO again with the same picture', async () => {
    const before = site
    setSite('movie')
    try {
      saucenao.search.mockResolvedValueOnce({ error: 'failed' })
      rememberPicture(CODE, picture())
      const page = open(`/search?scene=${CODE}`)
      await flush()
      expect(page.status()).toBe('SauceNAO could not search this picture. Retry')
      act(() => { hosts.at(-1)!.querySelector<HTMLButtonElement>('.status button')!.click() })
      await flush()
      expect(page.status()).toBe('No results found.')
      expect(saucenao.search.mock.calls[1]).toEqual(saucenao.search.mock.calls[0])
    } finally {
      setSite(before)
    }
  })

  test.each([{ matches: [] }, { error: 'limit' }])('a No to SauceNAO still offers Retry when trace.moe returns %j', async trace => {
    scenes.search.mockResolvedValue(trace)
    saucenao.search.mockResolvedValueOnce({ error: 'failed' }).mockResolvedValueOnce(rabbit)
    rememberPicture(CODE, picture())
    const page = open(`/search?scene=${CODE}`)
    await flush()
    expect(page.status()).toBe('SauceNAO could not search this picture. Retry')
    act(() => { hosts.at(-1)!.querySelector<HTMLButtonElement>('.status button')!.click() })
    await flush()
    await showMedia()
    expect(page.results()).toEqual(['rabbit'])
    expect(saucenao.search.mock.calls[1]).toEqual(saucenao.search.mock.calls[0])
  })

  test.each([
    ['busy', 'SauceNAO is busy. Try again in a moment. Retry'],
    ['limit', "SauceNAO's daily limit is reached. Try again tomorrow."],
  ])('an empty trace.moe result leaves the SauceNAO %s message visible', async (error, message) => {
    scenes.search.mockResolvedValue({ matches: [] })
    saucenao.search.mockResolvedValue({ error })
    rememberPicture(CODE, picture())
    const page = open(`/search?scene=${CODE}`)
    await flush()
    expect(page.status()).toBe(message)
    expect(hosts.at(-1)!.querySelector('.status')?.getAttribute('role')).toBe('status')
  })

  test('a late SauceNAO response cannot replace the results for the next picture', async () => {
    const late = Promise.withResolvers<unknown>()
    scenes.search.mockResolvedValueOnce({ matches: [] }).mockResolvedValueOnce(rabbit)
    saucenao.search.mockReturnValueOnce(late.promise)
    const next = 'eOOEIPhB0IQhB8IQg-TPYQg-D0IQ'
    rememberPicture(CODE, picture())
    rememberPicture(next, picture())
    const page = open(`/search?scene=${CODE}`)
    await flush()
    page.go(`/search?scene=${next}`)
    await flush()
    await showMedia()
    expect(page.results()).toEqual(['rabbit'])
    late.resolve({ matches: [] })
    await flush()
    expect(page.results()).toEqual(['rabbit'])
  })

  test('on anime.fkn.app a pasted picture merges trace.moe and SauceNAO and lets SauceNAO rescue trace.moe quota limit', async () => {
    scenes.search.mockResolvedValue({ error: 'limit' })
    saucenao.search.mockResolvedValue({
      matches: [{ uri: 'anidb:17617', moments: [{ episode: 1, from: 443 }] }],
    })
    rememberPicture(CODE, picture())
    open(`/search?scene=${CODE}`)
    await flush()
    await flush()
    const host = hosts.at(-1)!
    expect(host.querySelector('.credit')?.textContent).toBe('Scenes found by SauceNAO')
    expect(stream.started).toEqual(expect.arrayContaining([{ uri: 'anidb:17617' }]))

    scenes.search.mockResolvedValue(rabbit)
    saucenao.search.mockResolvedValue({
      matches: [{ uri: 'omdb:tt1475582', moments: [{ season: 1, episode: 2, from: 90 }] }],
    })
    const code2 = 'eOOEIPhB0IQhB8IQg-TPYQg-D0IQ'
    rememberPicture(code2, picture())
    open(`/search?scene=${code2}`)
    await flush()
    await flush()
    const mergedHost = hosts.at(-1)!
    expect(mergedHost.querySelector('.credit')?.textContent).toBe('Scenes found by trace.moe and SauceNAO')
    expect(stream.started).toEqual(expect.arrayContaining([{ uri: 'anilist:21034' }, { uri: 'omdb:tt1475582' }]))
  })
})
