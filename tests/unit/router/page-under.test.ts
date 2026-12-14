// A preview opened from a search, the calendar or My list is drawn over that page, so closing it or Back returns to
// the same view. Its history entry is what remembers the page and its place, so every
// navigation through wouter has to write them.
import { afterEach, describe, expect, test, vi } from 'vite-plus/test'

import { navigateOver, pageOver, restoreReloadedPreview } from '../../../src/router/page-under'
import { keepRows } from '../../../src/router/scroll-reset'

const MEDIA = '/media/ag:(anilist:207141,mal:63403)/frieren'
const LISTING = '/search?genre=Action'
const OVER = { under: LISTING, top: 2243 }

/** A browser at `url`, scrolled to `top`, whose entry holds `state`, recording every entry written after it. */
const at = (url: string, state: unknown = null, top = 0) => {
  const { pathname, search, href } = new URL(url, 'https://anime.fkn.app')
  const written: [string, unknown, string][] = []
  vi.stubGlobal('location', { pathname, search, href, origin: 'https://anime.fkn.app' })
  vi.stubGlobal('scrollY', top)
  vi.stubGlobal('history', {
    state,
    pushState: (next: unknown, _: string, to: string) => { written.push(['push', next, to]) },
    replaceState: (next: unknown, _: string, to: string) => { written.push(['replace', next, to]) },
  })
  return written
}

afterEach(() => { vi.unstubAllGlobals() })

test('a reload racing a preview address change can recover only the preview just opened', () => {
  const list = '/list?medium=BOOK&tab=ALL&mode=list&page=2'
  at(list, null, 1320)
  let saved: unknown
  const activation = { navigationType: 'reload' }
  const navigation = {
    activation, currentEntry: { index: 1 }, entries: () => [{ getState: () => saved }, {}],
    updateCurrentEntry: ({ state }: { state: unknown }) => { saved = state },
  }
  vi.stubGlobal('navigation', navigation)
  const destination = { sameDocument: true, url: new URL(MEDIA, location.href).href }
  keepRows({ navigationType: 'push', destination })
  const reload = (path: string, state: unknown = null) => {
    const written = at(path, state)
    restoreReloadedPreview()
    return written
  }
  expect(reload(MEDIA)).toEqual([['replace', { under: list, top: 1320 }, undefined]])
  expect(reload(MEDIA, OVER)).toEqual([])
  expect(reload('/media/anilist:1')).toEqual([])
  expect(reload('/list')).toEqual([])
  activation.navigationType = 'push'
  expect(reload(MEDIA)).toEqual([])
  activation.navigationType = 'reload'
  at(list, null, 1320)
  keepRows({ navigationType: 'push', destination: { ...destination, sameDocument: false } })
  expect(reload(MEDIA)).toEqual([])
})

describe('pageOver', () => {
  test('names the search a preview\'s entry keeps, and its place', () => {
    expect(pageOver(MEDIA, OVER)).toEqual(OVER)
  })

  test('names nothing for a preview opened from home, nor on any other page, nor for a state another script wrote', () => {
    expect(pageOver(MEDIA, null)).toBeUndefined()
    expect(pageOver(LISTING, { under: '/search?genre=Drama', top: 0 })).toBeUndefined()
    expect(pageOver(MEDIA, { under: 1, top: 0 })).toBeUndefined()
    expect(pageOver(MEDIA, { under: LISTING })).toBeUndefined()
  })
})

describe('navigateOver', () => {
  test('a card on a search opens its preview over that search, where it is scrolled to', () => {
    const written = at(LISTING, null, 2243)
    navigateOver(MEDIA)
    expect(written).toEqual([['push', OVER, MEDIA]])
  })

  test('a preview over a search keeps it under another preview it opens, and under its address growing', () => {
    const written = at(MEDIA, OVER)
    navigateOver('/media/ag:(anilist:182255)')
    navigateOver(`${MEDIA}-2`, { replace: true })
    expect(written).toEqual([
      ['push', OVER, '/media/ag:(anilist:182255)'],
      ['replace', OVER, `${MEDIA}-2`],
    ])
  })

  test('a release on the calendar opens its preview over the calendar, at the week it shows and where it is scrolled to', () => {
    for (const calendar of ['/calendar', '/calendar?week=2']) {
      const written = at(calendar, null, 1310)
      navigateOver(MEDIA)
      expect(written, calendar).toEqual([['push', { under: calendar, top: 1310 }, MEDIA]])
    }
  })

  test('a reading home or list preview keeps its address and scroll through another preview and a canonical address change', () => {
    for (const under of ['/manga', '/webtoons?plugins=npm:@spec/source', '/list', '/list?medium=BOOK&tab=ALL&term=one+piece&page=2']) {
      const over = { under, top: 700 }
      const opened = at(under, null, over.top)
      navigateOver(MEDIA)
      expect(opened).toEqual([['push', over, MEDIA]])
      const next = at(MEDIA, over)
      navigateOver('/media/anilist:1')
      navigateOver('/media/ag:(anilist:1,mal:1)', { replace: true })
      expect(next).toEqual([
        ['push', over, '/media/anilist:1'],
        ['replace', over, '/media/ag:(anilist:1,mal:1)'],
      ])
    }
  })

  test('a preview opened from home or a watch page keeps no page under it', () => {
    for (const page of ['/', '/watch/ag:(anilist:207141)/ag:(anizip:19873-4)', MEDIA]) {
      const written = at(page, null, 900)
      navigateOver('/media/ag:(anilist:182255)')
      expect(written, page).toEqual([['push', null, '/media/ag:(anilist:182255)']])
    }
  })

  test('leaving a preview over a search for another page keeps nothing', () => {
    const written = at(MEDIA, OVER)
    navigateOver(LISTING)
    navigateOver('/title/ag:(anilist:207141)', { replace: true })
    expect(written).toEqual([['push', null, LISTING], ['replace', null, '/title/ag:(anilist:207141)']])
  })
})
