import type { ComponentChildren } from 'preact'
import type { RouteParams } from '../path'
import type { ChapterAnswer, ChapterPicture, ListedChapter } from '../../sources/reading/pages'
import type { ReadingSite } from '../../sources/reading/sites'
import type { Room } from '../../components/reader/pagination'
import type { ChapterPlatform, ChapterRow } from '../home/units'
import type { Offer } from './log-in'

import { css } from '@emotion/react'
import { ArrowLeft, BookOpen, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Languages, List, LoaderCircle, Maximize, MessageCircle, Minimize, MoveHorizontal, PanelLeftClose, PanelLeftOpen, RotateCw, SunDim } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { defineMessages, useIntl } from 'react-intl'
import { useSubscription } from 'urql'
import { Link, Redirect, useLocation, useParams } from 'wouter'

import { darkSurface } from '../../components/dark-surface'
import { readChapter } from '../../worker'
import { MediaDescriptionContentType } from '../../generated/graphql'
import { ReaderHeader } from '../../components/header'
import MediaTracking from '../../components/media-tracking'
import Reader, { type Place } from '../../components/reader'
import { Pages } from '../../components/reader/pages'
import { atOf, boxOf, columnWidth, PHONE, RETRIES, sameSizes, SIDEBAR, sidebarFits, stepOf, stripLayout, stripWidth } from '../../components/reader/strip'
import { layer } from '../../layers'
import { asksReading } from '../../site'
import { labelsOf } from '../../social/choices'
import { languageName } from '../../sources/catalog'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { readEdition } from '../../sources/reading/links'
import { READING_SITES } from '../../sources/reading/sites'
import { chapterOf as naverChapterOf } from '../../sources/naver/address'
import { chapterOf as tapasChapterOf } from '../../sources/tapas/address'
import { chapterOf } from '../../sources/webtoon/address'
import { readingLogIns } from '../../tracking/site-sessions'
import { READER_MODES, READER_WIDTHS, readReaderAmbient, readReaderDisplay, readReaderMode, readReaderWidth, setReaderAmbient, setReaderDisplay, setReaderMode, setReaderWidth, watchReaderAmbient, watchReaderDisplay, watchReaderMode, watchReaderWidth } from '../../utils/reader-view'
import { useDocumentTitle } from '../../utils/use-document-title'
import { useDisplayTitle } from '../../utils/use-title-preference'
import { useSetting } from '../../utils/use-setting'
import { decodeRouteUri, routeMediaUri } from '../../utils/uri'
import { READER_POSITIONS_KEY } from '../../utils/watch-positions'
import { chapterName, inReader, useChapterList } from '../home/chapters'
import { GET_MEDIA_DETAILS, useAskedAddress, useTrackingSummary } from '../home/media-details'
import { currentMedia } from '../home/modal-media'
import { editionOf } from '../home/units'
import { getRoutePath, Route } from '../path'
import { cancelReset, rowLeft, showRow } from '../scroll-reset'
import { useResume } from '../watch/resume'
import { Choices } from './choices'
import { Discussion } from './discussion'
import { useReadingLiveActivity } from './live-activity'
import { didNotHold, offerOf } from './log-in'
import { chapterFromIndex, shareList } from './naver-index'
import { ChapterPanel } from './panel'
import { createReadingLink, type ReadingLink } from './progress'
import { COUNT_WAIT_MS } from './resolve'
import { showReaderSidebar } from './sidebar'

type Shown = ChapterAnswer | { kind: 'refused' | 'failed' }

// A chapter's page on its platform from its uri alone, for Read on {name} where no row of the book names it
export const ADDRESSES: Partial<Record<ReadingSite['family'], (id: string) => string | undefined>> = {
  webtoon: id => chapterOf(id)?.address,
  tapas: id => tapasChapterOf(id)?.address,
  naver: id => naverChapterOf(id)?.address,
}

// The platforms whose chapter pages name the chapters before and after in the platform's own order, which Previous and
// Next follow alone: their lists are two windows of 20 rows, the first and the newest, whose gap the rows' own order
// would jump
const OWN_ORDER: ReadonlySet<ReadingSite['family']> = new Set(['tapas', 'naver'])

// The platforms whose picture addresses stop answering: Tapas signs each for the hour after its page is read, and
// refuses it past it (2026-12-12), so a picture that fails reads the page afresh for new ones
const EXPIRING: ReadonlySet<ReadingSite['family']> = new Set(['tapas'])

// Each chapter's answer this tab has read, by uri, so Back to one and a Next read ahead draw it at once and nothing is
// asked twice; a failed read is not kept
const kept = new Map<string, ChapterAnswer>()
const indexes = new Map<string, ListedChapter[]>()
const keepChapter = (uri: string, answer: ChapterAnswer) => {
  kept.set(uri, answer.kind === 'pictures' && answer.list ? { ...answer, list: shareList(indexes, answer.list) } : answer)
}

// Back uses the same boxes as the chapter we left. Forget the heights with the chapter's pictures.
const learned = new WeakMap<readonly ChapterPicture[], Map<number, number>>()
const heightsOf = (pictures: readonly ChapterPicture[]) => {
  let heights = learned.get(pictures)
  if (!heights) {
    heights = new Map()
    learned.set(pictures, heights)
  }
  return heights
}

// The fresh reads of chapters' pages for a picture that failed, by uri, while they are read, so a chapter is read one at
// a time
const freshening = new Map<string, Promise<void>>()

// The platforms whose log in this tab ended logged in while the read on the session right after it did not find the
// viewer logged in, for the rest of the visit, and the chapters whose read after such a window is still awaited
const unheld = new Set<string>()
const checking = new Set<string>()

// A platform stub reads on the viewer's session forgets every answer this tab kept of it once that session changed
// (a log in, a sign out, here or in another tab) and once it is turned off, since some were read on that session
const forget = (origin: string) => { for (const uri of kept.keys()) if (uri.startsWith(`${origin}:`)) kept.delete(uri) }
const SESSION_SITES = READING_SITES.filter(({ family }) => readingLogIns[family])
for (const { origin, family } of SESSION_SITES) readingLogIns[family]!.watch(() => forget(origin))
watchDisabledSources(() => {
  const off = readDisabledSources()
  for (const { origin } of SESSION_SITES) if (off.includes(origin)) forget(origin)
})

/** The name the strip's place is kept under on each history entry (`rowLeft`). */
export const PLACE = 'reader'

/** How far into a chapter, by picture, its next one is read ahead, in percent. */
const AHEAD = 85

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const watchResize = (listener: () => void) => {
  addEventListener('resize', listener)
  return () => removeEventListener('resize', listener)
}

const watchFullscreen = (listener: () => void) => {
  document.addEventListener('fullscreenchange', listener)
  return () => document.removeEventListener('fullscreenchange', listener)
}

const WIDTH_NAMES = defineMessages({
  narrow: { id: 'Narrow', defaultMessage: 'Narrow' },
  chapter: { id: 'Chapter width', defaultMessage: 'Chapter width' },
  full: { id: 'Full width', defaultMessage: 'Full width' },
})

const MODE_NAMES = defineMessages({
  scroll: { id: 'Scroll', defaultMessage: 'Scroll' },
  gaps: { id: 'Pages, cut at gaps', defaultMessage: 'Pages, cut at gaps' },
  overlap: { id: 'Pages, overlapping', defaultMessage: 'Pages, overlapping' },
  image: { id: 'Pages, one picture each', defaultMessage: 'Pages, one picture each' },
})

const button = `
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.8rem;
  min-height: 4.4rem;
  padding: 0 1.4rem;
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 0.6rem;
  background: rgba(255, 255, 255, 0.06);
  color: #fff;
  font: inherit;
  font-size: 1.4rem;
  font-weight: 600;
  cursor: pointer;

  &:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }

  &.primary {
    padding: 0 2rem;
    border-color: #fff;
    background: #fff;
    color: #000;
    font-weight: 700;
  }
  &.primary:hover { background: rgba(255, 255, 255, 0.85); color: #000; }
`

const ring = `
  &:focus-visible {
    outline: 2px solid rgba(255, 255, 255, 0.8);
    outline-offset: 2px;
  }
`

const unseen = `
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
`

/** The reading page's look, which a book's own address (./book.tsx) draws its waiting box and its line in too. */
export const style = css`
  ${darkSurface}
  background: #0f0f0f;
  --top: 6.4rem;
  --bar: 7.6rem;
  --bottom: var(--bar);
  min-height: 100vh;
  padding-top: var(--top);

  /* the strip keeps its own place (components/reader): the browser's anchoring would move the window back down after
     holding it at the end of a page that got shorter as what is under the strip draws, a move the reader takes for the
     viewer's. Chromium reads it on the body, not on the root element (measured 2026-12-12) */
  body:has(&) {
    overflow-anchor: none;
  }

  &.with-bottom {
    padding-bottom: calc(var(--bottom) + env(safe-area-inset-bottom, 0px));
  }

  /* each picture a page from the window's top, the bars over it as over the strip */
  &.one-each:not(.with-side) {
    padding-top: 0;
  }

  /* and while they show, the picture whole between them */
  &.one-each:not(.with-side):not(.bars-gone) :is(.strip > li > img, .ambient canvas) {
    box-sizing: border-box;
    padding-block-start: calc(var(--fkn-inset-top, 0px) + var(--top));
  }
  &.one-each.with-bottom:not(.bars-gone) :is(.strip > li > img, .ambient canvas) {
    box-sizing: border-box;
    padding-block-end: calc(var(--bottom) + env(safe-area-inset-bottom, 0px));
  }

  & > .bar {
    position: fixed;
    inset-inline: 0;
    z-index: ${layer.header};
    background: #0f0f0f;
    transition: translate 0.15s ease-out;

    @media (prefers-reduced-motion: reduce) {
      transition: none;
    }

    & > div {
      display: flex;
      align-items: center;
      gap: 2rem;
      max-width: 120rem;
      height: 100%;
      margin: 0 auto;
      padding: 0 2.4rem;
    }
  }

  .bar.top > .reader-nav {
    max-width: 164rem;
    gap: 1.6rem;
    padding-inline: 2.4rem;

    h1 { border-inline-start: 1px solid rgba(255, 255, 255, 0.15); padding-inline-start: 1.6rem; }
    .book { gap: 0.4rem; }
    .book svg { display: block; flex: none; width: 1.5rem; height: 1.5rem; }
    .book svg:dir(rtl) { scale: -1 1; }

    @media (max-width: 1099px) {
      gap: 0.8rem;
      padding-inline: 1.2rem;
    }
    @media (max-width: ${PHONE}px) {
      gap: 0;
      padding-inline: 0.4rem;
      h1 { padding: 0; border: none; gap: 0; }
      .book svg { width: 2.4rem; height: 2.4rem; }
      .place { margin-inline: 0.3rem; }
    }
  }

  .top {
    top: var(--fkn-inset-top, 0px);
    height: var(--top);
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  }

  .bottom {
    bottom: 0;
    padding-bottom: env(safe-area-inset-bottom, 0px);
    border-top: 1px solid rgba(255, 255, 255, 0.08);

    /* at least its own height, and taller to hold a step whose name takes a third line at 769 px: a long name in
       Montserrat, such as the pseudo-language's, or Greek, which Montserrat has no glyph for, in a wider fallback (DejaVu
       Sans on Linux) */
    & > div {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      height: auto;
      min-height: var(--bar);
    }

    .step {
      justify-self: start;
    }

    .step.next {
      grid-column: 3;
      justify-self: end;
    }
  }

  &.publisher-reader .bottom > div {
    grid-template-columns: minmax(0, 1fr) minmax(0, auto) minmax(0, 1fr);
    @media (max-width: ${PHONE}px) {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      .step .word { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    }
  }

  .tools {
    grid-column: 2;
    display: flex;
    gap: 0.8rem;

    & > .button[aria-expanded='true'] {
      border-color: rgba(255, 255, 255, 0.3);
      background: rgba(255, 255, 255, 0.14);
    }

    & > .button[aria-disabled='true'] {
      opacity: 0.5;
      background: rgba(255, 255, 255, 0.06);
      cursor: default;
    }

    .down {
      margin-inline-start: -0.2rem;
      opacity: 0.7;
    }

    .label {
      display: none;
    }

    .display > svg:dir(rtl) {
      scale: -1 1;
    }
  }

  /* the display button is its icon alone in the bar, its words in a tooltip, and so is Reading, beside a wide screen's
     longest words and among a phone's tabs, whose words it leaves the room; Width and Full screen are, short of room for
     both chapters' names */
  .bottom .tools > .light[aria-checked='true'] {
    border-color: rgba(255, 255, 255, 0.6);
    background: rgba(255, 255, 255, 0.14);
  }

  .bottom .tools > :is(.display, .reading, .light, .discuss) > span {
    ${unseen}
  }
  /* Leave the step names room beside Comments and Ambient mode. The buttons keep a
     44 px target even when just the icon shows. */
  @media (min-width: ${PHONE + 1}px) {
    .bottom > div {
      max-width: 140rem;
      padding-inline: 1.2rem;
      gap: 1rem;
    }
    .bottom .step { padding-inline: 1rem; gap: 0.6rem; }
    .bottom .tools > .button { padding-inline: 1.1rem; }

    @media (max-width: 960px) {
      .bottom > div { padding-inline: 0.8rem; gap: 0.6rem; }
      .bottom .tools { gap: 0.4rem; }
      .bottom .step {
        padding: 0.4rem 0.6rem;
        gap: 0.4rem;
        & > svg { width: 2rem; height: 2rem; }
      }
    }
  }
  @media (max-width: 1300px) {
    .bottom .tools > .full > span {
      ${unseen}
    }
  }
  @media (max-width: 1100px) {
    .bottom .tools > .width > span {
      ${unseen}
    }
  }

  /* the controls in a column at the strip's start side, under stub's header, in sight as the strip scrolls */
  &.with-side {
    --top: var(--stub-header-height);
    --bottom: 0px;
    --side: ${SIDEBAR}rem;
    display: grid;
    grid-template-columns: minmax(var(--side), 1fr) min(var(--column, 80rem), 100%) minmax(0, 1fr);
    align-content: start;

    & > * {
      grid-column: 2;
    }

    & > .side {
      grid-column: 1;
      grid-row: 1 / span 3;
    }
  }

  &.lit { overflow-x: clip; }

  .side {
    /* On short screens reclaim the outer margins for the two added controls. */
    --clearance: clamp(0.8rem, 50vh - 35rem, 2.4rem);
    position: sticky;
    z-index: ${layer.readerPage};
    top: calc(var(--fkn-inset-top, 0px) + var(--top) + var(--clearance));
    align-self: start;
    justify-self: end;
    display: flex;
    flex-direction: column;
    gap: 1.6rem;
    width: 21rem;
    max-height: calc(100vh - var(--fkn-inset-top, 0px) - var(--top) - 2 * var(--clearance));
    margin-inline-end: 2.4rem;
    overflow-y: auto;

    .head {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }

    h1 {
      gap: 0.6rem;
      line-height: 1.3;
    }

    h1 > .chapter {
      white-space: normal;

      .number {
        display: block;
        font-size: 2rem;
      }
    }

    .book {
      order: -1;
    }

    .list {
      display: flex;
      flex-direction: column;
      padding: 0.6rem;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 1rem;
      background: rgb(22, 22, 24);

      &:empty {
        display: none;
      }
    }

    /* a control a row, but Reading, its icon alone beside Width, so the column is no taller for it */
    .tools {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0 0.4rem;
      margin-block: 0.6rem;
      padding-block: 0.6rem;
      border-block: 1px solid rgba(255, 255, 255, 0.08);

      &:first-child {
        margin-block-start: 0;
        border-block-start: none;
      }
      &:last-child {
        margin-block-end: 0;
        border-block-end: none;
      }

      .label {
        display: inline;
      }
      .label + span {
        margin-inline-start: auto;
        font-size: 1.3rem;
        color: rgba(255, 255, 255, 0.65);
      }
      .down {
        display: none;
      }
    }

    .list :is(.button, .step) {
      justify-content: flex-start;
      gap: 1rem;
      max-width: none;
      min-height: 4.4rem;
      margin: 0;
      padding: 0 1.1rem;
      border: none;
      border-radius: 0.5rem;
      background: none;
      color: rgba(255, 255, 255, 0.85);
      font-size: 1.4rem;
      font-weight: 600;
      text-align: start;
      white-space: normal;

      &:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }

      & > svg {
        flex-shrink: 0;
        order: -1;
        width: 2rem;
        height: 2rem;
      }
    }

    .tools > * {
      grid-column: 1 / -1;
    }

    .light .knob {
      flex: 0 0 auto;
      width: 3.2rem;
      height: 1.8rem;
      box-sizing: border-box;
      margin-inline-start: auto;
      border: 2px solid rgba(255, 255, 255, 0.6);
      border-radius: 1rem;

      &::after {
        display: block;
        content: '';
        width: 1rem;
        height: 1rem;
        margin: 0.2rem;
        border-radius: 50%;
        background: #fff;
      }
    }
    .light[aria-checked='true'] .knob {
      background: #fff;
      &::after {
        margin-inline-start: auto;
        background: #0f0f0f;
      }
    }

    .tools > .width {
      grid-column: 1;
    }

    .list .tools > .reading {
      grid-column: 2;
      justify-content: center;
      min-width: 4.4rem;
      padding: 0;

      & > span {
        ${unseen}
      }
    }

    .list .step {
      min-height: 5.2rem;

      .label {
        font-size: 1.4rem;
        font-weight: 600;
      }
    }
  }

  /* a bar comes back for a control the keyboard reaches, never for the heading the focus goes to after Next, and both
     stay while a menu of theirs is open. The top bar also stays while its search field has the focus, however it got
     it, as a field typed in must stay in sight */
  &.bars-gone:not(:has(.bar [aria-expanded='true'])) .top:not(:has(:is(a, button):focus-visible, input:focus)) {
    translate: 0 calc(-100% - var(--fkn-inset-top, 0px));
  }
  &.bars-gone:not(:has(.bar [aria-expanded='true'])) .bottom:not(:has(:is(a, button):focus-visible)) {
    translate: 0 100%;
  }

  h1 {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.3rem;
    min-width: 0;
    margin: 0;
    font-size: 1.6rem;
    font-weight: 600;
    line-height: 1.22;
    outline: none;
  }

  h1 > .chapter {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;

    .number {
      margin-inline-end: 0.8rem;
      font-weight: 700;
    }
  }

  .book {
    display: flex;
    align-items: center;
    max-width: 100%;
    font-size: 1.4rem;
    font-weight: 500;
    color: rgba(255, 255, 255, 0.65);

    & > span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    & > svg {
      display: none;
    }
    ${ring}
  }

  .place {
    flex-shrink: 0;
    font-size: 1.4rem;
    font-weight: 600;
    color: rgba(255, 255, 255, 0.75);
    font-variant-numeric: tabular-nums;
  }

  .button {
    ${button}
    ${ring}
    white-space: nowrap;
  }

  .step {
    display: inline-flex;
    align-items: center;
    gap: 1rem;
    min-width: 0;
    max-width: 26rem;
    min-height: 5.6rem;
    padding: 0.8rem 1.6rem;
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 1rem;
    background: rgb(28, 28, 30);
    color: #fff;

    &:hover { background: rgb(34, 34, 37); color: #fff; }
    ${ring}

    & > svg {
      flex-shrink: 0;
      width: 2.6rem;
      height: 2.6rem;
    }

    & > span {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
      min-width: 0;
    }

    .label {
      font-size: 1.5rem;
      font-weight: 700;
      overflow-wrap: anywhere;
    }

    .target {
      overflow: hidden;
      font-size: 1.2rem;
      color: rgba(255, 255, 255, 0.65);
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .word {
      display: none;
    }

    &.next {
      justify-content: flex-end;
      margin-inline-start: auto;
      text-align: end;
    }
  }

  .waiting {
    width: min(var(--column, 80rem), 100%);
    height: calc(100vh - var(--top));
    margin: 0 auto;
    background: rgb(38, 38, 40);
  }

  .line {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2rem;
    width: min(var(--column, 80rem), calc(100% - 3.2rem));
    min-height: 34rem;
    margin: 0.8rem auto 4rem;
    padding: 3.2rem 2.4rem;
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 1rem;
    background: rgb(28, 28, 30);
    text-align: center;

    & > p {
      margin: 0;
      font-size: 1.6rem;
      font-weight: 600;
    }

    & > div {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 1.2rem;
    }

    & .button[aria-disabled='true'] {
      opacity: 0.6;
      cursor: default;
    }

    .spin {
      animation: line-spin 1s linear infinite;
    }
    @keyframes line-spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) {
      .spin { animation: none; }
    }
  }

  .end {
    display: flex;
    flex-direction: column;
    gap: 2.4rem;
    width: min(var(--column, 80rem), 100%);
    margin: 0 auto;
    padding: 3.2rem 0 2.4rem;

    &:empty {
      padding-bottom: 0;
    }

    & > .next-row {
      display: flex;
      gap: 1.2rem;
    }

    & > .next-row > .step {
      flex-shrink: 0;
      max-width: none;
    }

    & > .step {
      align-self: flex-start;
    }

    & > .others {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1.2rem;

      & > .step {
        max-width: none;
        margin: 0;
      }
    }

    & > .out {
      align-self: center;
    }
  }

  .card {
    flex: 1;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 1.6rem;
    min-width: 0;
    padding-block: 1.2rem;
    padding-inline: 1.2rem 2rem;
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 1rem;
    background: rgb(28, 28, 30);
    color: #fff;

    &:hover { background: rgb(34, 34, 37); color: #fff; }
    ${ring}

    & > img, & > .picture {
      display: block;
      height: 9.6rem;
      aspect-ratio: 3 / 2;
      object-fit: cover;
      border-radius: 0.6rem;
      background: rgb(45, 45, 45);
    }

    & > span {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
      min-width: 0;
      line-height: 1.25;
    }

    .label {
      font-size: 1.3rem;
      font-weight: 600;
      color: rgba(255, 255, 255, 0.65);
    }

    .number {
      font-size: 2rem;
      font-weight: 700;
    }

    .title {
      overflow-wrap: anywhere;
      font-size: 1.5rem;
    }

    & > svg {
      width: 2.8rem;
      height: 2.8rem;
    }
  }

  .tracking {
    width: min(var(--column, 80rem), 100%);
    margin: 0 auto;
    padding-bottom: 4rem;
  }

  .tracking .tracking-compact {
    margin-top: 0;
  }

  @media (max-width: ${PHONE}px) {
    --bar: 6.8rem;

    & > .bar > div {
      gap: 0.8rem;
      padding-block: 0;
      padding-inline: 0.4rem 1.2rem;
    }

    h1 {
      flex-direction: row;
      align-items: center;
      font-size: 1.4rem;
    }

    h1 > .chapter {
      flex: 1;
    }

    /* the book's link is an arrow before the chapter's name, named by the book's title */
    .book {
      order: -1;
      flex-shrink: 0;
      justify-content: center;
      width: 4.4rem;
      height: 4.4rem;
      color: #fff;

      & > svg {
        display: block;
      }
      & > svg:dir(rtl) {
        scale: -1 1;
      }
      & > span {
        ${unseen}
      }
    }

    /* tabs of an icon over one word, Previous and Next at the ends, the step's own words for a screen reader alone; each
       as wide as its word, the room left shared, so a long word takes the room a language code and Reading's icon leave */
    .bottom > div {
      grid-template-columns: repeat(5, minmax(4.4rem, auto));

      &:has(.discuss) {
        grid-template-columns: repeat(6, minmax(4.4rem, auto));
        gap: 0;
        padding-inline: 0;

        @media (max-width: 359px) {
          .tools > .chapters { font-size: 1.1rem; }
        }
      }
      gap: 0.4rem;
      padding: 0 0.8rem;
    }

    .bottom :is(.step, .tools > .button) {
      flex-direction: column;
      justify-content: center;
      justify-self: stretch;
      gap: 0.3rem;
      min-width: 0;
      max-width: none;
      margin: 0;
      padding: 0;
      border: none;
      border-radius: 0.8rem;
      background: none;
      font-size: 1.2rem;
      font-weight: 600;

      &[aria-expanded='true'] {
        background: rgba(255, 255, 255, 0.14);
      }

      & > svg {
        order: -1;
        width: 2.4rem;
        height: 2.4rem;
      }
    }

    .bottom .step {
      & > span:not(.word) {
        ${unseen}
      }
      & > .word {
        display: block;
      }
      &.next {
        grid-column: auto / -1;
      }
    }

    .tools {
      display: contents;

      & > :first-child {
        grid-column-start: 2;
      }
      & > .button > span {
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .down {
        display: none;
      }
    }

    /* a phone's bar draws none of these, which the scripts drop only when the first frame at the new width runs their
       listeners: a layout read before then found them on a second line, the bar 113 or 117 px tall instead of 69
       (Chromium, measured 2026-12-18) */
    .bottom .tools > :is(.width, .full, .light, .display) {
      display: none;
    }

    .step .label {
      font-size: 1.4rem;
    }

    .end {
      gap: 1.6rem;
      padding: 2.4rem 1.6rem 1.6rem;

      & > .next-row > .step {
        flex: 0 0 10.4rem;
        flex-direction: column;
        justify-content: center;
        padding: 1.2rem 0.6rem;
        text-align: center;

        & > span {
          align-items: center;
        }
      }

      & > .others {
        gap: 0.8rem;
      }

      & > .others > .step {
        gap: 0.6rem;
        padding: 0.8rem 1rem;
      }
    }

    .tracking {
      padding: 0 1.6rem 2.4rem;
    }

    .card {
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 1rem;
      padding: 1rem;

      & > img, & > .picture {
        grid-column: 1 / -1;
        width: 100%;
        height: auto;
      }
    }
  }
`

/** A link to a chapter, `label` over its `target`; on a phone's bar, `word` alone under its icon. */
export const Step = ({ href, label, target, word, next = false, onClick }: { href: string, label: string, target: string, word?: string, next?: boolean, onClick?: () => void }) => (
  <Link className={next ? 'step next' : 'step'} href={href} onClick={onClick}>
    {next ? undefined : <ChevronLeft aria-hidden="true"/>}
    <span><span className="label">{label}</span><span className="target">{target}</span></span>
    {word ? <span className="word" aria-hidden="true">{word}</span> : undefined}
    {next ? <ChevronRight aria-hidden="true"/> : undefined}
  </Link>
)

/** The chapter picker in the strip, sidebar or publisher bar. */
export const ChaptersButton = ({ open, toggle }: { open: boolean, toggle: () => void }) => {
  const intl = useIntl()
  return (
    <button type="button" className="button chapters" aria-haspopup="dialog" aria-expanded={open} onClick={toggle}>
      <List size={20} aria-hidden="true"/><span>{intl.formatMessage({ id: 'Chapters#list heading', defaultMessage: 'Chapters', description: 'list heading' })}</span>
    </button>
  )
}

/** Fullscreen the entire reader so its own chapter controls remain available. */
export const ReaderFullscreen = () => {
  const intl = useIntl()
  const full = useSetting(() => Boolean(document.fullscreenElement), watchFullscreen)
  const label = full ? intl.formatMessage({ id: 'Exit full screen', defaultMessage: 'Exit full screen' }) : intl.formatMessage({ id: 'Full screen', defaultMessage: 'Full screen' })
  if (!document.fullscreenEnabled) return null
  return (
    <button type="button" className="button full" title={label} onClick={() => void (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}>
      {full ? <Minimize size={20} aria-hidden="true"/> : <Maximize size={20} aria-hidden="true"/>}<span>{label}</span>
    </button>
  )
}

/**
 * A chapter of a book in stub's reader, at `/read/<book>/<chapter uri>`: its pictures read from the chapter's uri alone,
 * the book's details and chapter rows asked at once beside them. A failed read is asked again afresh as RETRIES says
 * before its line shows. The edition being read gives the previous and next chapters, on Tapas and Naver those its page names
 * where a row holds them; at its end the next one waits as a card, or, at the edition's newest, the next chapter in each
 * other edition the reader opens. The platform turned off, here or anywhere the setting follows, stops the chapter at
 * once.
 */
const Chapter = () => {
  const intl = useIntl()
  const params = useParams<RouteParams['READ']>()
  const [, navigate] = useLocation()
  const bookUri = routeMediaUri(params.bookUri)
  const chapterUri = decodeRouteUri(params.chapterUri)
  const origin = chapterUri.slice(0, Math.max(0, chapterUri.indexOf(':')))
  const site = READING_SITES.find(row => row.origin === origin)
  const name = site?.name ?? origin
  const disabled = useSetting(readDisabledSources, watchDisabledSources)
  const off = disabled.includes(origin)
  const opens = (item: ChapterPlatform) => inReader(item) && !disabled.includes(item.origin)
  const width = useSetting(readReaderWidth, watchReaderWidth)
  const windowWidth = useSetting(() => innerWidth, watchResize)
  const windowHeight = useSetting(() => innerHeight, watchResize)
  const display = useSetting(readReaderDisplay, watchReaderDisplay)
  const ambient = useSetting(readReaderAmbient, watchReaderAmbient)
  const mode = useSetting(readReaderMode, watchReaderMode)

  const asked = useAskedAddress(bookUri, undefined)
  const [{ data, operation }] = useSubscription({
    query: GET_MEDIA_DETAILS,
    variables: { input: { ...asked, details: true }, descriptionInput: { type: MediaDescriptionContentType.Html }, details: true },
    pause: !asked.uri,
  })
  const book = currentMedia({ data, operation }, asked.uri)
  const bookTitle = useDisplayTitle(book?.titles)?.title
  const tracked = useTrackingSummary(book?.uri, book?.categories)
  const { rows, settled } = useChapterList(asked, tracked, true)
  const refused = useRef(new Set<string>())
  // A window stays busy across chapter changes. On its own chapter, a list that answers
  // after the reader pressed Log in must let the window and the ensuing read finish first.
  const [opening, setOpening] = useState<{ uri: string, kind: Exclude<Offer, 'link'> }>()
  const landing = useRef<string | undefined>(undefined)

  const [retried, setRetried] = useState<{ uri: string }>()
  const [answer, setAnswer] = useState<{ uri: string, shown: Shown }>()
  const own = answer?.uri === chapterUri ? answer.shown : undefined
  const known = kept.get(chapterUri)
  const result: Shown | undefined = off ? undefined : own?.kind !== 'failed' && known ? known : own
  const declined = result?.kind === 'not-opened' || result?.kind === 'gone'
  // Only the platform's answer rules it out, for this visit. A failed request still offers Retry.
  if (declined) refused.current.add(chapterUri)
  if (result?.kind === 'pictures') refused.current.delete(chapterUri)
  const index = result?.kind === 'pictures' && result.list
  const held = (uri: string | undefined) => uri && rows
    ? editionOf(rows, uri, opens, refused.current) ?? (index ? chapterFromIndex(rows, index, uri) : undefined)
    : undefined
  const edition = held(chapterUri)
  const preferred = edition?.preferred.uri
  const chosen = opening?.uri === chapterUri || (!result && landing.current === chapterUri)
  const replacement = !off && !chosen && (!result || declined) && preferred !== chapterUri ? preferred : undefined

  // On a direct link the chapter can answer before the lists. Give a second platform time to
  // supply this translation before showing the sign-in offer. A stalled list cannot hold it forever.
  const waiting = declined && !settled && !replacement && (!edition || !book?.streamingLinks || book.streamingLinks.some(link => {
    const other = readEdition(link.url)
    return other && other.origin !== origin && other.language === edition.platform.language && !disabled.includes(other.origin)
  }))
  const [late, setLate] = useState<string>()
  useEffect(() => {
    setLate(undefined)
    if (!waiting) return
    const timer = setTimeout(() => setLate(chapterUri), COUNT_WAIT_MS)
    return () => clearTimeout(timer)
  }, [chapterUri, waiting])
  const shown = replacement || (waiting && late !== chapterUri) ? undefined : result
  useEffect(() => {
    if (replacement) {
      navigate(getRoutePath(Route.READ, { bookUri: params.bookUri, chapterUri: replacement }), { replace: true })
      return
    }
    if (off) return
    const cached = kept.get(chapterUri)
    if (cached) {
      // Read-ahead can finish between the first render and this effect. Updating the map alone leaves the strip waiting.
      if (!known) setAnswer({ uri: chapterUri, shown: cached })
      return
    }
    let left = false
    void (async () => {
      for (const [index, pause] of [0, ...RETRIES.chapter].entries()) {
        if (pause) await wait(pause)
        // a chapter the viewer opened, which its platform's own session reads where the signed out read did not open it
        const read = left ? undefined : await readChapter(chapterUri, retried?.uri === chapterUri || index > 0, true).catch(() => undefined)
        if (left) return
        if (read) {
          if (read.kind !== 'refused') keepChapter(chapterUri, read)
          if (checking.delete(chapterUri) && didNotHold(read)) unheld.add(origin)
          return setAnswer({ uri: chapterUri, shown: read })
        }
      }
      setAnswer({ uri: chapterUri, shown: { kind: 'failed' } })
    })()
    return () => { left = true }
  }, [chapterUri, retried, off, replacement])

  // where the reader is, its `top` kept on the history entry: a chapter opens there on Back, at the place a switch of
  // edition carries (`switched`), else at its top, and its strip drawn again opens where it was. Its `time` is the same
  // place by picture (`placeOf`), in the link's thousandths, unknown until the strip tells it but where a switch hands
  // it over
  const place = useRef<{ top: number, time?: number }>({ top: 0 })
  const switched = useRef<{ top: number, time?: number } | undefined>(undefined)
  const opened = useRef<string | undefined>(undefined)
  if (opened.current !== chapterUri) {
    opened.current = chapterUri
    place.current = switched.current ?? { top: rowLeft(PLACE) ?? 0 }
  }
  useEffect(() => showRow(PLACE, () => place.current.top), [])

  const root = useRef<HTMLDivElement>(null)
  // set while the move a seek made is not told yet, which is the reader's own, as the link reads it
  const sought = useRef(false)
  // how the strip is laid out for a seek, which the link's own `scroll` reads as it is when it seeks: each picture's
  // box a page tall in "Pages, one picture each", and the room stub's header takes over a page
  const view = useRef<{ page?: number, inset: number }>({ inset: 0 })
  // the chapter as the watch page's rules read a player, one per strip, made in the render that draws it, as the
  // Reader's first place is where the link starts; it is resumed at the place the page already knows (`start`), else
  // at the chapter's kept one
  const reading = useMemo(() => shown?.kind === 'pictures'
    ? {
      start: place.current.time,
      link: createReadingLink({
        landed: place.current.top > 0,
        // a strip that already reads `time` stays, so a seek there leaves the next move the viewer's
        scroll: time => {
          const strip = root.current?.querySelector('ol.strip')
          if (!strip) return
          const { top, width } = strip.getBoundingClientRect()
          const { page, inset } = view.current
          const { edges, progress } = stripLayout(shown.pictures, width, heightsOf(shown.pictures), page)
          if (Math.round(progress(inset - top, innerHeight - inset) * 1000) === time) return
          sought.current = true
          // a box is a page: the one holding the place
          const at = page === undefined ? atOf(edges, time / 1000, innerHeight - inset) : edges[boxOf(time, shown.pictures.length)]!
          scrollTo({ top: scrollY + top - inset + at, behavior: 'instant' })
        },
      }),
    }
    : undefined, [chapterUri, shown?.kind === 'pictures'])
  const link = reading?.link
  // in a layout effect declared before every hook that listens to the link: a chapter changed in the page runs it before
  // any effect's cleanup, the tracking row's among them, and the page leaving runs this component's cleanups in order,
  // so each still hears the scroll it reports as it goes
  useLayoutEffect(() => () => link?.dispose(), [link])
  useResume(link, chapterUri, edition?.addresses ?? [chapterUri], false, reading?.start, READER_POSITIONS_KEY, true)
  useReadingLiveActivity(link, chapterUri, {
    uri: book?.uri,
    title: bookTitle,
    cover: book?.covers.at(0)?.url,
    categories: book?.categories,
    type: book?.type,
    countryOfOrigin: book?.countryOfOrigin,
    labels: labelsOf(book),
  }, edition?.row.number)
  useEffect(() => {
    if (!link) return
    const away = () => link.hidden(document.visibilityState === 'hidden')
    away()
    document.addEventListener('visibilitychange', away)
    addEventListener('keydown', link.acted)
    addEventListener('pointerdown', link.acted)
    return () => {
      document.removeEventListener('visibilitychange', away)
      removeEventListener('keydown', link.acted)
      removeEventListener('pointerdown', link.acted)
    }
  }, [link])
  const [at, setAt] = useState<{ uri: string, percent: number }>()
  const percent = at?.uri === chapterUri ? at.percent : undefined
  const [bars, setBars] = useState(true)
  const [openPanel, setPanel] = useState<'chapters' | 'comments'>()
  const discussion = shown?.kind === 'pictures' && edition
    ? edition.row.platforms.flatMap(item => item.uri && opens(item) ? [item.uri] : [])
    : []
  const panel = openPanel === 'chapters' ? Boolean(rows?.length) : openPanel === 'comments' && discussion.length > 0
  const inlineFocus = useRef(false)
  // whether the mouse is over the strip, unknown until it moves: crossing the strip's edge hides the bars going in and
  // brings them back coming out, and a move on either side changes nothing, so a click or a scroll up keeps them until
  // the next crossing. Moves alone count, as a mouse resting still gets over and out events when the chapter changes
  // under it, which are no crossing
  const overPicture = useRef<boolean | undefined>(undefined)
  const crossing = (over: boolean) => {
    if (overPicture.current === over) return
    overPicture.current = over
    setBars(!over)
  }
  const panelOpener = useRef<string | undefined>(undefined)
  const closePanel = () => {
    panelOpener.current = openPanel === 'comments'
      ? inlineFocus.current ? '[data-discussion] .location' : ':is(.side, .bar) .discuss'
      : ':is(.side, .bar) .chapters'
    inlineFocus.current = false
    setPanel(undefined)
    setBars(true)
  }
  // FloatingFocusManager removes inert in passive cleanup, after the layout effects.
  useEffect(() => {
    if (openPanel || !panelOpener.current) return
    if (document.activeElement === document.body) root.current?.querySelector<HTMLElement>(panelOpener.current)?.focus({ preventScroll: true })
    panelOpener.current = undefined
  }, [openPanel])
  const moved = (where: Place) => {
    const { top, progress, by } = where
    link?.place(where)
    place.current = { top, time: Math.round(progress * 1000) }
    const percent = progress === 1 ? 100 : Math.min(99, Math.round(progress * 100))
    setAt(at => at?.uri === chapterUri && at.percent === percent ? at : { uri: chapterUri, percent })
    // by the window's own move, the viewer's or not: a scroll bar dragged up brings the bars back as a wheel does, and a
    // move down takes them away but with the mouse off the picture, on its way to a bar. In a page mode the window moves
    // as the pages turn, whose own rule the bars follow (`turned`)
    if (by && !sought.current && !paged) setBars(by < 0 || overPicture.current === false)
    sought.current = false
  }
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
  const chapterWidth = shown?.kind === 'pictures' ? columnWidth(shown.pictures) : undefined
  const column = stripWidth(width, chapterWidth ?? 80 * rem, windowWidth)
  const roomy = sidebarFits(windowWidth, windowHeight, column, rem)
  const side = roomy && display === 'sidebar'
  // At Full width leave the switch disabled where the chapter's own width would have room for it.
  const fullWidth = width === 'full'
  const ambientRoom = windowWidth > PHONE && shown?.kind === 'pictures' && chapterWidth !== undefined
    && windowWidth - (fullWidth ? chapterWidth : column) >= 16 * rem
  const lit = ambientRoom && ambient && !fullWidth
  const paged = mode !== 'scroll' && shown?.kind === 'pictures'
  // a page starts under stub's header, which stays over the strip beside the sidebar where the bars go
  const inset = paged && side ? Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--stub-header-height')) * rem : 0
  const page = paged && mode === 'image' ? windowHeight - inset : undefined
  view.current = { page, inset }
  // the bars after a turn: a turn forward hides them as a scroll down does, but for a mouse resting off the picture (a
  // key's turn, as a key's scroll, hides them still), and a turn back leaves them as they are
  const barsNow = useRef(bars)
  barsNow.current = bars
  const barsAfter = (turn?: 'next' | 'previous', key = false) => turn === 'next' ? !key && overPicture.current === false : barsNow.current
  const turned = (turn: 'next' | 'previous', key: boolean) => { if (turn === 'next') setBars(barsAfter(turn, key)) }
  // what of a page the bars hide where they show, at its top and its bottom, now or after a turn: under the top bar, and
  // over the bottom one, which a translate takes off the screen without changing either
  const room = (turn?: 'next' | 'previous', key?: boolean): Room => {
    if (side || !barsAfter(turn, key)) return [0, 0]
    const [top, bottom] = ['top', 'bottom'].map(which => root.current?.querySelector<HTMLElement>(`:scope > .bar.${which}`))
    return [top ? Number.parseFloat(getComputedStyle(top).top) + top.offsetHeight : 0, bottom?.offsetHeight ?? 0]
  }
  useEffect(() => {
    showReaderSidebar(side)
    // the mouse is not followed beside the sidebar, so where it is once the bars are back is unknown
    overPicture.current = undefined
    setBars(true)
  }, [side])
  useEffect(() => () => showReaderSidebar(false), [])
  // The control of the bars or the sidebar, by its tag and classes, that gets the focus after a draw left it on the body:
  // the one that had it as the controls moved between them, or one a press names. Width, Reading and the display button
  // are named because a pick in a menu has the focus in the menu, and a click focuses no button in Safari.
  const refocus = useRef<string | undefined>(undefined)
  const placed = useRef(side)
  if (placed.current !== side) {
    placed.current = side
    const focused = document.activeElement
    if (focused?.closest('.side, .bar') && root.current?.contains(focused)) refocus.current ??= [focused.localName, ...focused.classList].join('.')
  }
  useLayoutEffect(() => {
    if (refocus.current && document.activeElement === document.body) {
      root.current?.querySelector<HTMLElement>(`:is(.side, .bar) ${refocus.current}`)?.focus({ preventScroll: true })
    }
    refocus.current = undefined
  })
  const heading = useRef<HTMLHeadingElement>(null)
  const drawn = useRef(false)
  useEffect(() => {
    // a mouse resting on a bar, on Next as a click there left it, is still off the picture; anywhere else the chapter
    // changed under it, so its next move tells where it is
    if (!root.current?.querySelector('.bar:hover')) overPicture.current = undefined
    setBars(true)
    if (drawn.current) setPanel(undefined)
    if (drawn.current && switched.current === undefined) heading.current?.focus({ preventScroll: true })
    drawn.current = true
    switched.current = undefined
  }, [chapterUri])
  // another edition of the chapter, in the history entry of this one, so Back leaves the chapter; the window's reset
  // that a new address asks is dropped, as the strip puts itself at the place carried
  const switchTo = (uri: string) => {
    switched.current = place.current
    navigate(getRoutePath(Route.READ, { bookUri: params.bookUri, chapterUri: uri }), { replace: true })
    cancelReset()
  }

  // Follow the platform's own neighbours even where the book skips the middle of the list.
  // Without those names, a Next at the boundary could jump straight to the newest chapters.
  const ordered = site !== undefined && OWN_ORDER.has(site.family)
  const answered = shown?.kind === 'pictures' || shown?.kind === 'not-opened' ? shown : undefined
  const neighbour = (direction: 'previous' | 'next') => {
    const listed = edition?.[direction]
    if (!ordered) return listed
    if (!answered) return
    const uri = answered[direction]
    if (uri) {
      const named = held(uri)
      return named && { row: named.row, platform: named.preferred }
    }
    // Only cross a platform's end for the immediately adjacent printed chapter. Never jump
    // the gap between the oldest and newest windows, or guess the number of a special.
    const number = edition?.row.number
    if (number !== undefined && listed && listed.platform.origin !== origin && listed.platform.access === 'NONE'
      && listed.row.number === number + (direction === 'next' ? 1 : -1)) return listed
  }
  const previous = neighbour('previous')
  const next = neighbour('next')
  // never a chapter its row says needs an account or a payment, which the read would not open, and never on the viewer's
  // session; a chapter it finds not opened is not kept, so once opened it is read again, on that session where it reads
  const locked = answered?.kind === 'pictures' && answered.nextLocked && next?.platform.origin === origin
  const ahead = !off && !locked && (percent ?? 0) >= AHEAD && next?.platform.access === 'NONE' && next.platform.uri
    && !refused.current.has(next.platform.uri) ? next.platform.uri : undefined
  useEffect(() => {
    if (ahead && !kept.has(ahead)) void readChapter(ahead).then(read => { if (read.kind !== 'refused' && read.kind !== 'not-opened') keepChapter(ahead, read) }, () => {})
  }, [ahead])

  const [, setFreshened] = useState(0)
  // a picture of the chapter failed: its page read afresh, one read at a time, gives the strip new addresses where it
  // lists the same pictures at other addresses, and else the pictures retry as any other platform's, the boxes that gave
  // up left as they are. Each strip that asked is drawn again once it settled, one opened while it was read too
  const freshen = () => {
    const uri = chapterUri
    let asked = freshening.get(uri)
    if (!asked) {
      // the chapter the viewer is reading, so on its platform's session where its pictures came from there
      asked = readChapter(uri, true, true).then(read => {
        const listed = kept.get(uri)
        if (read.kind !== 'pictures' || listed?.kind !== 'pictures' || !sameSizes(read.pictures, listed.pictures)) return
        if (read.pictures.every(({ url }, index) => url === listed.pictures[index]!.url)) return
        keepChapter(uri, read)
      }, () => {}).finally(() => freshening.delete(uri))
      freshening.set(uri, asked)
    }
    return asked.then(() => setFreshened(count => count + 1))
  }

  // a chapter whose pictures broke keeps its list, which Retry draws again with no read
  const retry = () => {
    setAnswer(undefined)
    setRetried({ uri: chapterUri })
  }
  const broken = () => setAnswer({ uri: chapterUri, shown: { kind: 'failed' } })

  // the platform's own log in, or the chapter's own page once logged in, in a window, for the chapter on screen
  const logIns = site && readingLogIns[site.family]
  // the window that did not open, the browser's block or FKN's refusal, said on its chapter's line
  const [ended, setEnded] = useState<{ uri: string, kind: Exclude<Offer, 'link'>, outcome: 'blocked' | 'unsupported' }>()
  const current = useRef(chapterUri)
  current.current = chapterUri
  const mounted = useRef(true)
  useEffect(() => () => { mounted.current = false }, [])
  // the platform's session changed while the chapter is on screen, by a log in or a sign out in this tab or another, a
  // window of this page's among them: this tab forgot what it kept of the platform (`forget`), and the chapter is read
  // again on the session as it is now
  useEffect(() => logIns?.watch(() => {
    setAnswer(undefined)
    setRetried({ uri: current.current })
  }), [logIns])
  // the window opens first thing, with the press's own activation. Whatever its end but a blocked one changed the
  // platform's session, so the watch above reads the chapter on screen again; a log in that ended logged in is checked by
  // that read
  const openWindow = (kind: Exclude<Offer, 'link'>) => {
    const uri = chapterUri
    const ending = kind === 'log-in' ? logIns!.logIn(uri.slice(origin.length + 1)) : logIns!.unlock(uri.slice(origin.length + 1))
    setEnded(undefined)
    setOpening({ uri, kind })
    ending.then(outcome => {
      if ((outcome === 'blocked' || outcome === 'unsupported') && mounted.current) setEnded({ uri, kind, outcome })
      if (outcome === 'blocked') return
      if (kind === 'log-in' && outcome === 'authed') checking.add(uri)
      landing.current = uri === current.current ? uri : undefined
    }, (error: unknown) => {
      console.error('The window on the platform failed', error)
    }).finally(() => { if (mounted.current) setOpening(undefined) })
  }

  const to = (platform: ChapterPlatform) => getRoutePath(Route.READ, { bookUri: params.bookUri, chapterUri: platform.uri! })
  // the chapters the arrows open and the link Next reports on, read when a key is pressed, as one pressed right after a
  // change of chapter came before a listener added again would
  const steps = useRef<{ previous?: string, next?: string, link?: ReadingLink }>({})
  steps.current = { previous: previous && to(previous.platform), next: next && to(next.platform), link }
  useEffect(() => {
    const keyed = (event: KeyboardEvent) => {
      // a key leaves where the mouse is unknown, so a page key scrolling down hides the bars as it did, the focus on the
      // body too, where no key reaches the page's own elements
      overPicture.current = undefined
      const step = stepOf(event, document.documentElement.dir === 'rtl')
      const href = step && steps.current[step]
      if (!href) return
      event.preventDefault()
      if (step === 'next') steps.current.link?.next()
      navigate(href)
    }
    addEventListener('keydown', keyed)
    return () => removeEventListener('keydown', keyed)
  }, [])
  const named = ({ row, platform }: { row: ChapterRow, platform: ChapterPlatform }) => chapterName(intl, { number: row.number, title: platform.title })
  const chapter = edition && named(edition)
  useDocumentTitle(chapter && bookTitle ? `${chapter.label} - ${bookTitle}` : bookTitle)
  const out = site && ADDRESSES[site.family]?.(chapterUri.slice(origin.length + 1))
  const readOn = intl.formatMessage({ id: 'Read on {name}', defaultMessage: 'Read on {name}' }, { name })
  const publisherLink = (primary: boolean) => out
    ? <Link className={primary ? 'button primary out' : 'button out'} href={`${getRoutePath(Route.READ, { bookUri: params.bookUri, chapterUri })}?viewer=publisher`}><BookOpen size={18} aria-hidden="true"/>{readOn}</Link>
    : undefined
  const previousChapter = intl.formatMessage({ id: 'Previous chapter', defaultMessage: 'Previous chapter' })
  const nextChapter = intl.formatMessage({ id: 'Next chapter', defaultMessage: 'Next chapter' })
  const previousStep = (word?: string) => previous && <Step href={to(previous.platform)} label={previousChapter} target={named(previous).label} word={word}/>
  const nextName = next && named(next)
  const widthLabel = intl.formatMessage({ id: 'Width', defaultMessage: 'Width' })
  const readingLabel = intl.formatMessage({ id: 'Reading#how the reader turns pages', defaultMessage: 'Reading', description: 'how the reader turns pages' })
  const ambientLabel = intl.formatMessage({ id: 'Ambient mode', defaultMessage: 'Ambient mode' })
  const unavailable = intl.formatMessage({ id: 'Unavailable at Full width', defaultMessage: 'Unavailable at Full width' })
  const displayLabel = side ? intl.formatMessage({ id: 'Hide sidebar', defaultMessage: 'Hide sidebar' }) : intl.formatMessage({ id: 'Show sidebar', defaultMessage: 'Show sidebar' })
  const commentsLabel = intl.formatMessage({ id: 'Comments', defaultMessage: 'Comments' })
  const languageLabel = intl.formatMessage({ id: 'Language', defaultMessage: 'Language' })
  const read = () => link?.next()
  const nextStep = (word?: string) => next && <Step next href={to(next.platform)} label={nextChapter} target={nextName!.label} word={word} onClick={read}/>
  const menuAt = side ? (document.documentElement.dir === 'rtl' ? 'left-start' : 'right-start') : 'top'

  const end = (
    <div className="end">
      {
        next
          ? (
            <div className="next-row">
              {previousStep()}
              <Link className="card" href={to(next.platform)} onClick={read}>
                {next.row.pictures[0] ? <img referrerPolicy="no-referrer" src={next.row.pictures[0]} alt=""/> : <span className="picture"/>}
                <span>
                  <span className="label">{nextChapter}</span>
                  <span className="number">{nextName!.label}</span>
                  {nextName!.title ? <span className="title" dir="auto">{nextName!.title}</span> : undefined}
                </span>
                <ChevronRight aria-hidden="true"/>
              </Link>
            </div>
          )
          : edition && (
            <>
              {previousStep()}
              {
                edition.others.length
                  ? (
                    <div className="others">
                      {edition.others.map(other => (
                        <Step
                          key={other.platform.uri}
                          next
                          href={to(other.platform)}
                          label={intl.formatMessage({ id: 'Next chapter in {language}', defaultMessage: 'Next chapter in {language}' }, { language: languageName(intl, other.platform.language ?? '') })}
                          target={named(other).label}
                          onClick={read}
                        />
                      ))}
                    </div>
                  )
                  : undefined
              }
              {publisherLink(false)}
            </>
          )
      }
    </div>
  )

  const line = (text: string, actions: ComponentChildren) => <div className="line" role="alert"><p>{text}</p><div>{actions}</div></div>
  // a chapter its platform did not open, or answered is not there: Log in to {name}, the chapter's own page in a window
  // once logged in, or its page in the reader (./log-in.ts); while the window is open its button waits, busy
  const unopened = (answer: Shown) => {
    const offer = offerOf(answer, { logsIn: Boolean(logIns), connected: logIns?.isConnected() ?? false, unheld: unheld.has(origin) })
    const said = ended?.uri === chapterUri ? ended : undefined
    const text = said?.outcome === 'blocked' && said.kind === 'log-in'
      ? intl.formatMessage({ id: 'The browser blocked the sign-in window: allow pop-ups, then press Log in again.', defaultMessage: 'The browser blocked the sign-in window: allow pop-ups, then press Log in again.' })
      : said?.outcome === 'blocked'
        ? intl.formatMessage({ id: 'The browser blocked the sign-in window. Allow pop-ups for this page and try again.', defaultMessage: 'The browser blocked the sign-in window. Allow pop-ups for this page and try again.' })
        // FKN opened no window (its window mode refused, or its lib not ready): the tracker chip's line for that, shown
        // beside the Log in it names
        : said?.outcome === 'unsupported' && offer === 'log-in'
          ? intl.formatMessage({ id: 'Sign in to {name} in this browser, then press Log in again.', defaultMessage: 'Sign in to {name} in this browser, then press Log in again.' }, { name })
          : intl.formatMessage({ id: '{name} did not open this chapter', defaultMessage: '{name} did not open this chapter' }, { name })
    if (offer === 'link') return line(text, publisherLink(true))
    const busy = opening?.kind === offer
    const label = offer === 'unlock' ? readOn
      : busy ? intl.formatMessage({ id: 'Logging in', defaultMessage: 'Logging in' })
      : intl.formatMessage({ id: 'Log in to {name}', defaultMessage: 'Log in to {name}' }, { name })
    return line(text, (
      <button
        type="button"
        className="button primary"
        aria-disabled={opening ? 'true' : undefined}
        aria-busy={busy ? 'true' : undefined}
        onClick={() => { if (!opening) openWindow(offer) }}
      >
        {busy ? <LoaderCircle size={18} className="spin" aria-hidden="true"/> : offer === 'unlock' ? <ExternalLink size={18} aria-hidden="true"/> : undefined}{label}
      </button>
    ))
  }
  // after a window, the read's answer gets the focus: the chapter's heading over its strip, else its line's button
  useLayoutEffect(() => {
    if (landing.current !== chapterUri || !shown) return
    landing.current = undefined
    if (shown.kind === 'pictures') heading.current?.focus({ preventScroll: true })
    else root.current?.querySelector<HTMLElement>('.line :is(a, button)')?.focus()
  })
  const headline = (
    <h1 ref={heading} tabIndex={-1}>
      <span className="chapter">
        {chapter ? <><span className="number">{chapter.label}</span><span dir="auto">{chapter.title}</span></> : undefined}
      </span>
      {
        // named by the book's title alone, so drawn once that is known
        bookTitle
          ? (
            <Link className="book" href={getRoutePath(Route.TITLE, { uri: params.bookUri, name: book?.titles.at(0)?.title })}>
              <ArrowLeft size={24} aria-hidden="true"/><span>{bookTitle}</span>
            </Link>
          )
          : undefined
      }
    </h1>
  )
  const where = shown?.kind === 'pictures' && percent !== undefined ? <span className="place">{intl.formatNumber(percent / 100, { style: 'percent' })}</span> : undefined
  // the controls, drawn in the bottom bar or in the sidebar, Chapters and the language once the book's rows are known
  const tools = rows?.length || windowWidth > PHONE
    ? (
      <div className="tools">
        {rows?.length ? <ChaptersButton open={openPanel === 'chapters'} toggle={() => openPanel === 'chapters' ? closePanel() : setPanel('chapters')}/> : undefined}
        {discussion.length > 0 && (
          <button
            type="button" className="button discuss" title={commentsLabel}
            aria-label={commentsLabel} aria-haspopup="dialog" aria-expanded={openPanel === 'comments'}
            onClick={() => {
              inlineFocus.current = false
              if (openPanel === 'comments') closePanel()
              else setPanel('comments')
            }}
          >
            <MessageCircle size={20} aria-hidden="true"/><span>{commentsLabel}</span>
          </button>
        )}
        {
          edition
            ? (
              <Choices
                className="language"
                label={intl.formatMessage({ id: '{label}: {names}', defaultMessage: '{label}: {names}' }, { label: languageLabel, names: `${languageName(intl, edition.platform.language ?? '')} (${edition.platform.language?.toUpperCase()})` })}
                choices={edition.editions.map(platform => ({
                  key: platform.uri!,
                  label: languageName(intl, platform.language ?? ''),
                  mark: platform.language?.toUpperCase(),
                  checked: platform === edition.platform,
                }))}
                onPick={switchTo}
                placement={menuAt}
              >
                <Languages size={20} aria-hidden="true"/><span className="label">{languageLabel}</span><span>{edition.platform.language?.toUpperCase()}</span>
                <ChevronDown className="down" size={16} aria-hidden="true"/>
              </Choices>
            )
            : undefined
        }
        {
          windowWidth > PHONE
            ? (
              <Choices
                className="width"
                label={intl.formatMessage({ id: '{label}: {names}', defaultMessage: '{label}: {names}' }, { label: widthLabel, names: intl.formatMessage(WIDTH_NAMES[width]) })}
                heading={widthLabel}
                choices={READER_WIDTHS.map(step => ({ key: step, label: intl.formatMessage(WIDTH_NAMES[step]), checked: step === width }))}
                onPick={step => {
                  refocus.current = '.width'
                  setReaderWidth(step)
                }}
                placement={menuAt}
              >
                <MoveHorizontal size={20} aria-hidden="true"/><span>{widthLabel}</span>
              </Choices>
            )
            : undefined
        }
        <Choices
          className="reading"
          label={intl.formatMessage({ id: '{label}: {names}', defaultMessage: '{label}: {names}' }, { label: readingLabel, names: intl.formatMessage(MODE_NAMES[mode]) })}
          heading={readingLabel}
          choices={READER_MODES.map(each => ({ key: each, label: intl.formatMessage(MODE_NAMES[each]), checked: each === mode }))}
          onPick={each => {
            refocus.current = '.reading'
            setReaderMode(each)
          }}
          placement={menuAt}
        >
          <BookOpen size={20} aria-hidden="true"/><span>{readingLabel}</span>
        </Choices>
        {windowWidth > PHONE && <ReaderFullscreen/>}
        {ambientRoom && (
          <button
            type="button"
            className="button light"
            role="switch"
            title={fullWidth ? unavailable : ambientLabel}
            aria-label={ambientLabel}
            aria-description={fullWidth ? unavailable : undefined}
            aria-checked={lit}
            aria-disabled={fullWidth ? 'true' : undefined}
            onClick={() => { if (!fullWidth) setReaderAmbient(!ambient) }}
          >
            <SunDim size={20} aria-hidden="true"/>
            <span>{ambientLabel}</span>
            <span className="knob" aria-hidden="true"/>
          </button>
        )}
        {
          roomy
            ? (
              <button
                type="button"
                className="button display"
                title={displayLabel}
                onClick={() => {
                  refocus.current = '.display'
                  setReaderDisplay(side ? 'bars' : 'sidebar')
                }}
              >
                {side ? <PanelLeftClose size={20} aria-hidden="true"/> : <PanelLeftOpen size={20} aria-hidden="true"/>}<span>{displayLabel}</span>
              </button>
            )
            : undefined
        }
      </div>
    )
    : undefined
  // --bottom is the bottom bar's own height while it is drawn, which a step's name on a third line grows past --bar, so
  // what it places follows: the Chapters panel, the strip's end and a page's pictures
  const withBottom = Boolean(tools && !side)
  useLayoutEffect(() => {
    const reader = root.current
    const row = reader?.querySelector<HTMLElement>(':scope > .bar.bottom > div')
    if (!reader || !row) return
    const sized = new ResizeObserver(([entry]) => reader.style.setProperty('--bottom', `${entry!.borderBoxSize[0]!.blockSize}px`))
    sized.observe(row)
    return () => {
      sized.disconnect()
      reader.style.removeProperty('--bottom')
    }
  }, [withBottom])

  return (
    <div
      ref={root}
      css={style}
      onPointerMove={event => {
        if (side || panel || event.buttons || event.pointerType !== 'mouse') return
        // a picture's Retry is the picture's: a bar brought back over it would take the click meant for it. So is the
        // cover under a page's cut
        crossing(!!(event.target as Element).closest('ol.strip, .page-cover'))
      }}
      onPointerLeave={event => {
        if (!side && !panel && event.pointerType === 'mouse') crossing(false)
      }}
      // a touch or a pen leaves where the mouse is unknown, so its scroll down hides the bars as it did
      onPointerDown={event => { if (event.pointerType !== 'mouse') overPicture.current = undefined }}
      className={[
        lit && 'lit', withBottom && 'with-bottom', side && 'with-side', paged && 'paged', page !== undefined && 'one-each',
        !side && !bars && !panel && shown?.kind === 'pictures' && 'bars-gone',
      ].filter(Boolean).join(' ') || undefined}
      style={chapterWidth ? { '--column': `${column}px`, '--spread': lit ? String(windowWidth / column) : undefined } : undefined}
    >
      {
        side
          ? <div className="side"><div className="head">{headline}{where}</div><div className="list">{previousStep()}{nextStep()}{tools}</div></div>
          : <ReaderHeader>{headline}{where}</ReaderHeader>
      }
      {
        off
          ? line(
            intl.formatMessage({ id: '{name} is off', defaultMessage: '{name} is off' }, { name }),
            <Link className="button primary" href={`${getRoutePath(Route.SETTINGS)}#sources`}>{intl.formatMessage({ id: 'Settings', defaultMessage: 'Settings' })}</Link>,
          )
          : !shown ? <div className="waiting" aria-busy="true"/>
          : shown.kind === 'pictures'
            ? (
              <>
                {
                  paged
                    ? (
                      <Pages
                        key={`pages ${chapterUri}`}
                        mode={mode}
                        pictures={shown.pictures}
                        heights={heightsOf(shown.pictures)}
                        page={page}
                        inset={inset}
                        paused={panel}
                        strip={() => root.current?.querySelector('ol.strip')}
                        area={() => root.current}
                        room={room}
                        onTurned={turned}
                        onTap={() => setBars(shown => !shown)}
                      />
                    )
                    : undefined
                }
                <Reader
                  key={chapterUri}
                  pictures={shown.pictures}
                  sidebar={side}
                  ambient={lit}
                  heights={heightsOf(shown.pictures)}
                  start={place.current.top}
                  page={page}
                  inset={inset}
                  readable={paged && mode === 'gaps'}
                  onPlace={moved}
                  onBroken={broken}
                  onFailed={site && EXPIRING.has(site.family) ? freshen : undefined}
                  onTap={paged ? undefined : () => setBars(shown => !shown)}
                />
                {end}
              </>
            )
          : shown.kind === 'failed'
            ? line(
              intl.formatMessage({ id: 'Could not load this chapter', defaultMessage: 'Could not load this chapter' }),
              <><button type="button" className="button primary" onClick={retry}><RotateCw size={18} aria-hidden="true"/>{intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}</button>{publisherLink(false)}</>,
            )
            : unopened(shown)
      }
      {
        // the book's row, drawn on while the next chapter loads so it writes the read Next reported; keyed, as an unkeyed
        // div in its place (the waiting box, a line) would take its element, and the row would go with the read
        <div key="tracking" className="tracking" hidden={shown?.kind !== 'pictures'}>
          <MediaTracking
            work={bookUri}
            address={bookUri}
            uri={book?.uri}
            categories={book?.categories}
            labels={labelsOf(book)}
            title={bookTitle}
            cover={book?.covers.at(0)?.url}
            episodeCount={book?.episodeCount}
            chapterCount={book?.chapterCount}
            volumeCount={book?.volumeCount}
            type={book?.type}
            countryOfOrigin={book?.countryOfOrigin}
            link={link}
            episode={edition?.row.number}
          />
        </div>
      }
      {discussion.length > 0 && (
        <Discussion key={chapterUri} uris={discussion} title={commentsLabel} modal={windowWidth <= PHONE}
          open={openPanel === 'comments'} onClose={closePanel}
          onOpen={() => { inlineFocus.current = true; setPanel('comments') }}
        />
      )}
      {
        withBottom
          ? (
            // keyed, as the strip giving way to its waiting box took the bar's place, with the control the focus was on
            <div key="bottom" className="bar bottom">
              <div>
                {previousStep(intl.formatMessage({ id: 'Previous', defaultMessage: 'Previous' }))}
                {tools}
                {nextStep(intl.formatMessage({ id: 'Next', defaultMessage: 'Next' }))}
              </div>
            </div>
          )
          : undefined
      }
      {openPanel === 'chapters' && rows ? <ChapterPanel book={params.bookUri} rows={rows} current={chapterUri} modal={windowWidth <= PHONE} onClose={closePanel}/> : undefined}
    </div>
  )
}

/** The reading page where the site asks the reading platforms; elsewhere, the book's own page in its place. */
const Read = () => {
  const { bookUri } = useParams<RouteParams['READ']>()
  return asksReading() ? <Chapter/> : <Redirect to={getRoutePath(Route.TITLE, { uri: bookUri })} replace/>
}

export default Read
