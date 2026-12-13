import type { AnimePick } from './data'

import { css } from '@emotion/react'
import { useEffect, useState } from 'preact/hooks'

import { coverSources, MAX_PICKS, stubLink } from './data'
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
 * A cover from AniList's picture host, `sizes` its drawn width so the browser asks the smallest file that fills it.
 * Asked in CORS mode (a frame Social mounts cross-origin isolated loads no picture without it, since the host sends no
 * Cross-Origin-Resource-Policy), with no cookie and no referrer, and at once: a frame's lazy pictures wait on the
 * page's scrolling, not the frame's. Until it comes, and when it never does, the tile stays a plain surface: the
 * title is drawn beside it or under it.
 */
export const Art = ({ pick, sizes }: { pick: AnimePick, sizes: string }) => {
  const [failed, setFailed] = useState(false)
  const sources = coverSources(pick[0])
  return (
    <span css={artStyle} aria-hidden="true" data-art={failed || !sources ? 'missing' : 'cover'}>
      {sources && !failed && (
        <img referrerPolicy="no-referrer" crossOrigin="anonymous" alt="" decoding="async" sizes={sizes} srcSet={sources.srcSet} src={sources.src}
          onError={() => setFailed(true)}/>
      )}
    </span>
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
export const Shelf = ({ picks: all, open }: { picks: readonly AnimePick[], open: (pick: AnimePick) => void }) => {
  const picks = all.slice(0, MAX_PICKS)
  const layout = shelfLayout(useWidth(), picks.length)
  const columns = layout.kind === 'cards' ? `repeat(${layout.columns}, minmax(0, 360px))` : `repeat(${layout.columns}, ${Math.floor(layout.cover * 100) / 100}px)`
  return (
    <ul css={shelfStyle} data-kind={layout.kind} data-columns={layout.columns}
      style={{ gridTemplateColumns: columns, gap: `12px ${layout.gap}px`, '--cover': `${layout.cover}px`, '--rows': Math.ceil(picks.length / layout.columns) }}>
      {picks.map(pick => (
        <li key={pick[0]} data-pick>
          <a href={stubLink(pick[0])} title={pick[1]}
            onClick={(event) => { event.preventDefault(); open(pick) }}
            onAuxClick={(event) => { if (event.button === 1) { event.preventDefault(); open(pick) } }}>
            <Art pick={pick} sizes={`${Math.ceil(layout.cover)}px`}/>
            <span className="title" dir="auto">{pick[1]}</span>
          </a>
        </li>
      ))}
    </ul>
  )
}
