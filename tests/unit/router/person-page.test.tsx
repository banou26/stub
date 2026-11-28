import { mount, unmount, withIntl } from '../components/dom'

import { afterEach, describe, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'
import { Route, Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import type { PersonProfile } from '../../../src/person'
import { getRouterRoutePath, Route as AppRoute } from '../../../src/router/path'

const workerMock = vi.hoisted(() => ({
  fetchPerson: vi.fn<(uri: string) => Promise<PersonProfile | null>>(),
  fetchPersonCreditsPage: vi.fn(),
}))

vi.mock('lucide-react', () => Object.fromEntries(
  ['ExternalLink', 'Search', 'Star', 'User'].map(name => [name, () => null]),
))
vi.mock('../../../src/worker', () => workerMock)

const { default: PersonPage } = await import('../../../src/router/person/index')

const PROFILE: PersonProfile = {
  uri: 'imdb:nm0000434',
  name: 'Mark Hamill',
  alternativeNames: ['Mark Richard Hamill'],
  image: 'https://m.media-amazon.com/mark.jpg',
  bio: 'Known for portraying Luke Skywalker and voicing The Joker.',
  birthDate: '1951-09-25',
  birthPlace: 'Oakland, California, USA',
  occupations: ['Actor', 'Voice Actor'],
  externalLinks: [
    { label: 'IMDb', url: 'https://www.imdb.com/name/nm0000434' },
    { label: 'AniList', url: 'https://anilist.co/staff/95335' },
  ],
  knownFor: [],
  credits: [
    {
      id: 'omdb:tt0076759:acting',
      uri: 'omdb:tt0076759',
      title: 'Star Wars: Episode IV - A New Hope',
      cover: 'https://m.media-amazon.com/sw4.jpg',
      year: 1977,
      startDate: '1977-05-25',
      kind: 'movie',
      department: 'acting',
      characters: ['Luke Skywalker'],
      averageScore: 86,
    },
    {
      id: 'omdb:tt0103359:voice',
      uri: 'omdb:tt0103359',
      title: 'Batman: The Animated Series',
      year: 1992,
      startDate: '1992-09-05',
      kind: 'series',
      department: 'voice',
      characters: ['The Joker'],
      averageScore: 90,
    },
    {
      id: 'anilist:513:voice',
      uri: 'anilist:513',
      title: 'Castle in the Sky',
      year: 1986,
      startDate: '1986-08-02',
      kind: 'anime',
      department: 'voice',
      characters: ['Muska'],
      characterImage: 'https://s4.anilist.co/muska.png',
      averageScore: 80,
    },
  ],
  hasMore: true,
  cursors: { imdbId: 'nm0000434', imdbAfter: 'next-page' },
}

const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })

const openPerson = async (path: string) => {
  vi.stubGlobal('location', { pathname: path, search: '' })
  const { hook, searchHook, history } = memoryLocation({ path, record: true })
  const host = mount(withIntl(
    <Router hook={hook} searchHook={searchHook}>
      <Route path={getRouterRoutePath(AppRoute.PERSON)} component={PersonPage}/>
    </Router>,
  ))
  hosts.push(host)
  await flush()
  return { host, history: history! }
}

describe('PersonPage', () => {
  test('renders profile, bio, facts, links, tabs, search/sort, and loads more credits', async () => {
    workerMock.fetchPerson.mockResolvedValueOnce(PROFILE)
    workerMock.fetchPersonCreditsPage.mockResolvedValueOnce({
      credits: [{
        id: 'omdb:tt0417299:staff',
        uri: 'omdb:tt0417299',
        title: 'Director Test Film',
        year: 2005,
        startDate: '2005-02-21',
        kind: 'movie',
        department: 'staff',
        roles: ['Director'],
      }],
      hasMore: false,
      cursors: {},
    })

    const { host } = await openPerson('/person/imdb:nm0000434/mark-hamill')

    expect(host.querySelector('h1')?.textContent).toBe('Mark Hamill')
    expect(host.querySelector('.bio')?.textContent).toContain('Luke Skywalker')
    expect(host.querySelector('.facts')?.textContent).toContain('Oakland')
    expect([...host.querySelectorAll('.ext-link')].map(el => el.getAttribute('href'))).toEqual([
      'https://www.imdb.com/name/nm0000434',
      'https://anilist.co/staff/95335',
    ])

    const cards = () => [...host.querySelectorAll('.credit-card')]
    expect(cards()).toHaveLength(3)
    expect(cards()[0]?.getAttribute('href')).toBe('/title/ag:(omdb:tt0103359)/batman-the-animated-series')

    // Filter by Anime tab
    const tabs = [...host.querySelectorAll('.tabs .tab')]
    const animeTab = tabs.find(el => el.textContent?.includes('Anime')) as HTMLButtonElement
    act(() => { animeTab.click() })
    expect(cards().map(el => el.getAttribute('href'))).toEqual(['/title/ag:(anilist:513)/castle-in-the-sky'])

    // Return to All tab and filter by search input
    act(() => { (tabs[0] as HTMLButtonElement).click() })
    const search = host.querySelector('[data-person-search]') as HTMLInputElement
    act(() => {
      search.value = 'joker'
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(cards()).toHaveLength(1)

    act(() => {
      search.value = ''
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })

    // Load more credits
    const loadMore = host.querySelector('.load-more') as HTMLButtonElement
    expect(loadMore).not.toBeNull()
    await act(async () => { loadMore.click(); await new Promise(resolve => setTimeout(resolve, 10)) })
    expect(cards()).toHaveLength(4)
    expect(host.querySelector('.load-more')).toBeNull()
    expect(host.querySelector('.tabs')?.textContent).toContain('Staff')
  })

  test('renders NotFound when profile returns null', async () => {
    workerMock.fetchPerson.mockResolvedValueOnce(null)
    const { host } = await openPerson('/person/imdb:nm9999999')
    expect(host.textContent).toContain('404 No page found')
  })

  test('does not re-fetch or wipe credits when canonical rewrite updates route uri', async () => {
    const resolved: PersonProfile = {
      ...PROFILE,
      uri: 'imdb:nm0000434',
      externalLinks: [{ label: 'IMDb', url: 'https://www.imdb.com/name/nm0000434' }, { label: 'TVmaze', url: 'https://www.tvmaze.com/people/1' }],
    }
    workerMock.fetchPerson.mockResolvedValue(resolved)

    const { host, history } = await openPerson('/person/tvmaze:1/mark-hamill')
    expect(workerMock.fetchPerson).toHaveBeenCalledTimes(1)
    expect(history.at(-1)).toBe('/person/imdb:nm0000434/mark-hamill')
    expect(host.querySelector('h1')?.textContent).toBe('Mark Hamill')
    expect(host.querySelectorAll('.credit-card')).toHaveLength(3)
  })

  test('ignores stale Load more response after navigating to another person', async () => {
    let resolvePage!: (value: { credits: PersonProfile['credits'], hasMore: boolean, cursors: PersonProfile['cursors'] }) => void
    workerMock.fetchPerson
      .mockResolvedValueOnce(PROFILE)
      .mockResolvedValueOnce({
        ...PROFILE,
        uri: 'anilist:100',
        name: 'Other Actor',
        credits: [{
          id: 'anilist:200:voice',
          uri: 'anilist:200',
          title: 'Other Anime',
          year: 2024,
          startDate: '2024-01-01',
          kind: 'anime',
          department: 'voice',
        }],
        hasMore: false,
        cursors: {},
      })
    workerMock.fetchPersonCreditsPage.mockReturnValueOnce(new Promise(resolve => { resolvePage = resolve }))

    vi.stubGlobal('location', { pathname: '/person/imdb:nm0000434/mark-hamill', search: '' })
    const { hook, searchHook, navigate } = memoryLocation({ path: '/person/imdb:nm0000434/mark-hamill' })
    const host = mount(withIntl(
      <Router hook={hook} searchHook={searchHook}>
        <Route path={getRouterRoutePath(AppRoute.PERSON)} component={PersonPage}/>
      </Router>,
    ))
    hosts.push(host)
    await flush()

    const loadMore = host.querySelector('.load-more') as HTMLButtonElement
    loadMore.click()

    await act(async () => {
      navigate('/person/anilist:100/other-actor')
      await new Promise(resolve => setTimeout(resolve, 10))
    })

    await act(async () => {
      resolvePage({
        credits: [{
          id: 'omdb:tt999:acting',
          uri: 'omdb:tt999',
          title: 'Stale Movie',
          kind: 'movie',
          department: 'acting',
        }],
        hasMore: false,
        cursors: {},
      })
      await new Promise(resolve => setTimeout(resolve, 10))
    })

    expect(host.querySelector('h1')?.textContent).toBe('Other Actor')
    expect([...host.querySelectorAll('.credit-card .title')].map(el => el.textContent)).toEqual(['Other Anime'])
  })
})
