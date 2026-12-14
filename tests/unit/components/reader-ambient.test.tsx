// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from './dom'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

vi.mock('../../../src/utils/fetch', () => ({ fetch: vi.fn() }))
vi.mock('lucide-react', () => ({ RotateCw: () => null }))
const { default: Reader } = await import('../../../src/components/reader')

const pictures = Array.from({ length: 20 }, (_, index) => ({ url: `https://picture.test/${index}.jpg`, width: 800, height: 1280 }))
const drawImage = vi.fn()
const hosts: HTMLElement[] = []

beforeEach(() => {
  vi.stubGlobal('scrollY', 0)
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('innerHeight', 800)
  vi.stubGlobal('addEventListener', window.addEventListener.bind(window))
  vi.stubGlobal('removeEventListener', window.removeEventListener.bind(window))
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 25_600, width: 800, height: 25_600, toJSON: () => ({}),
  })
  const canvas = Object.getPrototypeOf(document.createElement('canvas'))
  vi.spyOn(canvas, 'getContext').mockReturnValue({ drawImage })
})

afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  drawImage.mockClear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const load = (image: HTMLImageElement, height = 1280) => {
  Object.defineProperties(image, {
    naturalWidth: { value: 800 }, naturalHeight: { value: height }, complete: { value: true },
  })
  act(() => { image.dispatchEvent(new Event('load')) })
}

test('only the strip loads images, only nearby boxes get canvases, and the light uses the loaded image itself', () => {
  const host = mount(withIntl(<Reader pictures={pictures} heights={new Map()} sidebar={false} ambient/>))
  hosts.push(host)
  const light = host.querySelector('div.ambient')!
  expect(light.getAttribute('aria-hidden')).toBe('true')
  expect(light.querySelectorAll('img')).toHaveLength(0)
  const drawn = host.querySelectorAll<HTMLImageElement>('ol.strip img')
  expect(drawn.length).toBeGreaterThan(0)
  expect(drawn.length).toBeLessThan(pictures.length)
  expect(light.querySelectorAll('canvas')).toHaveLength(drawn.length)
  expect(drawImage).not.toHaveBeenCalled()
  load(drawn[0]!)
  expect(drawImage).toHaveBeenCalledExactlyOnceWith(drawn[0], 0, 0, 160, 256)
  act(() => { drawn[1]!.dispatchEvent(new Event('error')) })
  expect(light.querySelectorAll('canvas')).toHaveLength(drawn.length - 1)
  expect(drawImage).toHaveBeenCalledTimes(1)
})

test('switching the light on after load reuses the original picture and keeps the strip mounted', () => {
  const heights = new Map<number, number>()
  const reader = (ambient: boolean) => withIntl(<Reader pictures={pictures} heights={heights} sidebar ambient={ambient} page={880}/>)
  const host = mount(reader(false))
  hosts.push(host)
  const picture = host.querySelector<HTMLImageElement>('ol.strip img')!
  load(picture)
  expect(host.querySelector('.ambient')).toBeNull()
  expect(drawImage).not.toHaveBeenCalled()
  act(() => { render(reader(true), host) })
  expect(host.querySelector('ol.strip img')).toBe(picture)
  expect(host.querySelector('div.ambient .boxes canvas')!.parentElement!.style.height).toBe('880px')
  expect(drawImage).toHaveBeenCalledExactlyOnceWith(picture, 0, 0, 160, 256)
  act(() => { render(reader(false), host) })
  expect(host.querySelector('ol.strip img')).toBe(picture)
  expect(host.querySelector('canvas')).toBeNull()
})

test('a height learned on load changes both boxes together and bounds the copy of a tall picture', () => {
  const heights = new Map<number, number>()
  const chapter = [{ ...pictures[0]!, exact: false as const }, ...pictures.slice(1)]
  const host = mount(withIntl(<Reader pictures={chapter} heights={heights} sidebar={false} ambient/>))
  hosts.push(host)
  const image = host.querySelector<HTMLImageElement>('ol.strip img')!
  load(image, 16_000)
  const canvas = host.querySelector<HTMLCanvasElement>('div.ambient canvas')!
  expect(canvas.height).toBe(1024)
  expect(canvas.parentElement!.style.aspectRatio).toBe('800 / 16000')
  expect(image.parentElement!.style.aspectRatio).toBe(canvas.parentElement!.style.aspectRatio)
})
