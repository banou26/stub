import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { featuredArt, fillsFrame, fittingArt } from '../../../src/router/home/trending-art'
import { probeImage } from '../../../src/utils/use-cover-url'

const band = { width: 1440, height: 382 }
const reads: string[] = []
const signal = new AbortController().signal

beforeEach(() => {
  reads.length = 0
  vi.stubGlobal('Image', class {
    naturalWidth = 0
    naturalHeight = 0
    onload?: () => void
    onerror?: () => void
    set src(url: string) {
      reads.push(url)
      if (url.startsWith('slow')) return
      if (url.startsWith('missing')) { this.onerror?.(); return }
      const [w, h] = url.split('/').at(-1)!.split('x').map(Number)
      this.naturalWidth = w!
      this.naturalHeight = h!
      this.onload?.()
    }
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('the whole panel must fit without upscaling, including after resizing', () => {
  const size = { width: 960, height: 540 }
  expect(fillsFrame(size, size)).toBe(true)
  expect(fillsFrame(size, { ...size, width: 961 })).toBe(false)
  expect(fillsFrame(size, { ...size, height: 541 })).toBe(false)
  expect(fillsFrame({ width: 1500, height: 2100 }, size)).toBe(false)
  expect(fillsFrame({ width: 320, height: 180 }, { width: 265, height: 160 })).toBe(false)
})

test('a landscape cover can replace a broken backdrop or a portrait, including from cache', async () => {
  const urls = ['missing/banner', 'cover/1200x1700', 'cover/1920x1080']
  expect(await fittingArt(urls, band, signal)).toBe(urls[2])
  expect(await fittingArt(urls, band, signal)).toBe(urls[2])
  expect(reads).toEqual(urls)
})

test('three remaining titles have a wider centre and may need a different backdrop', async () => {
  const options = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({
    id, urls: i < 3 ? [id + '/900x480', id + '/1280x720'] : [id + '/400x600'],
  }))
  const result = await featuredArt(options, band, signal)
  expect([...result.values()]).toEqual(['a/1280x720', 'b/1280x720', 'c/1280x720'])
})

test('one or two picks need enough pixels for the entire band, even after others drop out', async () => {
  const options = [
    { id: 'one', urls: ['one/1200x550', 'one/1920x720'] },
    { id: 'two', urls: ['two/1200x550'] },
    { id: 'three', urls: ['three/300x500'] },
  ]
  const result = await featuredArt(options, band, signal)
  expect([...result.entries()]).toEqual([['one', 'one/1920x720']])
})

test('a sparse ranking bounds speculative downloads and still uses known pictures', async () => {
  const known = 'known/1920x1080'
  await probeImage(known)
  const options = Array.from({ length: 150 }, (_, i) => ({ id: String(i), urls: ['tiny-' + i + '/320x180'] }))
  options.push({ id: 'last', urls: [known] })
  const found = await featuredArt(options, band, signal)
  expect(found.get('last')).toBe(known)
  expect(reads.length).toBeLessThanOrEqual(25)
})

test('a stalled host cannot make the whole ranking wait for each missing picture in turn', async () => {
  vi.useFakeTimers()
  const rows = Array.from({ length: 30 }, (_, i) => ({ id: String(i), urls: ['slow-' + i] }))
  const done = vi.fn()
  void featuredArt(rows, band, signal).then(done)
  await vi.advanceTimersByTimeAsync(9000)
  expect(done).toHaveBeenCalledOnce()
  expect(reads.length).toBeLessThanOrEqual(12)
})
