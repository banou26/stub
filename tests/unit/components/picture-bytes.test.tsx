// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount } from './dom'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'
import { render } from 'preact'

// The bytes "Pages, cut at gaps" reads through FKN (src/components/reader/picture-bytes.ts), its relay answered here.
const asked: { url: string, init?: RequestInit }[] = []
let answer: (url: string) => Promise<Response> = async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } })
vi.mock('../../../src/utils/fetch', () => ({ fetch: (url: string, init?: RequestInit) => { asked.push({ url, init }); return answer(url) } }))

const { readPicture, usePictureBytes } = await import('../../../src/components/reader/picture-bytes')

const live = new Set<string>()
let made = 0
beforeEach(() => {
  asked.length = 0
  live.clear()
  answer = async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } })
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: () => {
      const url = `blob:spec/${made++}`
      live.add(url)
      return url
    },
    revokeObjectURL: (url: string) => { live.delete(url) },
  }))
})
const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.unstubAllGlobals()
})

const PICTURES = Array.from({ length: 20 }, (_, index) => ({ url: `https://swebtoon-phinf.pstatic.net/made/${index}.jpg` }))

let held: ReturnType<typeof usePictureBytes> | undefined
// how many times the strip was drawn, as it draws a box's picture once its bytes are there
let drawnTimes = 0
const Strip = ({ pictures = PICTURES, first, last, on = true }: { pictures?: readonly { url: string }[], first: number, last: number, on?: boolean }) => {
  held = usePictureBytes(pictures, first, last, on)
  drawnTimes++
  return null
}
const settle = async () => { for (let turn = 0; turn < 5; turn++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) }) }
const draw = async (props: Parameters<typeof Strip>[0], host?: HTMLElement) => {
  const drawn = host ?? mount(<Strip {...props}/>)
  if (host) await act(() => { render(<Strip {...props}/>, host) })
  else hosts.push(drawn)
  await settle()
  return drawn
}

test('each picture of the strip\'s window is read once, with nothing of the viewer\'s, and let go as it leaves it, as all are when the strip goes', async () => {
  const host = await draw({ first: 0, last: 3 })
  expect(asked.map(({ url }) => url), 'the window').toEqual(PICTURES.slice(0, 4).map(({ url }) => url))
  expect(asked.every(({ init }) => Object.keys(init ?? {}).join() === 'signal'), 'a signal alone: no header, no credentials').toBe(true)
  expect([0, 1, 2, 3].map(index => held!.of(index)?.kind)).toEqual(['read', 'read', 'read', 'read'])
  expect(live.size).toBe(4)
  await draw({ first: 2, last: 6 }, host)
  expect(asked.map(({ url }) => url), 'then the pictures new to it alone').toEqual(PICTURES.slice(0, 7).map(({ url }) => url))
  expect([held!.of(0), held!.of(1)], 'the ones it left let go').toEqual([undefined, undefined])
  expect(live.size, 'their object URLs revoked').toBe(5)
  await draw({ first: 10, last: 14 }, host)
  await draw({ first: 12, last: 16 }, host)
  expect(asked.length, 'each once, however far the window goes').toBe(new Set(asked.map(({ url }) => url)).size)
  expect([12, 13, 14, 15, 16].map(index => held!.of(index)?.kind)).toEqual(['read', 'read', 'read', 'read', 'read'])
  await draw({ first: 12, last: 16, on: false }, host)
  expect([live.size, held!.of(12)], 'none once off').toEqual([0, undefined])
  await draw({ first: 12, last: 16 }, host)
  expect(live.size).toBe(5)
  unmount(hosts.pop()!)
  expect(live.size, 'none once the strip goes').toBe(0)
})

test('a read that fails, answers no image or too many bytes, or is stopped gives no bytes, the picture drawn from its own address', async () => {
  const signal = new AbortController().signal
  answer = async () => { throw new TypeError('the relay did not answer') }
  expect(await readPicture('https://a.test/1.jpg', signal), 'a failure').toBeUndefined()
  answer = async () => new Response('<html>', { headers: { 'content-type': 'text/html' } })
  expect(await readPicture('https://a.test/1.jpg', signal), 'no image').toBeUndefined()
  answer = async () => new Response('', { status: 403, headers: { 'content-type': 'image/png' } })
  expect(await readPicture('https://a.test/1.jpg', signal), 'refused').toBeUndefined()
  answer = async () => new Response(new Uint8Array(1), { headers: { 'content-type': 'image/png', 'content-length': String(17 * 1024 * 1024) } })
  expect(await readPicture('https://a.test/1.jpg', signal), 'too long, as it says').toBeUndefined()
  answer = async () => new Response(new ReadableStream({ pull: controller => controller.enqueue(new Uint8Array(1024 * 1024)) }), { headers: { 'content-type': 'image/png' } })
  expect(await readPicture('https://a.test/1.jpg', signal), 'too long, as it runs').toBeUndefined()
  const stopping = new AbortController()
  answer = () => new Promise((_, refuse) => stopping.signal.addEventListener('abort', () => refuse(new DOMException('stopped', 'AbortError'))))
  const read = readPicture('https://a.test/1.jpg', stopping.signal)
  stopping.abort()
  expect(await read, 'stopped').toBeUndefined()
  answer = async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } })
  expect(await readPicture('https://a.test/1.jpg', signal), 'the control: an image').toBeInstanceOf(Blob)

  const host = await draw({ first: 0, last: 1 })
  answer = async () => { throw new TypeError('the relay did not answer') }
  await draw({ first: 0, last: 2 }, host)
  expect([held!.of(0)?.kind, held!.of(2)?.kind], 'a failed read: its own address').toEqual(['read', 'own'])
  await act(() => held!.fail(0))
  expect([held!.of(0)?.kind, live.size], 'bytes the browser could not draw, given up').toEqual(['own', 1])
})

test('a picture given at another address keeps the bytes it holds, and one whose read failed is read again at its new one', async () => {
  answer = async url => url.endsWith('/2.jpg') ? Promise.reject(new TypeError('expired')) : new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } })
  const host = await draw({ first: 0, last: 2 })
  expect([0, 1, 2].map(index => held!.of(index)?.kind)).toEqual(['read', 'read', 'own'])
  const fresh = PICTURES.map(({ url }) => ({ url: `${url}?fresh` }))
  answer = async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } })
  await draw({ pictures: fresh, first: 0, last: 2 }, host)
  expect(asked.map(({ url }) => url).slice(3), 'the failed one alone, at its new address').toEqual([fresh[2]!.url])
  expect([0, 1, 2].map(index => held!.of(index)?.kind)).toEqual(['read', 'read', 'read'])
})

test('a picture back in the strip\'s window is drawn at once from the bytes read before, read no second time, and past 64 MB kept the oldest are read again', async () => {
  const host = await draw({ first: 0, last: 3 })
  await draw({ first: 10, last: 13 }, host)
  expect(live.size, 'the pictures that left let go').toBe(4)
  const before = drawnTimes
  await draw({ first: 0, last: 3 }, host)
  expect(drawnTimes - before, 'the strip drawn again once their bytes are back, not left waiting').toBeGreaterThanOrEqual(2)
  expect([0, 1, 2, 3].map(index => held!.of(index)?.kind), 'drawn from their bytes').toEqual(['read', 'read', 'read', 'read'])
  expect(asked.map(({ url }) => url), 'none read again').toEqual([...PICTURES.slice(0, 4), ...PICTURES.slice(10, 14)].map(({ url }) => url))
  await draw({ first: 0, last: 3, on: false }, host)
  await draw({ first: 0, last: 3 }, host)
  expect(asked.length, 'the bytes let go with the mode').toBe(12)
  unmount(hosts.pop()!)

  asked.length = 0
  answer = async () => new Response(new Uint8Array(8 * 1024 * 1024), { headers: { 'content-type': 'image/png' } })
  const big = await draw({ first: 0, last: 3 })
  for (let first = 4; first <= 16; first += 4) await draw({ first, last: first + 3 }, big)
  await draw({ first: 0, last: 3 }, big)
  expect(asked.map(({ url }) => url).slice(20), '160 MB read: the first ones, let go, read again').toEqual(PICTURES.slice(0, 4).map(({ url }) => url))
})

test('a read with no answer and no byte for 5 seconds gives up, the picture drawn from its own address, where one whose bytes keep coming goes on', async () => {
  vi.useFakeTimers()
  try {
    const signal = new AbortController().signal
    answer = () => new Promise((_, refuse) => asked.at(-1)!.init!.signal!.addEventListener('abort', () => refuse(new DOMException('stopped', 'AbortError'))))
    let done = false
    const silent = readPicture('https://a.test/1.jpg', signal).then(read => {
      done = true
      return read
    })
    await vi.advanceTimersByTimeAsync(4_900)
    expect(done, 'waiting still at 4.9 s').toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(done, 'given up at 5 s').toBe(true)
    expect(await silent).toBeUndefined()
    let sent = 0
    answer = async () => new Response(new ReadableStream({
      pull: async controller => {
        await new Promise(resolve => setTimeout(resolve, 3_000))
        if (sent++ < 3) controller.enqueue(new Uint8Array([1]))
        else controller.close()
      },
    }), { headers: { 'content-type': 'image/png' } })
    const slow = readPicture('https://a.test/2.jpg', signal)
    await vi.advanceTimersByTimeAsync(13_000)
    expect(await slow, 'a byte every 3 s for 12 s').toBeInstanceOf(Blob)
  } finally {
    vi.useRealTimers()
  }
})

test('a read under way when its picture leaves the strip\'s window goes on, its bytes kept, so the picture back in the window is read no second time', async () => {
  const late = Promise.withResolvers<void>()
  answer = async url => {
    if (url === PICTURES[3]!.url) await late.promise
    return new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } })
  }
  const host = await draw({ first: 0, last: 3 })
  expect(held!.of(3)?.kind, 'the control: read still').toBe('reading')
  await draw({ first: 8, last: 11 }, host)
  late.resolve()
  await settle()
  await draw({ first: 0, last: 3 }, host)
  expect(held!.of(3)?.kind, 'drawn from the bytes read while it was away').toBe('read')
  expect(asked.filter(({ url }) => url === PICTURES[3]!.url).length, 'read once').toBe(1)
  expect(live.size, 'the window\'s alone hold an object URL').toBe(4)
})
