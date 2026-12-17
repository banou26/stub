// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount } from '../components/dom'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vite-plus/test'

const { Art, COVER_WAIT_MS } = await import('../../../src/widget-picks/shelf')

const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.useRealTimers()
})

const FIRST = 'https://first.test/a.jpg'
const SECOND = 'https://second.test/b.jpg'
const media = (...urls: string[]) => ({ covers: urls.map(url => ({ url })) }) as never
const drawn = (host: HTMLElement) => [host.querySelector('[data-art]')?.getAttribute('data-art'), host.querySelector('img')?.getAttribute('src') ?? null]
const refuse = (host: HTMLElement) => act(() => { host.querySelector('img')!.dispatchEvent(new Event('error')) })
const arrive = (image: Element) => act(() => { image.dispatchEvent(new Event('load')) })
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
const timed = (...urls: string[]) => {
  vi.useFakeTimers()
  const host = mount(<Art media={media(...urls)}/>)
  hosts.push(host)
  return host
}

test('a cover that fails gives way to the next one with an address, and with none left the tile is plain', async () => {
  const host = mount(<Art media={media(FIRST, '', SECOND)}/>)
  hosts.push(host)
  expect(drawn(host)).toEqual(['cover', FIRST])
  await refuse(host)
  expect(drawn(host)).toEqual(['cover', SECOND])
  await refuse(host)
  expect(drawn(host)).toEqual(['missing', null])
})

// the selection draws the search's card until the details answer, which can bring covers the search had not
test('a later answer keeps a refused cover out and draws its next one', async () => {
  const host = mount(<Art media={media(FIRST)}/>)
  hosts.push(host)
  await refuse(host)
  expect(drawn(host)).toEqual(['missing', null])
  act(() => render(<Art media={media(FIRST, SECOND)}/>, host))
  expect(drawn(host)).toEqual(['cover', SECOND])
})

// a request that hangs fires neither load nor error
test('a cover that never answers gives way to the next once its time is up, and with none left the tile is plain', () => {
  const host = timed(FIRST, SECOND)
  wait(COVER_WAIT_MS - 1)
  expect(drawn(host)).toEqual(['cover', FIRST])
  wait(1)
  expect(drawn(host)).toEqual(['cover', SECOND])
  wait(COVER_WAIT_MS)
  expect(drawn(host)).toEqual(['missing', null])
  expect(vi.getTimerCount(), 'no timer for a plain tile').toBe(0)
})

test('a slow cover that arrives just inside its time stays drawn, with no timer left', () => {
  const host = timed(FIRST, SECOND)
  wait(COVER_WAIT_MS - 1)
  arrive(host.querySelector('img')!)
  expect(vi.getTimerCount()).toBe(0)
  wait(2 * COVER_WAIT_MS)
  expect(drawn(host)).toEqual(['cover', FIRST])
})

// the picture comes once the time is up, before the tile has drawn the next cover
test('a cover that arrives after its time is up is not drawn again, nor when a later answer lists it', () => {
  const host = timed(FIRST, SECOND)
  const image = host.querySelector('img')!
  act(() => {
    vi.advanceTimersByTime(COVER_WAIT_MS)
    image.dispatchEvent(new Event('load'))
  })
  expect(drawn(host)).toEqual(['cover', SECOND])
  act(() => render(<Art media={media(FIRST, SECOND)}/>, host))
  expect(drawn(host)).toEqual(['cover', SECOND])
  expect(vi.getTimerCount(), 'control: the next cover is timed in its turn').toBe(1)
})

test('a tile taken away while its cover is on time leaves no timer running', () => {
  const host = timed(FIRST, SECOND)
  expect(vi.getTimerCount(), 'control: the cover is timed').toBe(1)
  unmount(hosts.pop()!)
  expect(host.isConnected).toBe(false)
  expect(vi.getTimerCount()).toBe(0)
})
