// FIRST: ./dom installs the document the component mounts in.
import { mount, unmount } from './dom'

// The component that applies src/router/scroll-reset.ts to the page, hearing wouter's events and the browser's, with
// frames that run only when a test says so, so the time between a reset scheduled and its frame is real.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import ScrollReset from '../../../src/components/scroll-reset'
import { cancelReset, resetPending } from '../../../src/router/scroll-reset'

const READ_312 = '/read/ag:(anilist:119257)/webtoon:en.2154-314'
const READ_313 = '/read/ag:(anilist:119257)/webtoon:en.2154-315'

const events = new EventTarget()
const frames = new Map<number, FrameRequestCallback>()
let next = 1
const scrolls: unknown[] = []
const address = { pathname: READ_312, search: '' }
/** The page at `pathname`, as a push of wouter's or the browser's Back leaves it, with the event that tells it. */
const go = (pathname: string, event: 'pushState' | 'replaceState' | 'popstate') => {
  address.pathname = pathname
  events.dispatchEvent(new Event(event))
}
const frame = () => {
  const due = [...frames.values()]
  frames.clear()
  for (const callback of due) callback(0)
}

let host: HTMLElement
beforeEach(() => {
  address.pathname = READ_312
  scrolls.length = 0
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events))
  vi.stubGlobal('removeEventListener', events.removeEventListener.bind(events))
  vi.stubGlobal('location', address)
  vi.stubGlobal('history', { state: null })
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(next, callback); return next++ })
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => { frames.delete(handle) })
  Object.defineProperty(window, 'scrollTo', { value: (options: unknown) => { scrolls.push(options) }, configurable: true, writable: true })
  host = mount(<ScrollReset/>)
})
afterEach(() => {
  unmount(host)
  cancelReset()
  frames.clear()
  delete (window as { scrollTo?: unknown }).scrollTo
  vi.unstubAllGlobals()
})

test('a push to the next chapter takes the page to its top on the next frame', () => {
  go(READ_313, 'pushState')
  expect(scrolls).toEqual([])
  frame()
  expect(scrolls).toEqual([{ top: 0, left: 0, behavior: 'instant' }])
})

// Mutation: leave the push's reset pending through the pop, and its frame takes the chapter Back reached to its top.
test('Back before that frame drops its reset, so the chapter Back reaches stays where it was put', () => {
  go(READ_313, 'pushState')
  expect(resetPending(), 'the control: the push left its reset').toBe(true)
  go(READ_312, 'popstate')
  frame()
  expect(scrolls).toEqual([])
  expect(resetPending()).toBe(false)
})

test('a same-page replace after the push, the address\'s bookkeeping, still leaves the push its reset', () => {
  go(READ_313, 'pushState')
  go(READ_313, 'replaceState')
  frame()
  expect(scrolls).toEqual([{ top: 0, left: 0, behavior: 'instant' }])
})
