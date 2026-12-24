import './components/dom'

import type { Widget, WidgetContext } from '@banou/social'
import type { VisiblePost } from '../../src/widget-recent/posts'

import { act } from 'preact/test-utils'
import { expect, test, vi } from 'vite-plus/test'

import { recentTitles } from '../../src/widget-recent/posts'

const first: VisiblePost = {
  at: Date.UTC(2026, 11, 11), kind: 'watched', detail: 'Episode 3', title: 'Show',
  link: 'https://anime.fkn.app/title/ag:(anilist:15)/show', image: 'https://s4.anilist.co/show.jpg',
}
const book: VisiblePost = {
  ...first, at: first.at + 1_000, kind: 'read', detail: 'Chapter 8', title: 'A Book',
  link: 'https://stub.fkn.app/title/ag:(malmanga:15)/book',
}

test('the newest visible update wins across the Stub sites, even with identical titles', () => {
  const done: VisiblePost = { ...first, link: 'https://stub.fkn.app/title/ag:(anilist:15)', at: first.at + 4_000, kind: 'completed' }
  for (const posts of [[done, first], [first, done]]) {
    const result = recentTitles([...posts, { ...book, title: first.title }])
    expect(result).toMatchObject([
      { title: 'Show', medium: 'watched', completed: true, at: done.at },
      { title: 'Show', medium: 'read', completed: false, at: book.at },
    ])
  }
  expect(recentTitles([done])[0]?.medium).toBeUndefined()
})

test('unknown addresses, empty posts and ratings cannot introduce a link or activity', () => {
  const bad = [
    'https://example.org/title/ag:(anilist:1)', 'https://stub.fkn.app.evil.test/title/ag:(anilist:1)',
    'https://lex@stub.fkn.app/title/ag:(anilist:1)', 'javascript:alert(1)', 'https://anime.fkn.app/account',
  ]
  expect(recentTitles([...bad.map(link => ({ ...first, link })), { ...first, at: NaN }, { ...book, title: '' },
    { ...first, kind: 'rated' }, { ...book, kind: 'started' }])).toEqual([])
  expect(recentTitles(undefined)).toEqual([])
  expect(recentTitles([{ ...first, link: first.link + '?plugins=https:example.org', image: 'https://unknown.example/track' }]))
    .toMatchObject([{ link: 'https://stub.fkn.app/title/ag:(anilist:15)', image: undefined }])
})

test('the widget reads only host-supplied posts, drops withdrawn titles and opens a clean Stub link on a click', async () => {
  const { start } = await import('../../src/widget-recent/start')
  vi.stubGlobal('addEventListener', vi.fn())
  vi.stubGlobal('removeEventListener', vi.fn())
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const open = vi.fn(async () => true)
  const save = vi.fn()
  let update!: (view: WidgetContext & { posts?: readonly VisiblePost[] }) => void
  const host: Widget = {
    watch: async fn => { update = fn }, resize: async height => height, open, save, closed: new Promise(() => {}),
  }
  const simulate = (posts: VisiblePost[] = [], editing = false) => act(() => update({
    name: 'mika', theme: {} as WidgetContext['theme'], editing, data: { posts: [first] },
    posts: posts.map(post => ({ ...post, friends: false })),
  }))
  const dispose = start(host)
  const titles = () => [...document.querySelectorAll('[data-recent] a')].map(el => el.getAttribute('title'))
  try {
    simulate()
    expect(titles()).toEqual([])
    simulate([first, book])
    expect(titles()).toEqual(['A Book', 'Show'])
    expect(open).not.toHaveBeenCalled()
    act(() => document.querySelector<HTMLButtonElement>('[data-filter="read"]')!.click())
    expect(titles()).toEqual(['A Book'])
    act(() => document.querySelector<HTMLAnchorElement>('[data-recent] a')!.click())
    expect(open).toHaveBeenCalledWith('https://stub.fkn.app/title/ag:(malmanga:15)')
    simulate([first])
    expect(titles()).toEqual(['Show'])
    expect(document.body.textContent).not.toContain('A Book')
    simulate([])
    expect(document.querySelector('[data-recent]')).toBeNull()
    expect(document.querySelector('[data-recent] img')).toBeNull()
    expect(save).not.toHaveBeenCalled()
  } finally {
    dispose()
    vi.unstubAllGlobals()
  }
  simulate([book])
  expect(titles()).toEqual([])
})
