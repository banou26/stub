import { mount, unmount, withIntl } from './components/dom'

import type { Release } from '../../src/router/calendar/model'

import { expect, test, vi } from 'vite-plus/test'

vi.mock('lucide-react', () => ({ ChevronLeft: () => null, ChevronRight: () => null, ListVideo: () => null }))

const { EventRow } = await import('../../src/widget-calendar/month-view')

const release: Release = { uri: 'anilist:1', title: 'Calendar show', episode: 3, at: Date.UTC(2026, 11, 20, 12), listed: false, kind: 'episode', cover: 'https://covers.test/1.png' }
const row = (value: Release) => mount(withIntl(<ol><EventRow release={value} now={value.at - 60_000}/></ol>))

test('a release of Month\'s list has its cover, with the mark On my list on it only when the viewer lists it', () => {
  for (const listed of [true, false]) {
    const host = row({ ...release, listed })
    expect([...host.querySelectorAll('.cover [role="img"]')].map(mark => mark.getAttribute('aria-label')), String(listed)).toEqual(listed ? ['On my list'] : [])
    expect(host.querySelectorAll('[role="img"]')).toHaveLength(listed ? 1 : 0)
    unmount(host)
  }
})

test('a cover address holding a quote, parentheses, a backslash and a newline stays one quoted url() on Month\'s cover', () => {
  const host = row({ ...release, cover: 'https://covers.test/a"b(c)\\d\ne.png' })
  const drawn = host.querySelector<HTMLElement>('.cover')!.style.backgroundImage
  // one CSS string, each quote and backslash in it escaped and no newline left raw, which would end it
  expect(drawn).toMatch(/^url\("(?:[^"\\\n]|\\.)*"\)$/s)
  expect(drawn).toContain('a\\"b(c)\\\\d')
  unmount(host)
})
