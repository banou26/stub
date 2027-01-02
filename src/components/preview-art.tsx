import { css } from '@emotion/react'
import { useEffect, useRef, useState } from 'preact/hooks'

import { hasCoverImage } from '../sources/cover'
import { loadedSize, probeImage } from '../utils/use-cover-url'

const style = css`
  position: absolute;
  inset: 0 0 auto;
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: 100%;
  pointer-events: none;
  mask-image: linear-gradient(black 70%, transparent);

  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 32%;
  }
  .fill {
    filter: blur(16px) brightness(.6);
    transform: scale(1.15);
  }
  .strip {
    inset: 32% 0 auto;
    height: auto;
    transform: translateY(-32%);
    mask-image: linear-gradient(transparent, black 12%, black 85%, transparent);
  }
  .portrait {
    inset: 0 auto 0 50%;
    width: auto;
    transform: translateX(-50%);
    mask-image: linear-gradient(to var(--inline-end, right), transparent, black 12%, black 88%, transparent);
  }
`

type Images = { banners?: { url: string }[], covers?: { url: string }[] }
type Size = { width: number, height: number }
type Still = { url: string, score: number, fit?: 'strip' | 'portrait' }
const GOOD_FIT = .8
const urls = (images: Images['banners']) => (images ?? []).map(image => image.url).filter(hasCoverImage)

// The smaller scale divided by the larger is the fraction of the image left after a cover crop.
// Beyond the screen's resolution, extra pixels cannot compensate for a worse crop.
const rate = (url: string, size: Size, box: Size): Still => {
  const x = size.width / box.width, y = size.height / box.height
  const visible = Math.min(x, y) / Math.max(x, y)
  const sharpness = Math.min(1, Math.min(x, y) / (globalThis.devicePixelRatio || 1))
  const fit = visible >= 2 / 3 ? undefined : x > y ? 'strip' : 'portrait'
  // When we have to letterbox, prefer using the full width over a narrow poster in the middle.
  const widthUsed = fit === 'portrait' ? visible : 1
  return { url, score: visible * sharpness * widthUsed, fit }
}

/** One expanded card. Keep its best loaded still across partial catalogue answers. */
export const PreviewArt = ({ media, details, ready, slow, requestDetails }: {
  media: Images, details?: Images, ready: boolean, slow: boolean, requestDetails?: () => void
}) => {
  const frame = useRef<HTMLDivElement>(null)
  const tried = useRef(new Set<string>())
  const [failed, fail] = useState<string[]>([])
  const [shown, show] = useState<Still>()
  const banners = new Set([...urls(details?.banners), ...urls(media.banners)])
  const images = [...new Set([...banners, ...urls(media.covers), ...urls(details?.covers)])].filter(url => !failed.includes(url))

  useEffect(() => {
    const slot = frame.current
    if (!ready || !slot?.clientWidth || !slot.clientHeight) return
    const box = { width: slot.clientWidth, height: slot.clientHeight }
    let cancelled = false
    let best = shown && !failed.includes(shown.url) ? shown : undefined
    const consider = (url: string, size?: Size) => {
      if (!size?.width || !size.height) return
      const candidate = rate(url, size, box)
      if (!best || candidate.score > best.score) best = candidate
    }
    // Compare every image already loaded by the shelf, regardless of the request limit.
    for (const url of images) consider(url, loadedSize(url))
    show(best)
    void (async () => {
      const limit = slow ? 1 : 3
      for (const url of images) {
        if (best && (best.score >= GOOD_FIT || !banners.has(url))) break
        if (loadedSize(url)) continue
        if (!tried.current.has(url) && tried.current.size >= limit) continue
        tried.current.add(url)
        const size = await probeImage(url)
        if (cancelled) return
        consider(url, size)
        if (best) show(best)
      }
      if (!slow && tried.current.size < limit && (!best || best.score < GOOD_FIT)) requestDetails?.()
    })()
    return () => { cancelled = true }
  }, [ready, slow, JSON.stringify(images), banners.size, failed, requestDetails])

  return <div css={style} ref={frame}>
    {shown?.fit && <img className="fill" src={shown.url} alt=""/>}
    {shown && <img key={shown.url} data-preview-art className={shown.fit} src={shown.url} alt=""
      onError={() => fail(list => [...list, shown.url])}/>}
  </div>
}
