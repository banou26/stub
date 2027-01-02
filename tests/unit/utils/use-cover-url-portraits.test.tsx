import { mount, unmount } from '../components/dom'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { render } from 'preact'
import { act } from 'preact/test-utils'

const { useCoverUrl } = await import('../../../src/utils/use-cover-url')

const requests: string[] = []
const sizes: Record<string, [number, number]> = {
  small: [230, 307], medium: [284, 402], good: [460, 678], large: [718, 1024], banner: [1920, 1080],
}
let host: HTMLElement | undefined
let finish: () => void
beforeEach(() => {
  requests.length = 0
  vi.stubGlobal('devicePixelRatio', 1)
  vi.stubGlobal('Image', class {
    naturalWidth = 0
    naturalHeight = 0
    onload?: () => void
    onerror?: () => void
    set src(url: string) {
      requests.push(url)
      const size = sizes[url.split('/').at(-1)!]
      if (!size) { this.onerror?.(); return }
      ;[this.naturalWidth, this.naturalHeight] = size
      if (url.startsWith('pending/')) finish = () => this.onload?.()
      else this.onload?.()
    }
  })
})
afterEach(() => {
  if (host) unmount(host)
  host = undefined
  vi.unstubAllGlobals()
})

const preferred = (url: string) => url.startsWith('anilist/')
const slot = { width: 250, height: 350 }
const draw = async (urls: string[], portraitCount = urls.length, box = slot) => {
  const options = { preferred, box, portraitCount }
  const node = <Cover urls={urls} options={options}/>
  if (host) act(() => { render(node, host!) })
  else host = mount(node)
  await act(() => new Promise(resolve => setTimeout(resolve, 0)))
  return host!.querySelector('i')!.getAttribute('data-cover')
}
const Cover = ({ urls, options }: { urls: string[], options: Parameters<typeof useCoverUrl>[2] }) =>
  <i data-cover={useCoverUrl(urls.map(url => ({ url })), { _id: 'cl:work' }, options)}/>

test('a small AniList poster yields to a sharper portrait, never to a banner', async () => {
  const urls = ['anilist/early/small', 'mal/early/good', 'other/early/banner']
  expect(await draw(urls, 2)).toBe(urls[1])
  expect(requests).toEqual(urls.slice(0, 2))
  expect(await draw([urls[0]!])).toBe(urls[1])
  expect(await draw(['anilist/later/good', ...urls])).toBe('anilist/later/good')
})

test('a good preferred poster ends the search, even if a larger one exists', async () => {
  vi.stubGlobal('devicePixelRatio', 2)
  const urls = ['anilist/enough/good', 'other/enough/large']
  expect(await draw(urls)).toBe(urls[0])
  expect(requests).toEqual([urls[0]])
  await draw(['other/enough/large'])
  expect(await draw(urls)).toBe(urls[0])
})

test('the same image can be sharp on a phone and too small for a dense display', async () => {
  const urls = ['anilist/phone/medium', 'mal/phone/large']
  expect(await draw(urls, 2, { width: 150, height: 210 })).toBe(urls[0])
  expect(requests).toEqual([urls[0]])
  vi.stubGlobal('devicePixelRatio', 2)
  expect(await draw(urls)).toBe(urls[1])
  expect(requests).toEqual(urls)
})

test('only two distinct alternatives are probed after a usable portrait', async () => {
  vi.stubGlobal('devicePixelRatio', 2)
  const urls = ['anilist/limit/small', 'anilist/limit/small', 'other/limit/broken', 'mal/limit/medium', 'last/limit/large']
  expect(await draw(urls)).toBe(urls[3])
  expect(requests).toEqual([urls[0], urls[2], urls[3]])
})

test('a cropped banner is a last resort only if none of the portraits loads', async () => {
  const banner = 'other/last/banner'
  expect(await draw(['one/small', banner], 1)).toBe('one/small')
  expect(requests).toEqual(['one/small'])
  await act(async () => { unmount(host!); host = undefined })
  expect(await draw(['one/fail', 'two/fail', banner], 2)).toBe(banner)
  expect(await draw(['anilist/recovered/small', banner], 1)).toBe('anilist/recovered/small')
})

test('unmounting during a probe stops the search before the next image', async () => {
  const urls = ['pending/first/small', 'other/next/good']
  await draw(urls)
  unmount(host!)
  host = undefined
  await act(async () => finish())
  expect(requests).toEqual([urls[0]])
})
