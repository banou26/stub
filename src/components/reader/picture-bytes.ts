// How "Pages, cut at gaps" reads a chapter's pictures, the one place that decides it.

import { useEffect, useRef, useState } from 'preact/hooks'

import { fetch } from '../../utils/fetch'

/**
 * Whether "Pages, cut at gaps" reads each picture's bytes through FKN, so the page can look for the gaps in it. A browser
 * lets a page read no pixel of a picture another site draws unless that site allows it, and WEBTOON's, Tapas's and Naver
 * Webtoon's image servers allow none (no access-control-allow-origin, measured 2026-12-13). Off, every picture is drawn
 * from its own address and every page overlaps.
 */
export const READ_THROUGH_FKN = true

/** The most bytes a picture is read to, past a tall picture's few MB: one Naver picture measured 242 KB. */
const LIMIT = 16 * 1024 * 1024

/**
 * How long a picture's read may go with no answer and no byte, in milliseconds, and how long it may take in all, before
 * the picture is drawn from its own address instead: its box stays empty while it is read.
 */
const STALL_MS = 5_000
const WAIT_MS = 15_000

/**
 * The most bytes of the pictures read in a visit to a chapter that are kept once they leave the strip's window, the
 * oldest let go first, so a turn back draws them at once rather than reading them again: a chapter of 146 WEBTOON
 * pictures is about 40 MB.
 */
const KEPT = 64 * 1024 * 1024

/**
 * The bytes of the picture at `url`, read once through FKN's proxy (../../utils/fetch.ts), which sends no credentials and
 * no Referer, for the page to draw the picture from and read it from: undefined where the read fails, answers no image,
 * runs past LIMIT bytes, goes STALL_MS with nothing heard or runs past WAIT_MS, or is stopped by `signal`.
 */
export const readPicture = async (url: string, signal: AbortSignal): Promise<Blob | undefined> => {
  const stop = new AbortController()
  const stopped = () => stop.abort()
  signal.addEventListener('abort', stopped)
  const timer = setTimeout(stopped, WAIT_MS)
  let stall = setTimeout(stopped, STALL_MS)
  const heard = () => {
    clearTimeout(stall)
    stall = setTimeout(stopped, STALL_MS)
  }
  try {
    const response = await fetch(url, { signal: stop.signal })
    heard()
    const type = response.headers.get('content-type') ?? ''
    const body = response.body
    if (!response.ok || !type.startsWith('image/') || Number(response.headers.get('content-length') ?? 0) > LIMIT || !body) {
      // a body left open holds FKN's busy token until it is collected
      await body?.cancel().catch(() => {})
      return undefined
    }
    const parts: Uint8Array<ArrayBuffer>[] = []
    let size = 0
    const reader = body.getReader()
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      heard()
      size += part.value.byteLength
      if (size > LIMIT) {
        await reader.cancel().catch(() => {})
        return undefined
      }
      parts.push(part.value as Uint8Array<ArrayBuffer>)
    }
    return stop.signal.aborted ? undefined : new Blob(parts, { type })
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
    clearTimeout(stall)
    signal.removeEventListener('abort', stopped)
  }
}

/** A picture's bytes as the strip holds them: being read, read (`url`, their object URL), or none, drawn from its own address. */
export type Bytes = { kind: 'reading' } | { kind: 'read', url: string } | { kind: 'own' }

// `away` while its picture is out of the strip's window and its bytes still read
type Held = { url: string, bytes: Bytes, away: boolean, stop: () => void }

/**
 * The bytes of the strip's pictures from `first` to `last`, those it draws, while `on`: each read once (`readPicture`)
 * as its box comes within the strip's window, as an object URL revoked as it leaves it, as all are when the strip goes
 * or `on` ends, which stops every read. A read under way goes on as its picture leaves. The bytes read are kept for the
 * visit, up to KEPT of them, so a picture back in the window is drawn from them at once and read no second time. A
 * picture given at another address (`pictures` anew, as fresh addresses are) keeps the bytes it holds or is reading,
 * and one whose read failed is read again at its new one. `of` answers a picture's bytes, none while `on` is false;
 * `fail` gives up a picture's bytes, as the browser could not draw them, so it is drawn from its own address.
 */
export const usePictureBytes = (pictures: readonly { url: string }[], first: number, last: number, on: boolean) => {
  const held = useRef(new Map<number, Held>())
  // the bytes read in this visit, by picture, the oldest first
  const kept = useRef(new Map<number, Blob>())
  const [, setRead] = useState(0)
  const redraw = () => setRead(count => count + 1)
  const keep = (index: number, blob: Blob) => {
    const blobs = kept.current
    blobs.delete(index)
    blobs.set(index, blob)
    let size = 0
    for (const each of blobs.values()) size += each.size
    for (const [old, each] of blobs) {
      if (size <= KEPT) break
      blobs.delete(old)
      size -= each.size
    }
  }
  useEffect(() => {
    const live = held.current
    for (const [index, entry] of live) {
      entry.away = !(index >= first && index <= last)
      if (on && (!entry.away || entry.bytes.kind === 'reading')) continue
      entry.stop()
      live.delete(index)
    }
    if (!on) {
      kept.current.clear()
      return
    }
    // a picture drawn again from the bytes kept, which the strip drew waiting for them
    let again = false
    for (let index = first; index <= last; index++) {
      const { url } = pictures[index]!
      const entry = live.get(index)
      if (entry && (entry.bytes.kind !== 'own' || entry.url === url)) continue
      entry?.stop()
      const blob = kept.current.get(index)
      if (blob) {
        const read = URL.createObjectURL(blob)
        live.set(index, { url, bytes: { kind: 'read', url: read }, away: false, stop: () => URL.revokeObjectURL(read) })
        again = true
        continue
      }
      const stopping = new AbortController()
      const next: Held = {
        url,
        bytes: { kind: 'reading' },
        away: false,
        stop: () => {
          stopping.abort()
          if (next.bytes.kind === 'read') URL.revokeObjectURL(next.bytes.url)
        },
      }
      live.set(index, next)
      void readPicture(url, stopping.signal).then(read => {
        if (stopping.signal.aborted) return
        if (read) keep(index, read)
        if (next.away) {
          if (live.get(index) === next) live.delete(index)
          return
        }
        next.bytes = read ? { kind: 'read', url: URL.createObjectURL(read) } : { kind: 'own' }
        redraw()
      })
    }
    if (again) redraw()
  }, [first, last, pictures, on])
  useEffect(() => () => {
    for (const entry of held.current.values()) entry.stop()
    held.current.clear()
    kept.current.clear()
  }, [])
  return {
    of: (index: number): Bytes | undefined => on ? held.current.get(index)?.bytes : undefined,
    fail: (index: number) => {
      const entry = held.current.get(index)
      if (entry?.bytes.kind !== 'read') return
      URL.revokeObjectURL(entry.bytes.url)
      entry.bytes = { kind: 'own' }
      kept.current.delete(index)
      redraw()
    },
  }
}
