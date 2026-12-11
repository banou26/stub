// FIRST: ../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount } from '../components/dom'

import { expect, test } from 'vite-plus/test'
import { Route as Match, Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { getRoutePath, getRouterRoutePath, Route } from '../../../src/router/path'
import { chapterOf } from '../../../src/sources/webtoon/address'

/** The book and the chapter the reading route reads off `path`, or nothing when it does not match. */
const matched = (path: string) => {
  const host = mount(
    <Router hook={memoryLocation({ path }).hook}>
      <Match path={getRouterRoutePath(Route.READ)}>{(params: { bookUri: string, chapterUri: string }) => <i data-book={params.bookUri} data-chapter={params.chapterUri}/>}</Match>
    </Router>,
  )
  const found = host.querySelector('i')
  unmount(host)
  return found && [found.getAttribute('data-book'), found.getAttribute('data-chapter')]
}

test('a chapter\'s reading address names the book and the edition\'s own chapter uri, and the route reads both back', () => {
  const path = getRoutePath(Route.READ, { bookUri: 'ag:(anilist:119257,webtoon:en.2154)', chapterUri: 'webtoon:en.2154-315' })
  expect(path).toBe('/read/ag:(anilist:119257,webtoon:en.2154)/webtoon:en.2154-315')
  expect(matched(path)).toEqual(['ag:(anilist:119257,webtoon:en.2154)', 'webtoon:en.2154-315'])
  expect(matched('/watch/ag:(anilist:1)/ag:(anilist:1-1)'), 'the control: a watch address').toBeNull()
})

test('Read on WEBTOON with no row of the book opens the address its chapter\'s id builds, the Chinese edition\'s at zh-hant', () => {
  expect(chapterOf('en.2154-315')).toEqual({ title: '2154', episode: '315', address: 'https://www.webtoons.com/en/x/x/x/viewer?title_no=2154&episode_no=315' })
  expect(chapterOf('zh.2089-315')?.address).toBe('https://www.webtoons.com/zh-hant/x/x/x/viewer?title_no=2089&episode_no=315')
  expect(chapterOf('en.2154'), 'an edition, no chapter').toBeUndefined()
  expect(chapterOf('en.2154-315/x'), 'anything after it').toBeUndefined()
})
