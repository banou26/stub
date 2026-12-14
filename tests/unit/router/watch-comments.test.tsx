// FIRST: ../components/dom installs the document @emotion/react reads at module scope.
import { button, mount, unmount, withIntl } from '../components/dom'

import type { WatchTarget } from '../../../src/comments/watch'

import { render } from 'preact'
import { useState } from 'preact/hooks'
import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vite-plus/test'

const requests = vi.hoisted(() => ({ direct: vi.fn<typeof fetch>(), relay: vi.fn<typeof fetch>() }))
vi.mock('../../../src/worker/browser-fetch', () => ({ browserFetch: requests.direct }))
vi.mock('../../../src/utils/fetch', () => ({ fetch: requests.relay }))
vi.mock('lucide-react', () => ({
  ChevronDown: () => null, EyeOff: () => null, MessageCircle: () => null, RotateCw: () => null, ThumbsDown: () => null, ThumbsUp: () => null,
}))

const { EpisodeTabs, FilmComments, useWatchComments } = await import('../../../src/router/watch/comments')

const story = { uri: 'ag:(anilist:42)', episode: 2, film: false }
const movie = { uri: 'ag:(tmdb:movie-17)', film: true }
const noTrakt = ['trakt']
const all: string[] = []
let host: HTMLElement
const Episodes = () => {
  const [page, go] = useState(1)
  return <button type="button" onClick={() => go(page + 1)}>Page {page}</button>
}
const Column = ({ target, disabled }: { target: WatchTarget, disabled: string[] }) => {
  const comments = useWatchComments(target, disabled)
  return target.film ? <FilmComments comments={comments}/> : <EpisodeTabs comments={comments}><Episodes/></EpisodeTabs>
}
const show = (target: WatchTarget, disabled = all) => {
  const node = withIntl(<Column target={target} disabled={disabled}/>)
  if (host?.isConnected) act(() => render(node, host))
  else host = mount(node)
}
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
const click = (label: string) => act(() => button(host, label)!.click())
const panel = (tab: string) => document.getElementById(button(host, tab)!.getAttribute('aria-controls')!)!
const threads = () => Response.json({ data: { Page: { pageInfo: { hasNextPage: false }, threads: [
  { id: 77, title: 'Episode 2 Discussion', categories: [{ id: 5 }], mediaCategories: [{ id: 42 }] },
] } } })
const comments = () => Response.json({ data: { Page: { pageInfo: { hasNextPage: false }, threadComments: [
  { id: 5, threadId: 77, comment: '~!Made spoiler!~', user: { name: 'Test name' }, likeCount: 3, createdAt: 1_750_000_000 },
] } } })

afterEach(() => {
  if (host?.isConnected) unmount(host)
  requests.direct.mockReset()
  expect(requests.relay).not.toHaveBeenCalled()
})

test('arrows move focus without opening a discussion or sending a request', () => {
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  try {
    show(story)
    const episodes = button(host, 'Episodes')!
    const comments = button(host, 'Comments')!
    expect([episodes, comments].map(element => [element.getAttribute('role'), element.getAttribute('aria-selected')]))
      .toEqual([['tab', 'true'], ['tab', 'false']])
    for (const [key, from, to] of [
      ['ArrowRight', episodes, comments], ['ArrowLeft', comments, episodes], ['End', episodes, comments], ['Home', comments, episodes],
    ] as const) {
      const event = Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), { key })
      act(() => { from.dispatchEvent(event) })
      expect(event.defaultPrevented, key).toBe(true)
      expect(focus.mock.instances.at(-1), key).toBe(to)
    }
    expect(panel('Episodes').hidden).toBe(false)
    expect(panel('Comments').hidden).toBe(true)
    expect(requests.direct).not.toHaveBeenCalled()
  } finally {
    focus.mockRestore()
  }
})

test('opening an episode discussion preserves the list page, reads only on demand, and keeps reveals across tab changes', async () => {
  requests.direct.mockResolvedValueOnce(threads()).mockResolvedValueOnce(comments())
  show(story, noTrakt)
  click('Page 1')
  expect(requests.direct).not.toHaveBeenCalled()
  click('Comments')
  expect(panel('Episodes').hidden).toBe(true)
  expect(panel('Comments').hidden).toBe(false)
  expect(panel('Comments').textContent).toContain('Loading...')
  await flush()
  expect(requests.direct).toHaveBeenCalledTimes(2)
  expect(requests.direct.mock.calls[0]![0]).toBe('https://graphql.anilist.co/')
  expect(host.querySelector('.edition')?.textContent).toBe('AniList')
  expect(host.textContent).not.toContain('Made spoiler')
  click('Spoiler')
  expect(host.textContent).toContain('Made spoiler')
  expect(host.textContent).not.toContain('Dislikes')
  click('Episodes')
  expect(panel('Episodes').hidden).toBe(false)
  expect(panel('Comments').hidden).toBe(true)
  expect(button(host, 'Page 2')).toBeDefined()
  click('Comments')
  expect(host.textContent).toContain('Made spoiler')
  expect(requests.direct).toHaveBeenCalledTimes(2)
  show({ ...story, episode: 3 }, noTrakt)
  expect(panel('Episodes').hidden).toBe(false)
  expect(host.textContent).not.toContain('Made spoiler')
  expect(requests.direct).toHaveBeenCalledTimes(2)
})

test('changing the title during a pending discussion cancels the old request and requires a new press', async () => {
  const held = Promise.withResolvers<Response>()
  requests.direct.mockReturnValueOnce(held.promise)
  show(story, noTrakt)
  click('Comments')
  await flush()
  const stop = requests.direct.mock.calls[0]![1]!.signal!
  show({ ...story, uri: 'ag:(anilist:55)' }, noTrakt)
  expect(stop.aborted).toBe(true)
  expect(panel('Episodes').hidden).toBe(false)
  held.resolve(threads())
  await flush()
  expect(requests.direct).toHaveBeenCalledTimes(1)
  expect(host.querySelector('.comment')).toBeNull()
})

test('a late unrelated handle or a fresh settings answer does not close or reload the same discussion', async () => {
  requests.direct.mockResolvedValueOnce(threads()).mockResolvedValueOnce(comments())
  show(story, noTrakt)
  click('Comments')
  await flush()
  expect(button(host, 'Spoiler')).toBeDefined()
  show({ ...story, uri: 'ag:(anilist:42,tvdb:22)' }, [...noTrakt])
  await flush()
  expect(panel('Comments').hidden).toBe(false)
  expect(button(host, 'Spoiler')).toBeDefined()
  expect(requests.direct).toHaveBeenCalledTimes(2)
  show(story, ['trakt', 'anilist'])
  expect(host.querySelector('[data-watch-comments]')).toBeNull()
  expect(button(host, 'Spoiler')).toBeUndefined()
})

test('a film has a Comments disclosure instead of episode tabs, which closes and reopens on the same answer', async () => {
  requests.direct.mockResolvedValueOnce(Response.json([{ type: 'movie', movie: { ids: { trakt: 12, tmdb: 17 } } }]))
    .mockResolvedValueOnce(Response.json([{
      id: 9, parent_id: null, comment: 'Synthetic film note', created_at: '2026-09-02T01:02:03Z', likes: 1, replies: 0,
      spoiler: false, user: { username: 'Test viewer' },
    }]))
  show(movie)
  expect(host.querySelector('[data-episodes], [role="tablist"]')).toBeNull()
  expect(button(host, 'Comments')?.getAttribute('aria-expanded')).toBe('false')
  expect(requests.direct).not.toHaveBeenCalled()
  click('Comments')
  await flush()
  expect(button(host, 'Comments')?.getAttribute('aria-expanded')).toBe('true')
  expect(panel('Comments').textContent).toContain('Synthetic film note')
  expect(host.querySelector('.edition')?.textContent).toBe('Trakt')
  expect(host.textContent).not.toContain('Dislikes')
  expect(requests.direct.mock.calls[1]![0]).toContain('/movies/12/comments/newest')
  click('Comments')
  expect(panel('Comments').hidden).toBe(true)
  click('Comments')
  expect(panel('Comments').textContent).toContain('Synthetic film note')
  expect(requests.direct).toHaveBeenCalledTimes(2)
})

test('unresolved, unsupported and disabled sources expose no discussion entry', () => {
  for (const target of [{ ...story, uri: '' }, { ...story, episode: null }, { ...story, uri: 'ag:(nf:52)' }]) {
    show(target)
    expect(button(host, 'Comments')).toBeUndefined()
    expect(host.querySelector('[data-episodes] h2')?.textContent).toBe('Episodes')
  }
  show(story, ['trakt', 'anilist'])
  expect(button(host, 'Comments')).toBeUndefined()
  show(movie, noTrakt)
  expect(host.textContent).toBe('')
  expect(requests.direct).not.toHaveBeenCalled()
})
