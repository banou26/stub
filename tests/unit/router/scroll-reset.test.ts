// Every navigation the app makes, tabled against the rule. A wrong answer here is either a page that
// opens 1,200px down (the report that started this, 2026-09-08) or a modal that yanks the home page to
// the top under itself, and neither errors.
import { afterEach, describe, expect, test, vi } from 'vite-plus/test'

import { askForTop, backFromReader, cancelReset, carryRows, holdAt, isHomeFamily, keepRow, keepRows, resetPending, resetsScroll, returnTop, rowLeft, scheduleReset, scrollToTop, showBox, showRow, takeAskedTop, WINDOW } from '../../../src/router/scroll-reset'
import type { Navigation, NavigationKind } from '../../../src/router/scroll-reset'

const at = (url: string) => {
  const [pathname, search = ''] = url.split('?')
  return { pathname: pathname!, search: search ? `?${search}` : '' }
}

const go = (from: string, to: string, kind: NavigationKind, asked?: boolean): Navigation =>
  ({ from: at(from), to: at(to), kind, ...(asked === undefined ? {} : { asked }) })

const MEDIA = '/media/ag:(anilist:207141,mal:63403)'
const WATCH = '/watch/ag:(anilist:207141)/ag:(anizip:19873-4)'
const LISTING = '/search?genre=Action'
const OVER = { under: LISTING, top: 2243 }

describe('isHomeFamily', () => {
  test('the home page and the modal over it are one page', () => {
    expect(isHomeFamily('/')).toBe(true)
    expect(isHomeFamily(MEDIA)).toBe(true)
    expect(isHomeFamily('/media/a/b')).toBe(true)
  })

  test('every other page is its own', () => {
    for (const pathname of ['/search', '/search/legacy', WATCH, '/party', '/settings', '/legal', '/privacy', '/media-kit', '/mediaX']) {
      expect(isHomeFamily(pathname), pathname).toBe(false)
    }
  })
})

describe('resetsScroll', () => {
  test('a link to another page: the report itself, Current season from a scrolled home page', () => {
    expect(resetsScroll(go('/', '/search?season=FALL&year=2026', 'push'))).toBe(true)
  })

  const elsewhere: [string, string, string][] = [
    ['the settings icon', '/search?query=a', '/settings'],
    ['a footer link', '/', '/legal'],
    ['an episode from the modal', MEDIA, WATCH],
    ['the party page', '/', '/party'],
    ['the wordmark from the listing', '/search?season=FALL', '/'],
  ]
  for (const [label, from, to] of elsewhere) {
    test(`a push to another page resets: ${label}`, () => {
      expect(resetsScroll(go(from, to, 'push'))).toBe(true)
    })
  }

  test('the same page pushed again is the page asked for again', () => {
    expect(resetsScroll(go('/search?season=FALL', '/search?season=FALL&query=naruto', 'push'))).toBe(true)
    expect(resetsScroll(go('/search?query=a', '/search?query=a', 'push'))).toBe(true)
  })

  test('the same page pushed again: the next episode, or another source, from the watch page', () => {
    expect(resetsScroll(go(WATCH, `${WATCH}/extsrc:9136446`, 'push'))).toBe(true)
  })

  const family: [string, string, string, NavigationKind][] = [
    ['opening a card', '/', MEDIA, 'push'],
    ['closing the modal, which redirects home', MEDIA, '/', 'push'],
    ['the canonical uri replacing the one in the address bar', MEDIA, '/media/ag:(anilist:207141,mal:63403,kitsu:50551)', 'replace'],
    ['one modal to another', MEDIA, '/media/other', 'push'],
  ]
  for (const [label, from, to, kind] of family) {
    test(`within the home family the page stays: ${label}`, () => {
      expect(resetsScroll(go(from, to, kind))).toBe(false)
    })
  }

  test('a modal opened from the listing rides over the listing: opening it, closing it, another modal from it', () => {
    const preview = { ...at(MEDIA), over: OVER }
    expect(resetsScroll({ from: at(LISTING), to: preview, kind: 'push' }), 'opening it').toBe(false)
    expect(resetsScroll({ from: preview, to: at(LISTING), kind: 'push' }), 'closing it').toBe(false)
    expect(resetsScroll({ from: preview, to: { ...at('/media/other'), over: OVER }, kind: 'push' }), 'a relation in it').toBe(false)
    expect(resetsScroll({ from: preview, to: at('/search?genre=Drama'), kind: 'push' }), 'a genre in it, another listing').toBe(true)
    expect(resetsScroll({ from: at('/search?genre=Drama'), to: preview, kind: 'push' }), 'a modal over another listing').toBe(true)
  })

  test('a replace on the same page is the url as state and moves nothing: the search filters, the header typing', () => {
    expect(resetsScroll(go('/search?season=FALL', '/search?season=FALL&format=TV', 'replace'))).toBe(false)
    expect(resetsScroll(go('/search?query=nar', '/search?query=naru', 'replace'))).toBe(false)
  })

  test('the title page growing its address is the same page, and stays where the reader is', () => {
    expect(resetsScroll(go('/title/ag:(mal:1)', '/title/ag:(anilist:9,mal:1)', 'replace'))).toBe(false)
    expect(resetsScroll(go('/title/ag:(mal:1)', '/title/ag:(mal:2)', 'push')), 'a link to another title').toBe(true)
  })

  test('a replace that changes the page is a redirect, and the new page starts at the top', () => {
    expect(resetsScroll(go('/search/naruto', '/search?query=naruto', 'replace'))).toBe(true)
  })

  test('back and forward belong to the browser, wherever they go', () => {
    expect(resetsScroll(go('/search?season=FALL', '/', 'pop'))).toBe(false)
    expect(resetsScroll(go('/', '/search?season=FALL', 'pop'))).toBe(false)
    expect(resetsScroll(go(WATCH, '/settings', 'pop'))).toBe(false)
  })

  test('a link that asked for the top gets it, even within the family the rule keeps', () => {
    expect(resetsScroll(go('/', '/', 'push', true))).toBe(true)
    expect(resetsScroll(go(MEDIA, '/', 'push', true))).toBe(true)
  })
})

describe('returnTop', () => {
  const preview = { ...at(MEDIA), over: OVER }

  test('Back from a reloaded preview returns to the exact list entry, including its scroll', () => {
    const list = '/list?medium=BOOK&tab=ALL&mode=list&page=2'
    const from = { ...at(MEDIA), over: { under: list, top: 2052 } }
    expect(returnTop({ from, to: at(list), kind: 'pop' })).toBe(2052)
    expect(returnTop({ from, to: at('/list'), kind: 'pop' })).toBeUndefined()
  })

  test('closing a modal over a search returns to where the search was when it opened, from that modal or one it led to', () => {
    expect(returnTop({ from: preview, to: at(LISTING), kind: 'push' })).toBe(2243)
    expect(returnTop({ from: { ...at('/media/other'), over: OVER }, to: at(LISTING), kind: 'push' })).toBe(2243)
  })

  test('says nothing for Back, which is the browser\'s, nor for anywhere but that search', () => {
    expect(returnTop({ from: preview, to: at(LISTING), kind: 'pop' })).toBeUndefined()
    expect(returnTop({ from: preview, to: at('/search?genre=Drama'), kind: 'push' })).toBeUndefined()
    expect(returnTop({ from: preview, to: { ...at('/media/other'), over: OVER }, kind: 'push' })).toBeUndefined()
    expect(returnTop({ from: at(LISTING), to: preview, kind: 'push' })).toBeUndefined()
    expect(returnTop(go(MEDIA, '/', 'push')), 'a modal over the home page').toBeUndefined()
  })
})

// STUB-412: a trip through a title page threw the home page away, and Back drew every row at its first card
describe('keepRows', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  test('keeps the drawn rows\' places in the entry being left', () => {
    const updateCurrentEntry = vi.fn()
    vi.stubGlobal('navigation', { updateCurrentEntry })
    const ends = [showRow('season', () => 2620), showRow('movies', () => 520)]
    keepRows()
    expect(updateCurrentEntry).toHaveBeenCalledWith({ state: { rows: { season: 2620, movies: 520 } } })
    for (const end of ends) end()
    keepRows()
    expect(updateCurrentEntry, 'a row no longer drawn is not kept').toHaveBeenLastCalledWith({ state: { rows: {} } })
  })

  test('a replace carries the kept places to the entry that replaced it, as the preview\'s address grows after Back', () => {
    const updateCurrentEntry = vi.fn()
    vi.stubGlobal('navigation', { updateCurrentEntry, currentEntry: { getState: () => ({ rows: { season: 2620 } }) } })
    const end = showRow('season', () => 0)
    keepRows({ navigationType: 'replace' })
    expect(updateCurrentEntry, 'the rows not drawn yet are not written over the kept places').not.toHaveBeenCalled()
    carryRows({ navigationType: 'replace' })
    expect(updateCurrentEntry).toHaveBeenCalledWith({ state: { rows: { season: 2620 } } })
    carryRows({ navigationType: 'push' })
    expect(updateCurrentEntry, 'only a replace carries').toHaveBeenCalledTimes(1)
    end()
  })

  // Mutation: write the one place over the others, or write nothing a replace carries.
  test('a place kept by name beside the others is carried by a replace to the entry that replaced it, as a book\'s own reader address hands its chapter the strip\'s end', () => {
    let state: unknown = { rows: { window: 0, preview: 120 } }
    vi.stubGlobal('navigation', { currentEntry: { getState: () => state }, updateCurrentEntry: (options: { state: unknown }) => { state = options.state } })
    keepRow('reader', 1)
    expect(state).toEqual({ rows: { window: 0, preview: 120, reader: 1 } })
    keepRows({ navigationType: 'replace' })
    state = undefined
    carryRows({ navigationType: 'replace' })
    expect(rowLeft('reader'), 'on the new entry').toBe(1)
    vi.stubGlobal('navigation', undefined)
    expect(() => keepRow('reader', 1), 'a browser without the Navigation API keeps none').not.toThrow()
  })

  test('a row reads its place from the entry the page shows', () => {
    vi.stubGlobal('navigation', { currentEntry: { getState: () => ({ rows: { season: 500 } }) } })
    expect([rowLeft('season'), rowLeft('movies')]).toEqual([500, undefined])
    vi.stubGlobal('navigation', { currentEntry: { getState: () => undefined } })
    expect(rowLeft('season'), 'an entry never left starts at the first card').toBeUndefined()
    vi.stubGlobal('navigation', undefined)
    expect(rowLeft('season'), 'nor does a browser without the Navigation API break').toBeUndefined()
  })
})

// a book's page asks its chapters again when Back returns to it, and the browser's own restore lands short of it, so Back
// from the reader holds it where it was left, and a preview at its own place; every other navigation keeps the browser's
describe('backFromReader', () => {
  const READ = '/read/ag:(anilist:119257)/webtoon:en.2154-315'
  const TITLE = '/title/ag:(anilist:119257)/omniscient-reader'

  test('is Back from the reader to a book\'s page or its preview', () => {
    expect(backFromReader(go(READ, TITLE, 'pop'))).toBe(true)
    expect(backFromReader(go(READ, MEDIA, 'pop')), 'and a preview').toBe(true)
  })

  test('and no other navigation: a push, Back from elsewhere, Back between chapters', () => {
    expect(backFromReader(go(READ, TITLE, 'push'))).toBe(false)
    expect(backFromReader(go(WATCH, TITLE, 'pop')), 'Back from a video').toBe(false)
    expect(backFromReader(go(READ, '/read/ag:(anilist:119257)/webtoon:en.2154-314', 'pop')), 'the reader keeps its own').toBe(false)
  })
})

// a book's page at 390 px, as measured in the rig on 2026-12-11: Back drew it 1,875 px tall, 3,826 with its details, then
// 5,137 with its chapter list, which Chromium's scroll anchoring moved the window down by
describe('holdAt', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  test('holds the page where it was left until it is as tall as it was, its chapter list drawn after its details', () => {
    let state: unknown
    vi.stubGlobal('navigation', { currentEntry: { getState: () => state }, updateCurrentEntry: (options: { state: unknown }) => { state = options.state } })
    const pending = new Map<number, () => void>()
    let next = 1
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { pending.set(next, callback); return next++ })
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => { pending.delete(handle) })
    vi.stubGlobal('addEventListener', () => {})
    vi.stubGlobal('removeEventListener', () => {})
    const frame = () => {
      const callbacks = [...pending.values()]
      pending.clear()
      for (const callback of callbacks) callback()
    }
    // a screen 844 px tall
    const page = { scrollTop: 1813, scrollHeight: 5137, scrollTo: ({ top }: { top: number }) => { page.scrollTop = Math.min(top, page.scrollHeight - 844) } }
    const end = showBox(WINDOW, () => page as unknown as Element)
    keepRows()
    end()

    Object.assign(page, { scrollTop: 0, scrollHeight: 1875 })
    holdAt(WINDOW, () => page as unknown as Element)
    frame()
    expect(page.scrollTop, 'drawn before its details, as far down as it goes').toBe(1031)
    page.scrollHeight = 3826
    frame()
    expect(page.scrollTop, 'its details drawn').toBe(1813)
    expect(pending.size, 'and held, its chapters not drawn yet').toBe(1)
    Object.assign(page, { scrollTop: 3124, scrollHeight: 5137 })
    frame()
    expect(page.scrollTop, 'its chapter list drawn, the window moved past it by anchoring').toBe(1813)
    expect(pending.size, 'and let go').toBe(0)
  })
})

describe('askForTop', () => {
  test('is consumed by the next take and by it only', () => {
    expect(takeAskedTop()).toBe(false)
    askForTop()
    expect(takeAskedTop()).toBe(true)
    expect(takeAskedTop()).toBe(false)
  })
})

describe('scrollToTop', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  test('jumps, and says so: `instant`, since `auto` would defer to a stylesheet', () => {
    const calls: unknown[] = []
    vi.stubGlobal('window', { scrollTo: (options: unknown) => { calls.push(options) } })
    scrollToTop()
    expect(calls).toEqual([{ top: 0, left: 0, behavior: 'instant' }])
  })
})

describe('scheduleReset', () => {
  /** A document whose frames only run when a test says so, so the window between scheduling and firing is real. */
  const frames = () => {
    const pending = new Map<number, () => void>()
    let next = 1
    const scrolls: unknown[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { pending.set(next, callback); return next++ })
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => { pending.delete(handle) })
    vi.stubGlobal('window', { scrollTo: (options: unknown) => { scrolls.push(options) } })
    return { scrolls, run: () => { for (const callback of [...pending.values()]) callback(); pending.clear() } }
  }

  afterEach(() => { cancelReset(); vi.unstubAllGlobals() })

  test('waits a frame rather than scrolling where it was called', () => {
    const { scrolls, run } = frames()
    scheduleReset()
    expect(scrolls).toEqual([])
    expect(resetPending()).toBe(true)
    run()
    expect(scrolls).toEqual([{ top: 0, left: 0, behavior: 'instant' }])
    expect(resetPending()).toBe(false)
  })

  test('goes where it is told when told', () => {
    const { scrolls, run } = frames()
    scheduleReset(2243)
    run()
    expect(scrolls).toEqual([{ top: 2243, left: 0, behavior: 'instant' }])
  })

  test('cancelReset drops a reset that has not run: the party placing a follower where the host is', () => {
    const { scrolls, run } = frames()
    scheduleReset()
    cancelReset()
    run()
    expect(scrolls).toEqual([])
    expect(resetPending()).toBe(false)
  })

  test('cancelReset is safe when nothing is pending', () => {
    const { scrolls, run } = frames()
    cancelReset()
    run()
    expect(scrolls).toEqual([])
  })

  test('scheduling twice resets once, not twice', () => {
    const { scrolls, run } = frames()
    scheduleReset()
    scheduleReset()
    run()
    expect(scrolls).toHaveLength(1)
  })

  test('a reset that has already fired leaves nothing for a later cancel to drop', () => {
    const { scrolls, run } = frames()
    scheduleReset()
    run()
    cancelReset()
    run()
    expect(scrolls).toHaveLength(1)
  })
})
