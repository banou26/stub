import { css } from '@emotion/react'

/** Light drawn behind the strip. Only the horizontal scale changes, so the colours scroll with their panels. */
export const lightStyle = css`
  position: relative;
  min-width: 0;

  & > .ambient {
    position: absolute;
    inset-block: 0;
    inset-inline: calc(50% - 50vw);
    pointer-events: none;
    overflow: clip;
    max-height: var(--ambient-cut, none);
    mask-image: linear-gradient(transparent, #000 min(16rem, 50%), #000 max(50%, 100% - 16rem), transparent);
  }

  /* Clip the next panel before blurring so its colours cannot bleed through a page cut.
     At 30% a white page gives a grey of 77, dark enough for the sidebar's 65% white text. */
  & > .ambient > div {
    height: 100%;
    overflow: clip;
    filter: blur(4.8rem) saturate(1.2) brightness(0.3);
  }

  & > .ambient > div > div {
    width: min(var(--column, 100%), 100%);
    margin: 0 auto;
    scale: calc(var(--spread, 1) * 1.15) 1;
  }

  & > .ambient canvas {
    display: block;
    width: 100%;
    height: 100%;
  }

  & > .ambient .boxes canvas {
    object-fit: contain;
  }

  & > .ambient + .strip {
    position: relative;
    background: #0f0f0f;
  }
`

/**
 * Copy a loaded strip image into the matching margin box. Drawing from the element needs no new request,
 * including for uncached images. A cross-origin canvas can be displayed but its pixels are never read.
 */
export const copyLight = (light: HTMLDivElement | null, index: number, image: HTMLImageElement) => {
  const canvas = light?.children[index]?.querySelector('canvas')
  if (!canvas || !image.naturalWidth || !image.naturalHeight) return
  // Some heights only become known on load, after this box was rendered.
  canvas.parentElement!.style.aspectRatio = image.parentElement!.style.aspectRatio
  const scale = Math.min(1, 160 / image.naturalWidth, 1024 / image.naturalHeight)
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
}
