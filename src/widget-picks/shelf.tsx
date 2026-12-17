import type { MediaPick } from './data'

import { css } from '@emotion/react'
import { useEffect, useState } from 'preact/hooks'

import { useDetails, type Card } from './catalogue'
import { MAX_PICKS, stubLink } from './data'
import { MESSAGES } from './messages'
import { t } from './words'
import { PADDING, shelfLayout } from './layout'
import { FULL_HEIGHT } from './ui'

const artStyle = css`
  position: relative;
  display: block;
  aspect-ratio: 2 / 3;
  overflow: hidden;
  border-radius: 5px;
  border: 1px solid var(--line);
  background: var(--raised);
  img { position: absolute; inset: 0; inline-size: 100%; block-size: 100%; object-fit: cover; display: block; }
`

/**
 * How long a cover may take to load before Art draws the next one in its place, in milliseconds. A picture that hangs
 * fires neither load nor error. This is the reader's limit for a picture in all (WAIT_MS in
 * ../components/reader/picture-bytes.ts) and not its 5 s with no byte: an image tells nothing of bytes arriving.
 */
export const COVER_WAIT_MS = 15_000

/** Try Stub's ranked covers in order, each for COVER_WAIT_MS at most. A cover given up stays given up. The visible
 * image does the loading, so no probe duplicates the request or sends a different referrer from this isolated frame. */
export const Art = ({ media }: { media?: Card }) => {
  const [failed, setFailed] = useState(new Set<string>())
  const [loaded, setLoaded] = useState<string>()
  const cover = media?.covers.find(image => image.url && !failed.has(image.url))?.url
  const fail = (url: string) => setFailed(previous => new Set(previous).add(url))
  useEffect(() => {
    if (!cover || cover === loaded) return
    const timer = setTimeout(() => fail(cover), COVER_WAIT_MS)
    return () => clearTimeout(timer)
  }, [cover, loaded])
  return (
    <span css={artStyle} aria-hidden="true" data-art={cover ? 'cover' : 'missing'}>
      {cover && <img referrerPolicy="no-referrer" crossOrigin="anonymous" alt="" decoding="async" src={cover}
        onLoad={() => setLoaded(cover)} onError={() => fail(cover)}/>}
    </span>
  )
}

const Tile = ({ uri, open }: { uri: MediaPick, open: (pick: MediaPick) => void }) => {
  const media = useDetails(uri)
  const title = media?.titles.at(0)?.title ?? (media === undefined ? t(MESSAGES.loading) : uri)
  return (
    <li data-pick>
      <a href={stubLink(uri)} title={title}
        onClick={(event) => { event.preventDefault(); open(uri) }}
        onAuxClick={(event) => { if (event.button === 1) { event.preventDefault(); open(uri) } }}>
        <Art media={media ?? undefined}/>
        <span className="title" dir="auto">{title}</span>
      </a>
    </li>
  )
}

/** The frame's own width, which is its panel's: the widget is a document of its own. */
const useWidth = () => {
  const [width, setWidth] = useState(innerWidth)
  useEffect(() => {
    const on = () => setWidth(innerWidth)
    addEventListener('resize', on)
    return () => removeEventListener('resize', on)
  }, [])
  return width
}

const clamp = (lines: number) => css`
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: ${lines};
  overflow: hidden;
`

const shelfStyle = css`
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  li { min-inline-size: 0; }
  a { display: grid; gap: 6px; align-content: start; color: inherit; text-decoration: none; border-radius: 6px; }
  @media (hover: hover) { a:hover > span:first-of-type { border-color: var(--muted); } }
  .title { ${clamp(2)} font-size: 0.78125rem; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; hyphens: auto; }
  &[data-columns='4'] .title { font-size: 0.71875rem; }
  &[data-kind='cards'] a { grid-template-columns: var(--cover) minmax(0, 1fr); align-items: start; gap: 12px; }
  /* Thirteen lines at double text size still leave room for the editor controls. */
  &[data-kind='cards'] .title { -webkit-line-clamp: 13; font-size: 0.9375rem; line-height: 1.35; }

  /* Reserve two lines of text per tile before sizing the cover. Social caps the frame height even at
     larger text sizes. The editor has a 44px button and a 10px gap below the shelf. */
  &[data-kind='tiles'] a {
    font-size: 0.78125rem;
    line-height: 1.3;
    --row: calc((${FULL_HEIGHT} - ${2 * PADDING}px - var(--footer, 0px) + 12px) / var(--rows) - 12px);
  }
  &[data-kind='tiles'] [data-art] {
    justify-self: center;
    inline-size: min(100%, max(24px, (var(--row) - 6px - 2lh) * 2 / 3));
  }
`

/**
 * The picks as a shelf of covers and titles, laid out for their count and the frame's width (`shelfLayout`): at most
 * 12, all of them always shown, so the holder's preview has the rows the page has. A press asks Social to open the
 * work's page in Stub, since the frame may open no tab itself.
 */
export const Shelf = ({ picks: all, open }: { picks: readonly MediaPick[], open: (pick: MediaPick) => void }) => {
  const picks = all.slice(0, MAX_PICKS)
  const layout = shelfLayout(useWidth(), picks.length)
  const columns = layout.kind === 'cards' ? `repeat(${layout.columns}, minmax(0, 360px))` : `repeat(${layout.columns}, ${Math.floor(layout.cover * 100) / 100}px)`
  return (
    <ul css={shelfStyle} data-kind={layout.kind} data-columns={layout.columns}
      style={{ gridTemplateColumns: columns, gap: `12px ${layout.gap}px`, '--cover': `${layout.cover}px`, '--rows': Math.ceil(picks.length / layout.columns) }}>
      {picks.map(uri => <Tile key={uri} uri={uri} open={open}/>)}
    </ul>
  )
}
