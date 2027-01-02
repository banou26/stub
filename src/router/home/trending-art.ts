import type { GetReleasingMediaPageSubscription } from '../../generated/graphql'

import { hasCoverImage, isAniListCover } from '../../sources/cover'
import { headerImages, loadedSize, probeImage } from '../../utils/use-cover-url'
import { panel, panelSides } from './trending-motion'

type Card = GetReleasingMediaPageSubscription['mediaPage']['nodes'][number]
export type FeaturedCard = Card & { artwork: string }
export type FrameSize = { width: number, height: number }

/** Qualify for the centre, even when a title is currently just a narrow neighbour. */
export const fillsFrame = (image: FrameSize | undefined, frame: FrameSize) => !!image
  && image.width >= Math.max(640, frame.width) && image.height >= Math.max(270, frame.height)
  && image.width >= image.height * 1.25

export const artUrls = (card: Pick<Card, 'banners' | 'covers'>) =>
  [...new Set(headerImages(card).map(image => image?.url).filter(hasCoverImage))]

// A stalled host must not prevent a later title from filling the opening.
const measure = (url: string, wait: number) => new Promise<FrameSize | undefined>(resolve => {
  const timer = setTimeout(resolve, Math.min(wait, 2500), undefined)
  void probeImage(url).then(size => { clearTimeout(timer); resolve(size) }, () => resolve(undefined))
})

const budget = () => ({ remaining: 24, until: Date.now() + 8000 })

export const fittingArt = async (urls: readonly string[], frame: FrameSize, signal: AbortSignal, limit = budget()) => {
  for (const url of urls) {
    if (signal.aborted) return
    let size = loadedSize(url)
    if (!size) {
      // AniList's separate cover endpoint holds portraits. The ordinary cards
      // can still load them without having to fetch a whole ranking up front.
      if (isAniListCover(url) && url.includes('/cover/')) continue
      const wait = limit.until - Date.now()
      if (wait <= 0 || limit.remaining <= 0) continue
      limit.remaining--
      size = await measure(url, wait)
    }
    if (signal.aborted) return
    if (fillsFrame(size, frame)) return url
  }
}

/** Keep ranking order, regardless of network completion order. Recheck the
 * wider centre if dropping titles reduces the number of neighbours. */
export const featuredArt = async (
  candidates: { id: string, urls: string[] }[], band: FrameSize, signal: AbortSignal,
  sides = panelSides(band.width, candidates.length), limit = budget(),
): Promise<Map<string, string>> => {
  const frame = { width: panel(band.width, sides, 0).width, height: band.height }
  const results = new Map<string, string>()
  for (let i = 0; i < candidates.length && results.size < 7; i += 3) {
    const group = candidates.slice(i, i + 3)
    const urls = await Promise.all(group.map(row => fittingArt(row.urls, frame, signal, limit)))
    if (signal.aborted) return new Map()
    for (const [index, url] of urls.entries()) {
      if (url) results.set(group[index]!.id, url)
      if (results.size === 7) break
    }
  }
  const next = panelSides(band.width, results.size)
  if (next < sides && results.size) {
    return featuredArt(candidates.filter(row => results.has(row.id)), band, signal, next, limit)
  }
  return results
}
