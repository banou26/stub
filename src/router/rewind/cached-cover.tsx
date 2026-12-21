import { createContext } from 'preact'
import { useContext, useLayoutEffect, useRef, useState } from 'preact/hooks'

// Only borrow images that My list already decoded. A normal <img src> can
// contact the publisher again even when that address was recently displayed.
type Artwork = Map<string, HTMLImageElement>
export const RewindCovers = createContext<Artwork>(new Map())
let pending: Artwork | undefined

/** Hand off the visible page only, for one navigation in this document. */
export function rememberCovers(list: Element | null) {
  const images = new Map<string, HTMLImageElement>()
  for (const image of list?.querySelectorAll<HTMLImageElement>('.item .cover img') ?? []) {
    if (image.complete && image.naturalWidth) images.set(image.currentSrc || image.src, image)
  }
  pending = images
  setTimeout(() => { if (pending === images) pending = undefined }, 2000)
}

export function takeCovers() {
  const images = pending
  pending = undefined
  return images
}

/** Draw existing pixels or a placeholder. Cache Storage misses never fall through to a fetch. */
export function CachedCover({ url, title }: { url?: string, title: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const images = useContext(RewindCovers)
  const [drawn, show] = useState(false)
  useLayoutEffect(() => {
    const canvas = ref.current!
    let stopped = false
    show(false)
    const draw = (image: HTMLImageElement | ImageBitmap) => {
      const context = canvas.getContext('2d')
      if (!context || stopped) return
      const width = 'naturalWidth' in image ? image.naturalWidth : image.width
      const height = 'naturalHeight' in image ? image.naturalHeight : image.height
      if (!width || !height) return
      canvas.width = Math.min(width, 640)
      canvas.height = Math.min(960, Math.round(canvas.width * height / width))
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      show(true)
    }
    const load = async () => {
      if (!url) return
      const image = images.get(url)
      if (image) return draw(image)
      const held = await globalThis.caches?.match(url)
      if (!held?.ok || stopped || !/^image\/(avif|jpeg|png|webp)$/i.test(held.headers.get('content-type') ?? '')) return
      const bitmap = await createImageBitmap(await held.blob())
      try { draw(bitmap) } finally { bitmap.close() }
    }
    void load().catch(() => {})
    return () => { stopped = true; canvas.width = 0 }
  }, [url, images])

  return (
    <>
      <canvas ref={ref} className="cover" aria-hidden="true" style={drawn ? undefined : { display: 'none' }}/>
      {!drawn && <span className="cover" aria-hidden="true">{Array.from(title)[0]}</span>}
    </>
  )
}
