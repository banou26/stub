// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from '../components/dom'

import { afterEach, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

// HOR-1064 (a My list page), drawn from the lists the worker joins, with urql faked as one answer and a record of
// every save the page sends.

const urql = vi.hoisted(() => ({
  data: undefined as unknown,
  books: undefined as unknown,
  asked: [] as string[],
  saves: [] as { trackers: string[], entry: Record<string, unknown>, medium?: string, type?: string | null, episodeCount?: number | null, countryOfOrigin?: string, volumeCount?: number | null }[],
  answer: { outcome: 'SAVED' } as { outcome: string },
  reply: undefined as undefined | ((trackers: string[]) => unknown[]),
  rerender: new Set<() => void>(),
}))
vi.mock('urql', async () => {
  const { useEffect, useState } = await import('preact/hooks')
  return {
    useSubscription: ({ variables, pause }: { variables?: { medium?: string }, pause?: boolean }) => {
      const [, setRenders] = useState(0)
      useEffect(() => {
        const render = () => setRenders(count => count + 1)
        urql.rerender.add(render)
        return () => { urql.rerender.delete(render) }
      }, [])
      if (pause) return [{}]
      urql.asked.push(variables?.medium ?? 'VIDEO')
      return [{ data: variables?.medium === 'BOOK' ? urql.books : urql.data }]
    },
    useMutation: () => [{}, async ({ input }: { input: { trackers: string[], entry: Record<string, unknown>, medium?: string, type?: string | null, episodeCount?: number | null, countryOfOrigin?: string, volumeCount?: number | null } }) => {
      urql.saves.push({ trackers: input.trackers, entry: input.entry, ...input.medium ? { medium: input.medium, type: input.type, episodeCount: input.episodeCount } : {}, ...input.countryOfOrigin ? { countryOfOrigin: input.countryOfOrigin } : {}, ...input.volumeCount ? { volumeCount: input.volumeCount } : {} })
      return { data: { saveListEntry: urql.reply?.(input.trackers) ?? input.trackers.map(tracker => ({ tracker, ...urql.answer })) } }
    }],
  }
})
vi.mock('lucide-react', () => Object.fromEntries(
  ['Check', 'ChevronDown', 'ChevronLeft', 'ChevronRight', 'Grid2x2', 'Grid3x2', 'LayoutList', 'Plus', 'Search', 'Star'].map(name => [name, () => null]),
))

const { default: List } = await import('../../../src/router/list')
const { setSite, site } = await import('../../../src/site')

const tracker = (id: string, name: string) => ({ id, name, icon: null, color: null, canWrite: true, statuses: null, scoreScale: 'POINT_100', canClearScore: null })
const answer = (id: string, name: string, entry: Record<string, unknown>) =>
  ({ _id: `answer:${id}`, state: 'LISTED', candidates: [], episodeCount: 12, tracker: tracker(id, name), entry: { _id: `${id}:1`, status: 'WATCHING', score: null, episodeCount: 12, updatedAt: null, ...entry } })
const row = (uri: string, title: string, status: string, progress: number, answers: unknown[], disagreements: string[] = []) => ({
  _id: `row:${uri}`,
  uri,
  episodeCount: 12,
  mediaStatus: 'FINISHED',
  type: 'TV',
  nextAiringEpisode: null,
  disagreements,
  summary: { _id: `summary:${uri}`, status, progress, score: 85, episodeCount: 12, updatedAt: '2026-10-01T00:00:00.000Z', title, cover: null },
  answers,
})

const FRIEREN = row('anilist:154587', 'Frieren', 'WATCHING', 5, [
  answer('anilist', 'AniList', { progress: 5 }),
  answer('mal', 'MyAnimeList', { progress: 4 }),
], ['PROGRESS'])
const BEBOP = row('anilist:1', 'Cowboy Bebop', 'COMPLETED', 12, [answer('mal', 'MyAnimeList', { status: 'COMPLETED', progress: 12 })])

const listsOf = (id: string, lists: { state: string, name: string }[], rows: unknown[]) =>
  ({ viewerLists: { _id: id, lists: lists.map(({ state, name }) => ({ _id: `list:${id}:${name}`, state, tracker: { id: name, name } })), rows } })

const show = (lists: { state: string, name: string }[] = [{ state: 'LISTED', name: 'AniList' }], rows: unknown[] = [FRIEREN, BEBOP], books: unknown[] = [], bookLists = lists) => {
  urql.data = listsOf('viewerLists', lists, rows)
  urql.books = listsOf('book:viewerLists', bookLists, books)
  const location = memoryLocation({ path: '/list' })
  const host = mount(withIntl(<Router hook={location.hook} searchHook={location.searchHook}><List/></Router>))
  hosts.push(host)
  return host
}

const hosts: HTMLElement[] = []
const stub = site
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  setSite(stub)
  urql.asked.length = 0
  urql.saves.length = 0
  urql.answer = { outcome: 'SAVED' }
  urql.reply = undefined
})

const titles = (host: HTMLElement) => [...host.querySelectorAll('.item .title')].map(title => title.textContent)
const tabs = (host: HTMLElement) => [...host.querySelectorAll('.tab')].map(tab => tab.textContent)
const click = (element: Element | null | undefined) => act(() => { (element as HTMLElement).click() })
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })

test('opens on Watching, every tab saying how many it holds, and All shows the whole list', () => {
  const host = show()
  expect(host.querySelector('h1.heading')?.textContent).toBe('My list')
  expect(tabs(host)).toEqual(['Watching1', 'Plan to watch0', 'Completed1', 'Paused0', 'Dropped0', 'All2'])
  expect(titles(host)).toEqual(['Frieren'])
  click([...host.querySelectorAll('.tab')].at(-1))
  expect(titles(host), 'updated alike, so by title').toEqual(['Cowboy Bebop', 'Frieren'])
})

test('an item shows how far, its score and format, and a mark naming each tracker where they differ', () => {
  const host = show()
  const item = host.querySelector('.item')!
  expect(item.querySelector('.progress')?.textContent).toBe('5/ 12')
  expect(item.querySelector('.score')?.textContent).toBe('8.5')
  expect(item.querySelector('.title')?.getAttribute('href')).toBe('/media/anilist:154587/frieren')
  expect(item.querySelector('.differs')?.getAttribute('title')).toBe('AniList Episode 5, MyAnimeList Episode 4')
})

test('a film draws no progress over its count, no bar and no +, and a one-episode special keeps all three', () => {
  const one = (uri: string, title: string, type: string) => {
    const base = row(uri, title, 'WATCHING', 0, [answer('stub', 'Stub', { progress: 0, episodeCount: 1 })])
    return { ...base, episodeCount: 1, type, summary: { ...base.summary, episodeCount: 1 } }
  }
  const host = show(undefined, [one('anilist:1', 'A film', 'MOVIE'), one('anilist:2', 'A special', 'SPECIAL')])
  const drawn = (title: string) => {
    const item = [...host.querySelectorAll('.item')].find(item => item.querySelector('.title')?.textContent === title)!
    return [...item.querySelectorAll('.facts > *, .bar')].map(part => part.className || part.textContent)
  }
  expect(drawn('A film')).toEqual(['score', 'Movie'])
  expect(drawn('A special')).toEqual(['progress', 'score', 'Special', 'more', 'bar'])
})

test('the mark says none of a tracker that holds no value of a field the others differ on, a line per field', () => {
  const host = show(undefined, [row('anilist:154587', 'Frieren', 'WATCHING', 5, [
    answer('anilist', 'AniList', { progress: 5, score: 80 }),
    answer('mal', 'MyAnimeList', { progress: 4, score: 60 }),
    answer('stub', 'Stub', { progress: null }),
  ], ['PROGRESS', 'SCORE'])])
  expect(host.querySelector('.differs')?.getAttribute('title')).toBe('AniList Episode 5, MyAnimeList Episode 4, Stub none\nAniList 8 / 10, MyAnimeList 6 / 10, Stub none')
})

test('the + sends one more episode to every tracker holding it at once, and shows it before they answer', async () => {
  const host = show()
  const more = host.querySelector<HTMLButtonElement>('.item .more')!
  expect(more.getAttribute('aria-label')).toBe('One episode more')
  click(more)
  expect(host.querySelector('.item .progress')?.textContent).toBe('6/ 12')
  expect(more.disabled, 'one save at a time').toBe(true)
  await settle()
  expect(urql.saves).toEqual([{ trackers: ['anilist', 'mal'], entry: { progress: 6 } }])
})

test('a tracker that did not take the + says so, and the item goes back to what the lists hold', async () => {
  urql.answer = { outcome: 'FAILED' }
  const host = show()
  click(host.querySelector('.item .more'))
  await settle()
  expect([...host.querySelectorAll('.missed')].map(line => line.textContent)).toEqual(['AniList did not save: failed', 'MyAnimeList did not save: failed'])
  expect(host.querySelector('.item .progress')?.textContent).toBe('5/ 12')
})

test("a tracker's own words for why it did not take the + are what the item says", async () => {
  urql.reply = () => [
    { tracker: 'anilist', outcome: 'FAILED', error: 'AniList asked stub to wait until 14:05' },
    { tracker: 'mal', outcome: 'SAVED', error: null },
  ]
  const host = show()
  click(host.querySelector('.item .more'))
  await settle()
  expect([...host.querySelectorAll('.missed')].map(line => line.textContent)).toEqual(['AniList did not save: AniList asked stub to wait until 14:05'])
})

test('a + that reached no tracker says so of every tracker it went to', async () => {
  urql.reply = () => [{ tracker: '', outcome: 'FAILED', error: 'The write did not reach the trackers' }]
  const host = show()
  click(host.querySelector('.item .more'))
  await settle()
  expect([...host.querySelectorAll('.missed')].map(line => line.textContent)).toEqual([
    'AniList did not save: The write did not reach the trackers',
    'MyAnimeList did not save: The write did not reach the trackers',
  ])
})

test('a list that could not be read says so in one line', () => {
  const host = show([{ state: 'LISTED', name: 'AniList' }, { state: 'ERROR', name: 'MyAnimeList' }, { state: 'SIGNED_OUT', name: 'Stub' }])
  expect([...host.querySelectorAll('.unread')].map(line => line.textContent)).toEqual(['Could not read the list on MyAnimeList'])
})

// tracking a book: My list B and a book's card A of the owner's answer of 2026-12-07, books asked of the
// reading lists on stub.fkn.app alone
const book = (uri: string, title: string, type: string, status: string, progress: number, { episodeCount = null, progressVolumes = null }: { episodeCount?: number | null, progressVolumes?: number | null } = {}, answers?: unknown[]) => {
  const base = row(uri, title, status, progress, answers ?? [answer('stub', 'Stub', { status, progress, episodeCount, progressVolumes })])
  return { ...base, _id: `row:book:${uri}`, type, episodeCount, summary: { ...base.summary, episodeCount, progressVolumes } }
}
const CHAINSAW_MAN = book('ag:(anilist:105778)', 'Chainsaw Man', 'MANGA', 'WATCHING', 97, { episodeCount: 232 })
const MUSHOKU = book('ag:(anilist:85470)', 'Mushoku Tensei', 'NOVEL', 'WATCHING', 120, { progressVolumes: 12 })
const LOOK_BACK = book('ag:(anilist:136807)', 'Look Back', 'ONE_SHOT', 'PLANNING', 0, { episodeCount: 1 })
const BOOKS = [CHAINSAW_MAN, MUSHOKU, LOOK_BACK]

const medium = (host: HTMLElement) => [...host.querySelectorAll('.medium button')].map(button => [button.textContent, button.getAttribute('aria-pressed')])
const pick = (host: HTMLElement, name: string) => click([...host.querySelectorAll('.medium button')].find(button => button.firstElementChild?.textContent === name))
const item = (host: HTMLElement, title: string) => [...host.querySelectorAll('.item')].find(item => item.querySelector('.title')?.textContent === title)!
const facts = (host: HTMLElement, title: string) => [...item(host, title).querySelectorAll('.facts > *')].map(part => part.getAttribute('aria-label') ?? part.textContent)

test('with no book on the lists, the page is the one a site listing no book draws, with no medium control', () => {
  const html = show().innerHTML
  expect(urql.asked, 'stub.fkn.app asks the reading lists').toContain('BOOK')
  expect(html).not.toContain('class="medium"')
  expect(hosts[0]!.querySelector('.heading-row')?.firstElementChild?.outerHTML, 'its heading as it was, in no box of its own').toBe('<h1 class="heading">My list</h1>')
  setSite('anime')
  urql.asked.length = 0
  expect(show().innerHTML).toBe(html)
  expect(urql.asked, 'anime.fkn.app never does').not.toContain('BOOK')
  setSite(stub)
  expect(show(undefined, [FRIEREN, BEBOP], [CHAINSAW_MAN]).firstElementChild!.className, 'the look books add is drawn with them alone').not.toBe(hosts[0]!.firstElementChild!.className)
})

test('a list of shows and books lists All, Watch list and Read list with their counts, each with its own tab words', () => {
  const host = show(undefined, [FRIEREN, BEBOP], BOOKS)
  expect(medium(host)).toEqual([['All5', 'true'], ['Watch list2', 'false'], ['Read list3', 'false']])
  expect(host.querySelector('.medium')?.getAttribute('aria-label')).toBe('Category')
  expect(tabs(host)).toEqual(['In progress3', 'Planned1', 'Completed1', 'Paused0', 'Dropped0', 'All5'])
  expect(titles(host)).toEqual(['Chainsaw Man', 'Frieren', 'Mushoku Tensei'])
  pick(host, 'Watch list')
  expect(tabs(host)).toEqual(['Watching1', 'Plan to watch0', 'Completed1', 'Paused0', 'Dropped0', 'All2'])
  expect(titles(host)).toEqual(['Frieren'])
  pick(host, 'Read list')
  expect(tabs(host)).toEqual(['Reading2', 'Plan to read1', 'Completed0', 'Paused0', 'Dropped0', 'All3'])
  expect(titles(host)).toEqual(['Chainsaw Man', 'Mushoku Tensei'])
  click([...host.querySelectorAll('.tab')].at(-1))
  expect(titles(host)).toEqual(['Chainsaw Man', 'Look Back', 'Mushoku Tensei'])
})

test.each([{ other: 'anime', host: 'anime.fkn.app' }, { other: 'movie', host: 'movies.fkn.app' }, { other: 'series', host: 'series.fkn.app' }] as const)('$host never asks the reading lists, so it lists no book and draws no medium control', ({ other }) => {
  setSite(other)
  const host = show(undefined, [FRIEREN, BEBOP], BOOKS)
  expect(urql.asked).not.toContain('BOOK')
  expect(host.querySelector('.medium')).toBeNull()
  click([...host.querySelectorAll('.tab')].at(-1))
  expect(titles(host)).toEqual(['Cowboy Bebop', 'Frieren'])
})

test("a book's card reads its count and its format, and its + adds one of what its row counts, saved as a book", async () => {
  const host = show(undefined, [FRIEREN], BOOKS)
  expect(facts(host, 'Chainsaw Man')).toEqual(['97/ 232', '8.5', 'Manga', 'One chapter more'])
  expect(facts(host, 'Mushoku Tensei'), 'a light novel by its volumes, which nothing counts the total of').toEqual(['12', '8.5', 'Light Novel', 'One volume more'])
  expect(item(host, 'Mushoku Tensei').querySelector('.bar')).toBeNull()
  click(item(host, 'Chainsaw Man').querySelector('.more'))
  click(item(host, 'Mushoku Tensei').querySelector('.more'))
  expect(item(host, 'Chainsaw Man').querySelector('.progress')?.textContent).toBe('98/ 232')
  await settle()
  expect(urql.saves).toEqual([
    { trackers: ['stub'], entry: { progress: 98 }, medium: 'BOOK', type: 'MANGA', episodeCount: 232 },
    { trackers: ['stub'], entry: { progressVolumes: 13 }, medium: 'BOOK', type: 'NOVEL', episodeCount: null },
  ])
})

test('a light novel a list names the volumes of reads them as its total, its + stops at the last, and a save keeps the count', async () => {
  const host = show(undefined, [FRIEREN], [{ ...MUSHOKU, volumeCount: 26 }, { ...book('ag:(anilist:1)', 'Finished', 'NOVEL', 'WATCHING', 0, { progressVolumes: 26 }), volumeCount: 26 }])
  expect(facts(host, 'Mushoku Tensei')).toEqual(['12/ 26', '8.5', 'Light Novel', 'One volume more'])
  expect(item(host, 'Mushoku Tensei').querySelector('.bar')).not.toBeNull()
  expect(facts(host, 'Finished'), 'at its last volume').toEqual(['26/ 26', '8.5', 'Light Novel'])
  click(item(host, 'Mushoku Tensei').querySelector('.more'))
  await settle()
  expect(urql.saves).toEqual([{ trackers: ['stub'], entry: { progressVolumes: 13 }, medium: 'BOOK', type: 'NOVEL', episodeCount: null, volumeCount: 26 }])
})

test("a one-shot's card reads Read where its count would be, and pressed, it is saved Completed", async () => {
  const host = show(undefined, [FRIEREN], BOOKS)
  pick(host, 'Read list')
  click([...host.querySelectorAll('.tab')].at(-1))
  const read = item(host, 'Look Back').querySelector<HTMLButtonElement>('.read')!
  expect(facts(host, 'Look Back')).toEqual(['Read', '8.5', 'One Shot'])
  expect(read.getAttribute('aria-pressed')).toBe('false')
  click(read)
  expect(read.getAttribute('aria-pressed'), 'on from the press').toBe('true')
  await settle()
  expect(urql.saves).toEqual([{ trackers: ['stub'], entry: { progress: 1, status: 'COMPLETED' }, medium: 'BOOK', type: 'ONE_SHOT', episodeCount: 1 }])
})

test("a book's mark reads its trackers' statuses and chapters in a reader's words", () => {
  const differing = book('ag:(anilist:105778)', 'Chainsaw Man', 'MANGA', 'WATCHING', 97, { episodeCount: 232 }, [
    answer('anilist', 'AniList', { status: 'WATCHING', progress: 97 }),
    answer('stub', 'Stub', { status: 'PLANNING', progress: 1 }),
  ])
  const host = show(undefined, [FRIEREN], [{ ...differing, disagreements: ['STATUS', 'PROGRESS'] }])
  expect(item(host, 'Chainsaw Man').querySelector('.differs')?.getAttribute('title')).toBe('AniList Reading, Stub Plan to read\nAniList 97 chapters, Stub 1 chapter')
})

test('a tracker that could read neither its watched list nor its reading one is named once', () => {
  const lists = [{ state: 'LISTED', name: 'Stub' }, { state: 'ERROR', name: 'MyAnimeList' }]
  const host = show(lists, [FRIEREN], BOOKS)
  expect([...host.querySelectorAll('.unread')].map(line => line.textContent)).toEqual(['Could not read the list on MyAnimeList'])
  pick(host, 'Read list')
  expect([...host.querySelectorAll('.unread')].map(line => line.textContent)).toEqual(['Could not read the list on MyAnimeList'])
})

test('a Korean or Chinese comic reads Webtoon on its card, as on its page, and its + saves its country with it', async () => {
  const webtoon = { ...book('ag:(anilist:119257)', 'Omniscient Reader', 'MANGA', 'WATCHING', 12), countryOfOrigin: 'KR' }
  const host = show(undefined, [FRIEREN], [webtoon, { ...CHAINSAW_MAN, countryOfOrigin: 'JP' }])
  expect(facts(host, 'Omniscient Reader')).toEqual(['12', '8.5', 'Webtoon', 'One chapter more'])
  expect(facts(host, 'Chainsaw Man')[2]).toBe('Manga')
  click(item(host, 'Omniscient Reader').querySelector('.more'))
  await settle()
  expect(urql.saves, 'and no chapter count, still coming out, never 0').toEqual([{ trackers: ['stub'], entry: { progress: 13 }, medium: 'BOOK', type: 'MANGA', episodeCount: null, countryOfOrigin: 'KR' }])
})
