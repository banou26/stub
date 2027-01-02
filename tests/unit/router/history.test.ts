import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { canGoBack, canGoForward, goBack, goForward, observeHistory } from '../../../src/router/history'

const entries = new EventTarget()
const back = vi.fn()
const forward = vi.fn()
const url = new URL('https://stub.test/')
let state: unknown
const visit = (kind: string, to: string, saved?: unknown) => {
  state = saved ?? null
  url.href = new URL(to, url).href
  entries.dispatchEvent(new Event(kind))
  return state
}

let stop: (() => void) | undefined

beforeEach(() => {
  url.href = 'https://stub.test/'
  vi.stubGlobal('location', url)
  vi.stubGlobal('navigation', undefined)
  vi.stubGlobal('addEventListener', entries.addEventListener.bind(entries))
  state = null
  back.mockClear()
  forward.mockClear()
  vi.stubGlobal('history', {
    length: 9, back, forward, get state() { return state },
    replaceState(next: unknown) {
      state = next
      entries.dispatchEvent(new Event('replaceState'))
    },
  })
})

afterEach(() => {
  stop?.()
  vi.unstubAllGlobals()
})

test('only available visits in this window can be traversed, even when frames contributed history entries', () => {
  const nav = { canGoBack: false, canGoForward: true, back: vi.fn(() => ({})), forward: vi.fn(() => ({})) }
  vi.stubGlobal('navigation', nav)
  stop = observeHistory()
  goBack()
  goForward()
  expect(nav.back).not.toHaveBeenCalled()
  expect(nav.forward).toHaveBeenCalledOnce()
  expect(forward).not.toHaveBeenCalled()
  nav.canGoBack = true
  nav.canGoForward = false
  goBack()
  goForward()
  expect(nav.back).toHaveBeenCalledOnce()
  expect(nav.forward).toHaveBeenCalledOnce()
})

test('without the Navigation API, only observed visits count and a new branch drops forward history', () => {
  stop = observeHistory()
  goBack()
  goForward()
  expect(back).not.toHaveBeenCalled()
  expect(forward).not.toHaveBeenCalled()
  const first = visit('replaceState', '/?plugins=1')
  expect(canGoBack()).toBe(false)
  const second = visit('pushState', '/settings')
  const third = visit('hashchange', '/settings#appearance')
  expect(canGoForward()).toBe(false)
  goBack()
  expect(back).toHaveBeenCalledOnce()
  visit('popstate', '/settings', second)
  visit('hashchange', '/settings', second)
  expect(canGoBack()).toBe(true)
  expect(canGoForward()).toBe(true)
  goForward()
  expect(forward).toHaveBeenCalledOnce()
  visit('popstate', '/settings#appearance', third)
  expect(canGoForward()).toBe(false)
  visit('popstate', '/settings', second)
  visit('pushState', '/search?q=x')
  visit('replaceState', '/search?q=xy')
  expect(canGoForward()).toBe(false)
  visit('popstate', '/settings', second)
  visit('popstate', '/?plugins=1', first)
  expect(canGoBack()).toBe(false)
  visit('popstate', '/unknown', { stubVisit: 'another-document' })
  expect(canGoForward()).toBe(false)
  stop?.()
  visit('pushState', '/privacy')
  expect(canGoBack()).toBe(false)
})

test('a repeated fragment is a new visit and both visits keep their own identity', () => {
  url.hash = 'sources'
  stop = observeHistory()
  const first = state
  const language = visit('hashchange', '#language')
  const repeated = visit('hashchange', '#sources')
  expect(canGoBack()).toBe(true)
  expect(canGoForward()).toBe(false)
  visit('popstate', '#language', language)
  expect(canGoBack()).toBe(true)
  expect(canGoForward()).toBe(true)
  visit('popstate', '#sources', repeated)
  expect(canGoForward()).toBe(false)
  visit('popstate', '#sources', first)
  expect(canGoBack()).toBe(false)
  expect(canGoForward()).toBe(true)
})

test('existing preview state is preserved and replace does not insert an extra visit', () => {
  stop = observeHistory()
  const preview = { under: '/search?q=title', top: 402 }
  visit('pushState', '/media/a', preview)
  expect(state).toMatchObject(preview)
  const saved = visit('replaceState', '/media/a/title', preview)
  expect(saved).toMatchObject(preview)
  const next = visit('pushState', '/list')
  visit('popstate', '/media/a/title', saved)
  expect(canGoForward()).toBe(true)
  visit('popstate', '/list', next)
  expect(canGoForward()).toBe(false)
})

test('fallback history also works without secure-context APIs', () => {
  vi.stubGlobal('crypto', {})
  stop = observeHistory()
  const initial = state
  visit('pushState', '/list')
  expect(canGoBack()).toBe(true)
  visit('popstate', '/', initial)
  expect(canGoBack()).toBe(false)
  expect(canGoForward()).toBe(true)
})
