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

/** How long a picture's read may take, in milliseconds, before the picture is drawn from its own address instead. */
const WAIT_MS = 15_000

/**
 * The bytes of the picture at `url`, read once through FKN's proxy (../../utils/fetch.ts), which sends no credentials and
 * no Referer, as an object URL the page draws the picture from and reads it from: undefined where the read fails,
 * answers no image, runs past LIMIT bytes or WAIT_MS, or is stopped by `signal`. The caller revokes it.
 */
export const readPicture = async (url: string, signal: AbortSignal): Promise<string | undefined> => {
  const stop = new AbortController()
  const stopped = () => stop.abort()
  signal.addEventListener('abort', stopped)
  const timer = setTimeout(stopped, WAIT_MS)
  try {
    const response = await fetch(url, { signal: stop.signal })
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
      size += part.value.byteLength
      if (size > LIMIT) {
        await reader.cancel().catch(() => {})
        return undefined
      }
      parts.push(part.value as Uint8Array<ArrayBuffer>)
    }
    return stop.signal.aborted ? undefined : URL.createObjectURL(new Blob(parts, { type }))
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stopped)
  }
}

/** A picture's bytes as the strip holds them: being read, read (`url`, their object URL), or none, drawn from its own address. */
export type Bytes = { kind: 'reading' } | { kind: 'read', url: string } | { kind: 'own' }

type Held = { url: string, bytes: Bytes, stop: () => void }

/**
 * The bytes of the strip's pictures from `first` to `last`, those it draws, while `on`: each read once (`readPicture`) as
 * its box comes within the strip's window, and let go as it leaves it, the read stopped or the object URL revoked, as all
 * are when the strip goes or `on` ends. A picture given at another address (`pictures` anew, as fresh addresses are) keeps
 * the bytes it holds or is reading, and one whose read failed is read again at its new one. `of` answers a picture's
 * bytes, none while `on` is false; `fail` gives up a picture's bytes, as the browser could not draw them, so it is drawn
 * from its own address.
 */
export const usePictureBytes = (pictures: readonly { url: string }[], first: number, last: number, on: boolean) => {
  const held = useRef(new Map<number, Held>())
  const [, setRead] = useState(0)
  const redraw = () => setRead(count => count + 1)
  useEffect(() => {
    const kept = held.current
    for (const [index, entry] of kept) {
      if (on && index >= first && index <= last) continue
      entry.stop()
      kept.delete(index)
    }
    if (!on) return
    for (let index = first; index <= last; index++) {
      const { url } = pictures[index]!
      const entry = kept.get(index)
      if (entry && (entry.bytes.kind !== 'own' || entry.url === url)) continue
      entry?.stop()
      const stopping = new AbortController()
      const next: Held = {
        url,
        bytes: { kind: 'reading' },
        stop: () => {
          stopping.abort()
          if (next.bytes.kind === 'read') URL.revokeObjectURL(next.bytes.url)
        },
      }
      kept.set(index, next)
      void readPicture(url, stopping.signal).then(read => {
        if (stopping.signal.aborted) {
          if (read) URL.revokeObjectURL(read)
          return
        }
        next.bytes = read ? { kind: 'read', url: read } : { kind: 'own' }
        redraw()
      })
    }
  }, [first, last, pictures, on])
  useEffect(() => () => {
    for (const entry of held.current.values()) entry.stop()
    held.current.clear()
  }, [])
  return {
    of: (index: number): Bytes | undefined => on ? held.current.get(index)?.bytes : undefined,
    fail: (index: number) => {
      const entry = held.current.get(index)
      if (entry?.bytes.kind !== 'read') return
      URL.revokeObjectURL(entry.bytes.url)
      entry.bytes = { kind: 'own' }
      redraw()
    },
  }
}
