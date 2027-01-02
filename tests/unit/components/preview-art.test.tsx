import { mount, unmount } from './dom'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { PreviewArt } from '../../../src/components/preview-art'
import { probeImage } from '../../../src/utils/use-cover-url'

const sizes: Record<string, [number, number]> = {
  scene: [1280, 720], small: [320, 180], strip: [1900, 400], wide: [1900, 751], portrait: [800, 1120],
}
const reads: string[] = []
const requestDetails = vi.fn()
let host: HTMLElement

beforeEach(() => {
  reads.length = 0
  requestDetails.mockClear()
  vi.stubGlobal('devicePixelRatio', 1)
  vi.stubGlobal('Image', class {
    onload?: () => void
    onerror?: () => void
    naturalWidth = 0
    naturalHeight = 0
    set src(url: string) {
      reads.push(url)
      const size = sizes[url.split('/').at(-1)!]
      if (!size) {
        this.onerror?.()
        return
      }
      ;[this.naturalWidth, this.naturalHeight] = size
      this.onload?.()
    }
  })
  host = mount(<PreviewArt media={{}} ready={false} slow={false}/>)
  Object.defineProperties(host.firstElementChild!, { clientWidth: { value: 566 }, clientHeight: { value: 320 } })
})

afterEach(() => {
  unmount(host)
  vi.unstubAllGlobals()
})

const draw = async (banners: string[], { extra = [] as string[], covers = [] as string[], slow = false } = {}) => {
  const image = (url: string) => ({ url })
  act(() => render(<PreviewArt media={{ banners: banners.map(image), covers: covers.map(image) }}
    details={extra.length ? { banners: extra.map(image) } : undefined} ready slow={slow} requestDetails={requestDetails}/>, host))
  await act(() => new Promise(resolve => setTimeout(resolve, 0)))
  return host.querySelector('[data-preview-art]')?.getAttribute('src')
}

test('a sharp listing scene survives narrower, missing and broken detail images', async () => {
  expect(await draw(['listing/scene'], { extra: ['details/broken', 'details/strip'] })).toBe('listing/scene')
  expect(await draw([], { extra: ['late/small'] })).toBe('listing/scene')
  expect(await draw([])).toBe('listing/scene')
  expect(reads).toEqual(['details/broken', 'details/strip', 'listing/scene'])
  expect(requestDetails).not.toHaveBeenCalled()
})

test('a thumbnail with a perfect ratio gives way to a sharp still, with a limit across answers', async () => {
  const urls = ['first/small', 'first/small', 'second/broken', 'third/wide', 'fourth/scene']
  expect(await draw(urls)).toBe('third/wide')
  expect(await draw(urls, { extra: ['fifth/scene'] })).toBe('third/wide')
  expect(reads).toEqual(['first/small', 'second/broken', 'third/wide'])
})

test('a full-size poster is a fallback if no landscape artwork loads', async () => {
  const covers = ['cached/portrait']
  await probeImage(covers[0]!)
  expect(await draw(['missing'], { covers })).toBe('cached/portrait')
  expect(await draw([], { covers, extra: ['only/strip'] })).toBe('only/strip')
  expect(reads).toEqual(['cached/portrait', 'missing', 'only/strip'])
})

test('a late portrait is usable even when the shelf has not cached its size yet', async () => {
  expect(await draw([], { covers: ['late/portrait'] })).toBe('late/portrait')
  expect(reads).toEqual(['late/portrait'])
})

test('an expired cached image gives way to the next scene if the display request fails', async () => {
  const banners = ['expired/scene', 'alternate/scene']
  await probeImage(banners[0]!)
  expect(await draw(banners)).toBe('expired/scene')
  act(() => { host.querySelector('[data-preview-art]')!.dispatchEvent(new Event('error')) })
  expect(await draw(banners)).toBe('alternate/scene')
  expect(reads).toEqual(banners)
})

test('on a slow connection use cached alternatives and avoid additional detail and image requests', async () => {
  expect(await draw(['slow/strip', 'slow/scene'], { slow: true })).toBe('slow/strip')
  expect(reads).toEqual(['slow/strip'])
  await probeImage('cached/scene')
  expect(await draw(['slow/strip', 'slow/scene', 'cached/scene'], { slow: true })).toBe('cached/scene')
  expect(reads).toEqual(['slow/strip', 'cached/scene'])
  expect(requestDetails).not.toHaveBeenCalled()
})
