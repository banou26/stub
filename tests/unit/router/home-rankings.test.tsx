import { mount, unmount, withIntl } from '../components/dom'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { beforeEach, afterEach, expect, test, vi } from 'vite-plus/test'
import { memoryStorage } from '../party/fake-room'
import { setSite } from '../../../src/site'
import { setSourceEnabled } from '../../../src/sources/disabled-sources'
import { MediaCategory, type MediaPageInput } from '../../../src/generated/graphql'
import { showAdultTitles } from '../../../src/utils/adult-titles'
import { useHomeRankings } from '../../../src/router/home/rankings'

const fake = vi.hoisted(() => ({
  asked: new Set<string>(),
  answers: {} as Record<string, object[] | undefined>,
  operationGenre: undefined as string | undefined,
  retry: vi.fn(),
}))
vi.mock('urql', () => ({
  useSubscription: ({ variables: { input }, pause }: { variables: { input: MediaPageInput }, pause: boolean }) => {
    if (pause) return [{}, fake.retry]
    const genre = input.genres?.[0]
    const key = genre ?? input.animeShelf!
    fake.asked.add(key)
    const variables = { input: genre && fake.operationGenre ? { ...input, genres: [fake.operationGenre] } : input }
    return [{ data: { mediaPage: { nodes: fake.answers[key] } }, operation: { variables } }, fake.retry]
  },
}))
vi.mock('../../../src/router/home/media-section', () => ({
  default: ({ mediaNodes, name, controls, retry, titleTo, empty }: {
    name: string, mediaNodes: { uri: string }[], controls?: React.ReactNode, retry?: () => void, titleTo?: string, empty?: string
  }) => <div data-rank={name} data-to={titleTo}>{controls}
    {mediaNodes.map(item => <span>{item.uri}</span>)}
    {!mediaNodes.length && (empty || (retry && <button onClick={retry}/>))}
  </div>,
}))
vi.mock('../../../src/router/home/ranked-section', async () => import('../../../src/router/home/media-section'))

const card = (uri: string) => ({ uri, titles: [{ title: uri }], covers: [{ url: 'https://s4.anilist.co/poster.jpg' }], isAdult: false })
let host: HTMLElement
let near: (visible: boolean) => void
const Rendered = ({ category }: { category: MediaCategory | 'BOOKS' | null }) => {
  const { shelves, cards } = useHomeRankings({ category, shown: [card('ag:(mal:30,anilist:3)')] })
  return <div data-posters={cards.map(item => item.uri).join('|')}>{shelves}</div>
}
const draw = (category: MediaCategory | 'BOOKS' | null = null) => act(() => {
  render(withIntl(<Rendered category={category}/>), host)
})
const arrive = () => act(() => near(true))
const cards = (name: string) => [...host.querySelectorAll('[data-rank=' + name + '] span')].map(node => node.textContent)
beforeEach(() => {
  host = mount(null)
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('IntersectionObserver', class {
    constructor(report: (entries: { isIntersecting: boolean }[]) => void) {
      near = visible => report([{ isIntersecting: visible }])
    }
    observe() {}
    disconnect() {}
  })
  fake.asked.clear()
  fake.operationGenre = undefined
  fake.retry.mockReset()
  fake.answers = {
    TRENDING: [card('mal:30'), card('ag:(anilist:2,mal:20)'), card('anilist:2'), { ...card('anilist:6'), isAdult: true }],
    POPULAR: [card('mal:20'), card('anilist:4'), card('anilist:1')],
    Action: [card('anilist:1'), card('anilist:5')],
  }
})
afterEach(() => {
  unmount(host)
  setSite('stub')
  vi.unstubAllGlobals()
})

test('the new rows wait until approached, retain catalogue order and remove duplicates by any known ID', () => {
  draw()
  act(() => near(false))
  expect(fake.asked.size).toBe(0)
  arrive()
  expect([...fake.asked]).toEqual(['TRENDING', 'POPULAR', 'Action'])
  expect(cards('trending-anime')).toEqual(['ag:(anilist:2,mal:20)'])
  expect(cards('popular-anime')).toEqual(['anilist:4', 'anilist:1'])
  expect(cards('anime-genre')).toEqual(['anilist:5'])
  expect(host.firstElementChild?.getAttribute('data-posters')).toBe('ag:(anilist:2,mal:20)|anilist:4|anilist:1|anilist:5')
  expect(host.querySelector('[data-rank=anime-genre]')?.getAttribute('data-to')).toBe('/search?category=ANIME&genre=Action')
})

test('a rating merged after the source answered follows the same visibility choice as search', () => {
  draw()
  arrive()
  expect(cards('trending-anime')).not.toContain('anilist:6')
  act(() => showAdultTitles.set(true))
  expect(cards('trending-anime')).toContain('anilist:6')
  act(() => showAdultTitles.set(false))
  expect(cards('trending-anime')).not.toContain('anilist:6')
})

test('an empty ranking cannot take another down and a changed genre rejects stale answers', () => {
  fake.answers.TRENDING = undefined
  draw()
  arrive()
  expect(cards('popular-anime')).toEqual(['mal:20', 'anilist:4', 'anilist:1'])
  fake.operationGenre = 'Action'
  fake.answers.Comedy = fake.answers.Action
  const select = host.querySelector('select')!
  act(() => {
    Object.defineProperty(select, 'value', { value: 'Comedy', configurable: true })
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(fake.asked.has('Comedy')).toBe(true)
  expect(cards('anime-genre')).toEqual([])
  fake.operationGenre = undefined
  fake.answers.Comedy = [card('anilist:8')]
  draw()
  expect(cards('anime-genre')).toEqual(['anilist:8'])
})

test('only All and Anime on sites using AniList ask for the rankings and a source change retires them', () => {
  for (const category of [MediaCategory.Movie, MediaCategory.Series, 'BOOKS'] as const) draw(category)
  setSite('movie')
  draw()
  setSite('series')
  draw()
  setSite('anime')
  setSourceEnabled('anilist', false)
  draw()
  expect(fake.asked.size).toBe(0)
  act(() => setSourceEnabled('anilist', true))
  draw(MediaCategory.Anime)
  arrive()
  expect(cards('anime-genre')).toEqual(['anilist:5'])
  act(() => setSourceEnabled('anilist', false))
  expect(host.querySelector('[data-rank]')).toBeNull()
})

test('a successful genre page already shown in earlier rows keeps the picker without offering a failed retry', () => {
  fake.answers.Action = [card('mal:30'), card('mal:20'), card('anilist:1')]
  draw()
  arrive()
  const genre = host.querySelector('[data-rank=anime-genre]')!
  expect(genre.querySelector('select')).not.toBeNull()
  expect(genre.querySelector('button')).toBeNull()
  expect(genre.textContent).toContain('Try another genre')
})
