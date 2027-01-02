import type { TheaterCandidate } from './theater'

import { useEffect, useState } from 'preact/hooks'
import { isSameShow, standsInFor, theaterKey } from './theater'

type Box = { width: number, height: number }
type Options = {
  standIn?: boolean
  box?: Box
  preferred?: (url: string) => boolean
  /** Number of portraits before the optional banner fallbacks. By default all images are portraits. */
  portraitCount?: number
}

const probeResults = new Map<string, Promise<Box | undefined>>()
const loaded = new Map<string, Box>()
const FAILED_PROBE_TTL_MS = 30_000
const UPGRADE = 1.25
const EXTRA_PORTRAITS = 2

/** Reuse the dimensions measured for cards without starting another download. */
export const loadedSize = (url: string) => loaded.get(url)

export const probeImage = (url: string) => {
  const existing = probeResults.get(url)
  if (existing) return existing
  const result = new Promise<Box | undefined>(resolve => {
    const image = new Image()
    image.onload = () => {
      const size = { width: image.naturalWidth, height: image.naturalHeight }
      loaded.set(url, size)
      resolve(size)
    }
    image.onerror = () => {
      setTimeout(() => probeResults.delete(url), FAILED_PROBE_TTL_MS)
      resolve(undefined)
    }
    image.src = url
  })
  probeResults.set(url, result)
  return result
}

const sharpness = (url: string, box: Box) => {
  const size = loaded.get(url)
  return size ? Math.min(size.width / box.width, size.height / box.height) : 0
}

const keeps = (held: string, candidate: string, { box, preferred }: Options, target: number) => {
  if (held === candidate) return true
  if (!box) return false
  const before = sharpness(held, box), after = sharpness(candidate, box)
  if (preferred && preferred(held) !== preferred(candidate)) {
    return after < target && before >= UPGRADE * after
  }
  return before >= target || after < UPGRADE * before
}

type Images = ({ url: string } | null | undefined)[] | null | undefined

/** The images a wide header draws for `media`: its banners, then its covers when none of those loads. */
export const headerImages = (media: { banners?: Images, covers?: Images } | null | undefined) =>
  [...media?.banners ?? [], ...media?.covers ?? []]

/** The media a cover is drawn for. */
export type CoverOwner = Pick<TheaterCandidate, '_id' | 'uri' | 'handles'>

/**
 * The url of the cover to draw for `owner`: the first of `covers` that loads, unless `box` keeps the
 * one drawn.
 *
 * The cover drawn stays while each new owner continues from the one it was drawn for, until a cover
 * of the new owner has loaded, so a later answer with no covers, or only broken ones, never blanks it.
 * An owner continues from the same show (`isSameShow`), and with `standIn` also from the show it is a
 * season drawn in the place of (`standsInFor`), which only a listing's card is. Any other owner, and
 * an owner that has no cover drawn yet, starts from the first of its own covers already known to load,
 * else its first cover, and that is the cover drawn for it.
 *
 * With `box`, the size the cover is drawn at in CSS px, a cover drawn for the same show also stays when
 * another of `covers` loads, unless it is not sharp enough for this screen and the one that loads is
 * markedly sharper (1.25 times). Portrait cards with `preferred` follow the merged order across
 * sources unless that would replace a better image with a thumbnail. If the first portrait is too
 * small, try up to two other portraits. Banners are only for when no portrait loads.
 * Sharpness is the smaller of the width and height ratios of the image to `box` in CSS pixels.
 * Portraits tolerate a small shortfall on dense screens: a 460 px poster at 250 CSS px and 2x
 * is already within the 25% upgrade margin. Other layouts target the full pixel density.
 */
export const useCoverUrl = (
  covers: Images,
  owner: CoverOwner | null | undefined,
  options: Options = {}
) => {
  const { standIn, box, preferred, portraitCount = Infinity } = options
  const seen = new Set<string>()
  let portraits = 0
  for (const [i, cover] of (covers ?? []).entries()) {
    if (cover?.url) seen.add(cover.url)
    if (i < portraitCount) portraits = seen.size
  }
  const urls = [...seen]
  const density = globalThis.devicePixelRatio || 1
  const target = preferred ? Math.max(1, density / UPGRADE) : density
  const key = urls.join('|')
  const [drawn, setDrawn] = useState<{ owner: typeof owner, url?: string }>({ owner })
  const sameShow = (held: typeof owner) => !!owner && !!held && isSameShow(owner, held)
  const continues = (held: typeof owner) => sameShow(held) || (standIn && !!owner && !!held && standsInFor(owner, held))
  const url = (continues(drawn.owner) ? drawn.url : undefined) ?? urls.find(candidate => loaded.has(candidate)) ?? urls[0]

  useEffect(() => {
    let cancelled = false
    setDrawn(drawn => continues(drawn.owner) ? { ...drawn, url: drawn.url ?? url } : { owner, url })
    void (async () => {
      let best: string | undefined
      let limit = urls.length
      for (const [index, candidate] of urls.entries()) {
        if (index >= limit) break
        const available = await probeImage(candidate)
        if (cancelled) return
        if (!available) continue
        if (best && box && sharpness(candidate, box) < UPGRADE * sharpness(best, box)) continue
        if (!best) limit = Math.min(portraits, index + 1 + EXTRA_PORTRAITS)
        best = candidate
        setDrawn(({ owner: prior, url: held }) => {
          const fromBanner = held && index < portraits && urls.indexOf(held) >= portraits
          return { owner, url: held && !fromBanner && sameShow(prior) && keeps(held, candidate, options, target) ? held : candidate }
        })
        if (!preferred || !box || sharpness(candidate, box) >= target) break
      }
    })()
    return () => { cancelled = true }
  }, [key, owner && theaterKey(owner), portraits, box?.width, box?.height, target])

  return url
}
