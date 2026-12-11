// FIRST: ../components/dom installs the document the hook mounts in.
import { mount, unmount } from '../components/dom'

// The points a page draws, kept current as they are saved: the episodes' by default, or the chapters' of stub's reader.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'

import { READER_POSITIONS_KEY, savePosition, usePositions, type PositionsKey } from '../../../src/utils/watch-positions'

const stored = new Map<string, string>()
beforeEach(() => {
  stored.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
  })
})
const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.unstubAllGlobals()
})

const Kept = ({ list }: { list?: PositionsKey }) => <p>{usePositions(list).map(([uri]) => uri).join(' ')}</p>
const drawn = (list?: PositionsKey) => {
  const host = mount(<Kept list={list}/>)
  hosts.push(host)
  return host
}
const save = (...args: Parameters<typeof savePosition>) => act(() => { savePosition(...args) })

test("the reader's key draws the chapters kept and hears one saved, never an episode; the episodes' key the reverse", () => {
  savePosition('webtoon:en.2154-314', { time: 420, duration: 1000 }, [], READER_POSITIONS_KEY)
  const chapters = drawn(READER_POSITIONS_KEY)
  const episodes = drawn()
  expect(chapters.textContent).toBe('webtoon:en.2154-314')
  save('webtoon:en.2154-315', { time: 300, duration: 1000 }, [], READER_POSITIONS_KEY)
  expect(chapters.textContent).toBe('webtoon:en.2154-314 webtoon:en.2154-315')
  save('nf:1', { time: 700, duration: 1400 })
  expect(chapters.textContent).toBe('webtoon:en.2154-314 webtoon:en.2154-315')
  expect(episodes.textContent).toBe('nf:1')
})
