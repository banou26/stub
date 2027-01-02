import type { ComponentChildren } from 'preact'

import { css } from '@emotion/react'
import {
  autoUpdate, flip, FloatingFocusManager, FloatingPortal, offset, shift,
  useDismiss, useFloating, useInteractions, useRole
} from '@floating-ui/react'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ListVideo, Menu, Search, Settings, X } from 'lucide-react'
import { defineMessages, useIntl } from 'react-intl'
import { Link, useLocation, useRoute, useSearch } from 'wouter'
import { useEffect, useRef, useState } from 'preact/hooks'
import { useLocationProperty } from 'wouter/use-browser-location'

import { getRouterRoutePath, getRoutePath, Route } from '../router/path'
import { READING_CATEGORIES, parseSearchFilters, readingCategory, searchPath } from '../router/search/params'
import { PictureButton, usePictureInput, usePictureSearch } from '../router/search/picture'
import { pageOver } from '../router/page-under'
import { canGoBack, canGoForward, goBack, goForward } from '../router/history'
import { historyButtons } from '../utils/navigation-preferences'
import { QuickJump } from './quick-jump'
import { askForTop } from '../router/scroll-reset'
import { readerSidebar, watchReaderSidebar } from '../router/read/sidebar'
import AccountWidget, { menuStyle } from './account-widget'
import { useHeaderFit } from './header-fit'
import PartyWidget from './party-widget'
import { layer } from '../layers'
import { offersCalendar, site, siteLinks } from '../site'
import { loadAccount, loadDevice } from '../plugin-list'
import { readPluginUris, writePluginUris } from '../utils/plugin-links'
import { useSetting } from '../utils/use-setting'
import { useMediaQuery } from '../utils/use-media-query'

const PLACEHOLDERS = defineMessages({
  anime: { id: 'Search anime…', defaultMessage: 'Search anime…' },
  movie: { id: 'Search movies…', defaultMessage: 'Search movies…' },
  series: { id: 'Search shows…', defaultMessage: 'Search shows…' },
  stub: { id: 'Search anime, shows, movies…', defaultMessage: 'Search anime, shows, movies…' },
})

// each site by what it keeps, as home's category tabs name it (category-tabs.tsx)
const SITE_NAMES = defineMessages({
  movie: { id: 'Movies#category', defaultMessage: 'Movies', description: 'category' },
  series: { id: 'Series#category', defaultMessage: 'Series', description: 'category' },
  anime: { id: 'Anime#category', defaultMessage: 'Anime', description: 'category' },
  stub: { id: 'All#category', defaultMessage: 'All', description: 'category' },
})

// the brand, never translated
const WORDMARK = 'stub'

const LONG_PRESS = 500

// Below this the site links wait in the wordmark's menu. With the calendar and without the FKN mark, this leaves
// the search its whole placeholder in the widest language and font in tests/sites.spec.ts. A longer account or
// party can still send the links to the menu (useHeaderFit).
const LINKS_FROM = 1240

// below this the calendar's icon waits in the wordmark's menu, where Calendar always is: from it, with the links folded
// below LINKS_FROM, the search keeps its whole 38rem beside the icon in every language on stub and anime (2026-12-13).
// A host with no site links keeps both icons down to 630 px, then gives them their own menu.
const CALENDAR_FROM = 1024
const NARROW = '(max-width: 629px)'

// the word stays the link's name, and the link a 24 px target, as wide as the site arrow beside it
const ICON_ALONE = `
  min-width: 2.4rem;
  text-align: center;

  .icon {
    margin-inline-end: 0;
  }

  .word {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
`

// the field over the whole row, behind its button, where the row has no room for it: the site's header on a phone and
// the reader's bar below 1100 px
const collapsedSearch = css`
  /* the row's own buttons are taller than the field, so they would show around it */
  &.searching > :not(.search) {
    visibility: hidden;
  }

  .search {
    display: none;

    &.open {
      display: flex;
      position: absolute;
      inset-inline: 1rem;
      top: 50%;
      transform: translateY(-50%);
      width: auto;
      background: var(--stub-control, #232323);
    }
  }

  /* the close button beside it is its end inset, and the picture button sits between them */
  .search input,
  .search:has(.picture) input {
    padding-inline: 0.8rem 0;
  }

  .search .picture {
    position: static;
    transform: none;
  }

  .search-close {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    padding: 0 1rem;
    border: none;
    background: transparent;
    color: var(--stub-muted, rgba(255, 255, 255, 0.6));
  }
`

const style = css`
  position: fixed;
  /* the FKN broker's docked bar reserves the page's top strip with a root margin, which cannot
     move a fixed element; the variable is its half of the contract and reads 0 everywhere else */
  top: var(--fkn-inset-top, 0px);
  inset-inline: 0;
  /* the bar itself; what its controls OPEN is layer.headerPopup, since a portalled menu inherits
     nothing from this one */
  z-index: ${layer.header};
  /* Equal outer tracks centre the search until one side needs more room for its links or buttons. */
  display: grid;
  grid-template-columns: 1fr minmax(0, 38rem) 1fr;
  align-items: center;
  /* Grow the gaps together more slowly than the viewport, so gaining width never costs a label. */
  --extra-gap: clamp(0px, (100vw - 1366px) / 60, 0.4rem);
  gap: calc(1.2rem + 2 * var(--extra-gap));
  /* an explicit height rather than padding, so --stub-header-height IS the bar rather than a number
     kept in sync with one */
  height: var(--stub-header-height);
  padding: 0 3rem;
  background: var(--stub-solid-header, linear-gradient(180deg, rgba(15, 15, 15, 0.95) 0%, rgba(15, 15, 15, 0.55) 55%, rgba(15, 15, 15, 0) 100%));
  pointer-events: none;

  & > * {
    pointer-events: auto;
  }

  /* Docked rather than floating: /watch reserves this strip with its own top padding, so the bar sits
     ON the page instead of over it and the gradient has nothing left to fade across. It stays fixed,
     because "docked" here is about what is underneath it, not about scrolling away. Opaque and edged,
     since the thing below is the source's own player chrome and the two need a seam.

     The border costs no height: box-sizing is border-box globally, so --stub-header-height still IS
     the bar, which is what the pages reserving it measure. */
  &.docked {
    background: var(--stub-background, #0f0f0f);
    border-bottom: 1px solid var(--stub-edge, rgba(255, 255, 255, 0.08));
    pointer-events: auto;
  }

  /* The wordmark, site links and button names sit over the home theater's trailer, so they take its title's outline. */
  .start, .actions .label {
    text-shadow: var(--stub-heading-shadow, rgb(0 0 0 / 80%) -1px -1px 0, rgb(0 0 0 / 80%) -1px 1px 0, rgb(0 0 0 / 80%) 1px -1px 0, rgb(0 0 0 / 80%) 1px 1px 0);
  }

  .start {
    justify-self: start;
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }

  .history {
    display: flex;
    gap: .2rem;
    button {
      display: grid;
      place-items: center;
      width: 3.2rem;
      height: 3.6rem;
      background: none;
      border: none;
      border-radius: .7rem;
      color: var(--stub-text, #eee);
      cursor: pointer;
    }
    button:hover:not([aria-disabled='true']) { background: var(--stub-hover, #ffffff1a); }
    button[aria-disabled='true'] { color: var(--stub-muted, #888); cursor: default; }
    button:focus-visible { outline: 2px solid var(--stub-text, white); }
    @media (max-width: 629px) {
      gap: 0;
      button { width: 2.6rem; height: 3.4rem; }
    }
  }
  &[data-folded] {
    .sites { display: none; }
    .sites-toggle { display: flex; }
  }

  .sites {
    /* Keep room for search and the icons. Only long translations need a second line. */
    width: max-content;
    max-width: calc(100vw - 88rem);
    text-wrap: balance;
    margin-inline-start: calc(0.6rem + 2 * var(--extra-gap));
    font-size: calc(1.35rem + 0.375 * var(--extra-gap));
    font-weight: 600;

    a:not(:last-child) { margin-inline-end: calc(0.8rem + 2 * var(--extra-gap)); }
    a {
      display: inline-block;
      line-height: 2.4rem;
      white-space: nowrap;
      color: var(--stub-text, rgba(255, 255, 255, 0.75));

      &:hover,
      &[aria-current='page'] {
        color: var(--stub-text, #fff);
      }
    }

    @media (max-width: ${LINKS_FROM - 1}px) {
      display: none;
    }
  }

  .wordmark {
    display: flex;
    align-items: center;
    gap: 0.2rem;
  }

  .sites-toggle {
    display: none;
    align-items: center;
    justify-content: center;
    width: 2.8rem;
    height: 2.8rem;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--stub-muted, rgba(255, 255, 255, 0.7));
    cursor: pointer;

    &:hover {
      color: var(--stub-text, #fff);
    }

    svg {
      transition: transform 0.15s;
    }

    &[aria-expanded='true'] svg {
      transform: rotate(180deg);
    }

    @media (max-width: ${LINKS_FROM - 1}px) {
      display: flex;
    }
  }

  .logo {
    font-size: 2.4rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    /* one lockup: from 769 to 900 px the row's 1fr track otherwise squeezes it and the icon wraps over the word */
    white-space: nowrap;
    color: var(--stub-text, #fff);

    &:hover {
      color: var(--stub-text, #fff);
    }

    /* centred on the capitals, so it stands over the word as far above as below */
    .icon {
      display: inline-block;
      width: 1em;
      height: 1em;
      margin-inline-end: 0.3em;
      vertical-align: -0.15em;

      svg {
        display: block;
        width: 100%;
        height: 100%;
      }
    }

    /* a long press opens the site menu, so the phone's own link menu and text selection stay off it */
    &.sites-menu {
      -webkit-touch-callout: none;
      user-select: none;
    }
  }

  .actions {
    justify-self: end;
    display: flex;
    align-items: center;
    gap: calc(0.8rem + var(--extra-gap));
  }

  .icon-button {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 4rem;
    height: 4rem;
    border: 1px solid var(--stub-line, rgba(255, 255, 255, 0.15));
    border-radius: 50%;
    background: transparent;
    color: var(--stub-muted, rgba(255, 255, 255, 0.6));
    /* Escape returns focus to the search button as the field closes. Visibility must change immediately. */
    transition: color 0.15s, border-color 0.15s;

    &:hover {
      color: var(--stub-text, rgba(255, 255, 255, 0.9));
      border-color: var(--stub-edge, rgba(255, 255, 255, 0.35));
    }

    &:focus-visible {
      outline: 2px solid var(--stub-text, rgba(255, 255, 255, 0.8));
      outline-offset: 2px;
    }
  }

  /* Watch party keeps its status colour and, even with its icon alone, its accessible name. */
  .actions > :not(.live, .over) .label { color: var(--stub-text, #fff); }
  .actions > button .label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  .icon-button .label { display: none; }
  /* On a resize the narrower layout can paint before ResizeObserver updates data-named. */
  @media (min-width: ${LINKS_FROM}px) {
    &:has(.sites) {
      padding-inline: calc(1.2rem + 4.5 * var(--extra-gap));
      gap: calc(1rem + 2.5 * var(--extra-gap));

      .logo { font-size: calc(2rem + var(--extra-gap)); }
      .actions { gap: calc(0.6rem + 1.5 * var(--extra-gap)); }
      &[data-named='all'] .actions > :has(.label) {
        padding-inline: calc(0.8rem + var(--extra-gap));
        gap: 0.4rem;
      }
    }
    &:is([data-named='all'], [data-named='party']) .actions > button .label {
      position: static;
      width: auto;
      height: auto;
      overflow: visible;
      clip-path: none;
    }
    &[data-named='all'] .icon-button:has(.label) {
      width: auto;
      gap: 0.6rem;
      padding: 0 1.2rem;
      border-radius: 2rem;
      font-size: 1.3rem;
      font-weight: 600;
      white-space: nowrap;

      .label { display: inline; }
      svg { width: 1.6rem; height: 1.6rem; }
    }
  }

  /* The whole pill is the field. The inset belongs to the INPUT rather than to this box: padding here
     is the form's own, so a click landing in it hits the form and sets no caret, and the field only
     took 19px of the bar's 38 that way. The glyph is drawn over the field instead of beside it, so
     the space it occupies stays part of the target. */
  .search {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
    background: var(--stub-surface, rgba(35, 35, 35, 0.85));
    border: 1px solid var(--stub-line, rgba(255, 255, 255, 0.1));
    border-radius: 0.8rem;
    backdrop-filter: blur(8px);
    transition: border-color 0.2s ease, background 0.2s ease;

    &:focus-within {
      border-color: var(--stub-edge, rgba(255, 255, 255, 0.35));
      background: var(--stub-surface, rgba(35, 35, 35, 0.95));
    }

    & > svg {
      position: absolute;
      inset-inline-start: 1.4rem;
      top: 50%;
      transform: translateY(-50%);
      /* it labels the field, it is not a target of its own: a click on it belongs to the input under it */
      pointer-events: none;
      color: var(--stub-muted, rgba(255, 255, 255, 0.6));
    }

    input {
      width: 100%;
      /* the start clears the glyph: 1.4rem to it, its own 2rem, then the 0.8rem the flex gap used to give */
      padding-block: 0.8rem;
      padding-inline: 4.2rem 1.4rem;
      background: transparent;
      border: none;
      outline: none;
      color: var(--stub-text, #fff);
      font-family: inherit;
      font-size: 1.5rem;

      &::placeholder {
        color: var(--stub-muted, rgba(255, 255, 255, 0.4));
      }
    }

    /* Over the field's end in place of the glyph, whose room it takes, so the text keeps what it had: with both, the
       pseudo-language's placeholder ran 8 px past its box at 1440 px and English's 23 px at 769 (measured 2026-11-02). */
    .picture {
      position: absolute;
      inset-inline-end: 0.6rem;
      top: 50%;
      transform: translateY(-50%);
      display: flex;
      padding: 0.45rem;
      border: none;
      border-radius: 50%;
      background: transparent;
      color: var(--stub-muted, rgba(255, 255, 255, 0.6));
      cursor: pointer;

      &:hover {
        color: var(--stub-text, #fff);
      }

      /* drawn inside the button, so it never crosses the field's border, whatever the field's height in the fallback
         font (1 px short on GitHub's runner, 2026-11-06) */
      &:focus-visible {
        outline: 2px solid var(--stub-text, rgba(255, 255, 255, 0.8));
        outline-offset: -2px;
      }
    }

    &:has(.picture) input {
      padding-inline: 1.4rem 4.2rem;
    }
  }

  .jump-key {
    display: none;
    position: absolute;
    inset-inline-end: .7rem;
    color: var(--stub-muted, #ccc);
    font: inherit;
    font-size: 1.3rem;
    width: 2.4rem;
    height: 2.4rem;
    background: var(--stub-control, #ffffff08);
    border: 1px solid var(--stub-edge, #ffffff3b);
    border-radius: .5rem;
    cursor: pointer;
    &:hover { color: var(--stub-text, white); border-color: var(--stub-accent, #ffffff80); }
    &:focus-visible { outline: 2px solid var(--stub-text, white); }
  }
  .search:has(.picture) .jump-key { inset-inline-end: 4rem; }
  &[data-shortcut] .search:has(input:placeholder-shown) .jump-key { display: block; }
  @media (max-width: 768px) {
    /* the outer tracks collapse to their content and the search takes what is left: centring it on
       the viewport costs more width than the viewport has */
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: 1rem;
    padding: 0 1.5rem;

    .logo {
      font-size: 2rem;
      ${ICON_ALONE}
    }

    .actions {
      gap: 0.8rem;
    }

    .icon-button {
      width: 3.4rem;
      height: 3.4rem;
    }

    .search {
      & > svg {
        inset-inline-start: 1rem;
      }

      input {
        padding-block: 0.6rem;
        padding-inline: 3.8rem 1rem;
        font-size: 1.4rem;
      }

      &:has(.picture) input {
        padding-inline: 1rem 3.8rem;
      }
    }
  }

  .search-toggle,
  .search-close {
    display: none;
  }

  @media ${NARROW} {
    .list-link,
    .calendar-link {
      display: none;
    }
  }

  @media (max-width: ${CALENDAR_FROM - 1}px) {
    .calendar-link.in-menu {
      display: none;
    }
  }

  /* below this the row has no room for a field beside the wordmark and the actions, so the field
     waits behind a button and opens over the whole row */
  @media (max-width: 479px) {
    /* not 0.4rem: at 320 that left the search button 4 px from the site arrow and the icon, against 6 (measured
       2026-11-06) */
    gap: 0.2rem;
    padding: 0 0.8rem;

    .logo {
      font-size: 1.7rem;
    }

    .sites-toggle {
      width: 2.4rem;
    }

    .actions {
      gap: 0.4rem;
    }

    /* borderless like the site arrow: a 360 px row has no room for a fourth circle */
    .search-toggle {
      display: flex;
      justify-self: end;
      width: 2.8rem;
      height: 2.8rem;
      border: none;
    }

    ${collapsedSearch}
  }

  /* The account button reserves 150px. Keep the icon targets independent of text zoom. */
  @media (max-width: 479px) {
    &:not(.reader-nav) {
      .logo { font-size: min(1.7rem, 18px); min-width: 24px; }
      .sites-toggle { width: min(2.4rem, 24px); }
      .history button { width: 26px; }
      .wordmark { gap: 2px; }
      .actions, .start { gap: min(.4rem, 4px); }
      .actions > .icon-button { width: min(3.4rem, 34px); height: min(3.4rem, 34px); }
      .search-toggle { width: min(2.8rem, 28px); }
    }
  }

  /* the row's ends leave comfortable room beside the search button at 380 px and below */
  @media (max-width: 380px) {
    padding: 0 0.4rem;
  }

  .menu-button {
    display: grid;
    place-items: center;
    width: 40px;
    height: 44px;
    color: var(--stub-text, #ddd);
    border-radius: 0.7rem;
    border: none;
    padding: 0;
    background: none;
    cursor: pointer;
    &[aria-expanded='true'] { color: var(--stub-text, #fff); background: var(--stub-control, #272727); }
  }
  &:has(.menu-button) {
    .logo { display: flex; align-items: center; justify-content: center; min-height: 4rem; }
    /* The installed app uses a wider Menu button in place of the sites arrow. */
    @media (max-width: 420px) {
      &:has(.history) {
        padding-inline: 4px;
        .start { gap: 2px; }
      }
    }
    @media (max-width: 339px) {
      padding-inline: 2px;
      column-gap: 2px;
      .menu-button { width: 32px; }
      .wordmark { gap: 0; }
      .actions { gap: 2px; }
    }
    @media (min-width: 480px) and (max-width: 519px) {
      padding-inline: 1rem;
      gap: 0.6rem;
    }
  }

  /* in the reader's bar, which is fixed itself: the site's controls and the chapter's in its one row */
  &.reader-nav {
    /* The chapter bar has its own spacing and never draws the names. */
    --extra-gap: 0.4rem;
    @media (max-width: 1379px) { --extra-gap: 0px; }
    position: relative;
    inset: auto;
    z-index: auto;
    background: none;
    pointer-events: auto;

    .reader-start {
      display: flex;
      align-items: center;
      gap: inherit;
      flex: 1;
      min-width: 0;
    }
    /* Equal space on either side keeps search centred as the chapter title and progress change. */
    @media (min-width: 1100px) {
      .actions { flex: 1; justify-content: flex-end; }
    }
    .sites-toggle { display: flex; }
    .search { width: min(29vw, 38rem); }
    .list-link { display: flex; }
    .logo, .icon-button, .sites-toggle {
      &:focus-visible { outline: 2px solid var(--stub-text, white); outline-offset: 2px; }
    }

    @media (max-width: 1099px) {
      .search-toggle { display: flex; }
      ${collapsedSearch}
      .search.open { height: 4.6rem; }
      .search input { min-width: 0; font-size: 1.6rem; }
      .search .picture, .search-close { flex: none; width: 4.4rem; height: 4.4rem; justify-content: center; }
    }

    @media (max-width: 768px) {
      .sites-toggle { display: none; }
      .actions { gap: 0; }
      /* Keep the normal calendar breakpoint. Forcing every icon on leaves 20px for the chapter at 320px. */
      .logo { display: flex; }
      .logo, .icon-button {
        align-items: center;
        justify-content: center;
        width: 4.4rem;
        height: 4.4rem;
        border: none;
        color: var(--stub-text, rgba(255, 255, 255, 0.85));
      }
      .logo .icon { width: 2.4rem; height: 2.4rem; }
    }
  }
`

const currentSiteStyle = css`
  max-height: calc(100dvh - 2rem);
  overflow-y: auto;

  @media ${NARROW} {
    .item { min-height: max(44px, 4.4rem); }
  }

  [aria-current='page'] {
    color: var(--stub-text, #fff);
  }

  hr {
    width: 100%;
    margin: 0.4rem 0;
    border: none;
    border-block-start: 1px solid var(--stub-line, rgba(255, 255, 255, 0.12));
  }
`

// A site link carries this device's own sources: the FKN account's reach the next site through the account. A
// click that stays in this tab also carries those FKN holds for this tab alone, which only this tab's address names
// and a tab the link opens would keep.
const inThisTab = (event: MouseEvent) => {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  const account = loadAccount() ?? []
  const anchor = event.currentTarget as HTMLAnchorElement
  anchor.href = writePluginUris(anchor.href, readPluginUris(location.href).filter(uri => !account.includes(uri)), anchor.href)
}

// Only the all-in-one site lists books. Build its category links from the same host and port as All.
const destinations = siteLinks.flatMap(({ site: to, href }) => [
  ...to === 'stub' ? READING_CATEGORIES.map(({ value, label, path }) => ({
    id: value, label, href: new URL(path, href).href,
  })) : [],
  { id: to, label: SITE_NAMES[to], href },
])

const SiteLinks = ({ className, current }: { className?: string, current: string }) => {
  const intl = useIntl()
  const sources = loadDevice()
  return (
    <>
      {destinations.map(({ id, label, href }) => (
        <a
          key={id}
          className={className}
          href={writePluginUris(href, sources, href)}
          onClick={inThisTab}
          aria-current={id === current ? 'page' : undefined}
        >
          {intl.formatMessage(label)}
        </a>
      ))}
    </>
  )
}

/**
 * The wordmark goes home on a tap. On a host with site links, the arrow before it opens them as a menu, and so does a
 * long press on the wordmark itself.
 */
const Wordmark = ({ current, home, narrow, historyInMenu }: { current: string, home: string, narrow: boolean, historyInMenu: boolean }) => {
  const intl = useIntl()
  const [open, setOpen] = useState(false)
  const press = useRef<{ at: number, timer: ReturnType<typeof setTimeout>, opened?: true }>(undefined)
  // Escape hands focus back to whichever of the arrow and the wordmark opened the menu
  const opener = useRef<HTMLElement | null>(null)
  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: setOpen,
    placement: 'bottom-start',
    middleware: [offset(8), flip(), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate
  })
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useDismiss(context),
    useRole(context, { role: 'menu' })
  ])
  const openFrom = (element: HTMLElement) => {
    opener.current = element
    setOpen(true)
  }
  const release = () => {
    clearTimeout(press.current?.timer)
    press.current = undefined
  }
  const sites = siteLinks.length > 0
  const hasMenu = sites || narrow || historyInMenu
  const [onCalendar] = useRoute(getRouterRoutePath(Route.CALENDAR))
  const [onList] = useRoute(getRouterRoutePath(Route.LIST))
  useEffect(() => {
    if (!hasMenu) setOpen(false)
    return release
  }, [hasMenu])

  const wordmark = (
    // "home, from the top": the rule in router/scroll-reset.ts keeps the home page still under its
    // modal and on itself, and the wordmark is the one link that means the top of it anyway
    <Link
      to={home}
      className={sites ? 'logo sites-menu' : 'logo'}
      // a brand lockup does not mirror: right to left too, the icon stays at the word's left
      dir="ltr"
      {...(sites
        ? {
          onPointerDown: (event: PointerEvent) => {
            if (event.button !== 0) return
            release()
            const target = event.currentTarget as HTMLElement
            const timer = setTimeout(() => {
              press.current!.opened = true
              openFrom(target)
            }, LONG_PRESS)
            press.current = { at: event.timeStamp, timer }
          },
          // a busy page can handle a long press's release before its timer, and on touch Chrome can handle a short
          // tap's release after it; the events' own stamps still say how long the press was held, where the time
          // they were handled would not
          onPointerUp: (event: PointerEvent) => {
            if (!press.current) return
            const long = event.timeStamp - press.current.at >= LONG_PRESS
            if (long && !press.current.opened) openFrom(event.currentTarget as HTMLElement)
            if (!long && press.current.opened) setOpen(false)
            release()
          },
          onPointerLeave: release,
          onPointerCancel: release,
          // only a touch or a pen asks for the site menu: a mouse, and a contextmenu with no pointerType (a MouseEvent
          // before Chrome 92, Firefox 129 and Safari 18.2), keep the browser's own; a Mac's Control click also pressed
          // the wordmark, and its menu takes the release
          onContextMenu: (event: MouseEvent) => {
            if (!['touch', 'pen'].includes((event as PointerEvent).pointerType)) return release()
            event.preventDefault()
            openFrom(event.currentTarget as HTMLElement)
          },
        }
        : {})}
      onClick={(event: MouseEvent) => {
        if (open) event.preventDefault()
        else askForTop()
      }}
    >
      <span className="icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: __STUB_ICON__ }}/>
      <span className="word">{WORDMARK}</span>
    </Link>
  )
  if (!hasMenu) return wordmark

  return (
    <span ref={refs.setReference} className="wordmark">
      <button
        type="button"
        className={sites ? 'sites-toggle' : 'menu-button'}
        aria-label={sites ? intl.formatMessage({ id: 'Sites', defaultMessage: 'Sites' }) : intl.formatMessage({ id: 'Menu', defaultMessage: 'Menu' })}
        {...getReferenceProps({
          onClick: (event: MouseEvent) => {
            if (open) setOpen(false)
            else openFrom(event.currentTarget as HTMLElement)
          },
        })}
      >
        {sites ? <ChevronDown size={16}/> : <Menu size={20} aria-hidden="true"/>}
      </button>
      {wordmark}
      {open && (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={false} returnFocus={opener}>
            <div
              ref={refs.setFloating}
              style={floatingStyles}
              css={[menuStyle, currentSiteStyle]}
              {...getFloatingProps({ onClick: () => setOpen(false) })}
            >
              {historyInMenu && <><HistoryButtons menu/><hr/></>}
              {sites && <SiteLinks current={current} className="item"/>}
              {offersCalendar()
                ? (
                  <>
                    {sites && <hr/>}
                    {narrow && (
                      <Link to={getRoutePath(Route.LIST)} className="item" aria-current={onList ? 'page' : undefined}>
                        <ListVideo size={18} aria-hidden="true"/>
                        {intl.formatMessage({ id: 'My list', defaultMessage: 'My list' })}
                      </Link>
                    )}
                    <Link to={getRoutePath(Route.CALENDAR)} className="item" aria-current={onCalendar ? 'page' : undefined}>
                      <CalendarDays size={18} aria-hidden="true"/>
                      {intl.formatMessage({ id: 'Calendar', defaultMessage: 'Calendar' })}
                    </Link>
                  </>
                )
                : undefined}
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </span>
  )
}

const HistoryButtons = ({ menu }: { menu?: boolean }) => {
  const intl = useIntl()
  const back = useLocationProperty(canGoBack)
  const forward = useLocationProperty(canGoForward)
  const previous = intl.formatMessage({ id: 'Back', defaultMessage: 'Back' })
  const next = intl.formatMessage({ id: 'Forward#browser history', defaultMessage: 'Forward', description: 'browser history' })
  if (menu) return (
    <>
      <button type="button" className="item" disabled={!back} onClick={goBack}><ChevronLeft size={18} aria-hidden="true"/>{previous}</button>
      <button type="button" className="item" disabled={!forward} onClick={goForward}><ChevronRight size={18} aria-hidden="true"/>{next}</button>
    </>
  )
  return (
    <span className="history">
      <button type="button" title={previous} aria-label={previous} aria-disabled={!back} onClick={goBack}>
        <ChevronLeft size={20} aria-hidden="true"/>
      </button>
      <button type="button" title={next} aria-label={next} aria-disabled={!forward} onClick={goForward}>
        <ChevronRight size={20} aria-hidden="true"/>
      </button>
    </span>
  )
}

export const Header = () => {
  const [onLoginCallback] = useRoute(getRouterRoutePath(Route.LOGIN_CALLBACK))
  const [onWatch] = useRoute(getRouterRoutePath(Route.WATCH))
  const [onChapter] = useRoute(getRouterRoutePath(Route.READ))
  const [onBook] = useRoute(getRouterRoutePath(Route.READ_BOOK))
  const onRead = onChapter || onBook
  const readerSide = useSetting(readerSidebar, watchReaderSidebar)
  // /login/callback is an OAuth redirect target that calls close() on mount, not a page anyone reads. A header there
  // would mount the account broker's cross-origin iframe and a subscription that are torn down milliseconds later, so it
  // stays bare. The reader draws its own bar where the header would be (`ReaderHeader`), and keeps the header only when
  // its controls are in its sidebar.
  if (onLoginCallback || (onRead && !readerSide)) return null
  return <Navigation docked={onWatch || onRead}/>
}

/**
 * The reader's top bar: stub's home link, search, My list and Settings around `children`, the chapter's line. Its search
 * waits for Enter, and Escape or its cross closes it empty.
 */
export const ReaderHeader = ({ children }: { children: ComponentChildren }) =>
  <div className="bar top"><Navigation reader={children}/></div>

const Navigation = ({ docked, reader }: { docked?: boolean, reader?: ComponentChildren }) => {
  const intl = useIntl()
  const [path, navigate] = useLocation()
  const inReader = reader !== undefined
  const narrow = useMediaQuery(NARROW) && !inReader && offersCalendar()
  const Row = inReader ? 'div' : 'header'
  const [onSearch] = useRoute(getRouterRoutePath(Route.SEARCH))
  // The filters live in the query string, so both halves of the box read it: the value shown, and the
  // filter set a keystroke must carry forward, so typing never wipes the year, season, format and
  // genres a user had set.
  const filters = parseSearchFilters(useSearch())
  const page = pageOver(path, globalThis.history?.state)?.under.split('?')[0] ?? path
  const section = onSearch ? readingCategory(filters.category) : READING_CATEGORIES.find(item => item.path === page)
  const current = section?.value ?? site
  const routeQuery = filters.query
  const [query, setQuery] = useState(routeQuery)
  const inputRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const historyVisible = useSetting(historyButtons.read, historyButtons.watch) && !inReader
  const historyInMenu = useMediaQuery('(max-width: 389px)') && historyVisible
  useHeaderFit(inputRef, intl.locale, LINKS_FROM, historyVisible)
  // on the search page the page itself takes a pasted or dropped picture
  const { searchPicture } = usePictureSearch()
  usePictureInput(searchPicture, !onSearch, formRef)
  // A phone should still have its Sites button on arrival from a reading link.
  const expandSearch = onSearch && !section
  const [searchOpen, setSearchOpen] = useState(expandSearch)

  useEffect(() => setSearchOpen(expandSearch), [expandSearch])

  useEffect(() => {
    if (searchOpen && !expandSearch) inputRef.current?.focus()
  }, [searchOpen])

  useEffect(() => {
    if (document.activeElement !== inputRef.current && routeQuery !== query) setQuery(routeQuery)
  }, [routeQuery])

  // Pushes from any other page, so Back returns there, and replaces on the search page.
  const runSearch = (value: string) => {
    const trimmed = value.trim()
    if (!trimmed && !onSearch) return
    navigate(searchPath({ ...filters, category: section?.value ?? filters.category, query: trimmed }), { replace: onSearch })
  }

  const toggle = useRef<HTMLButtonElement>(null)
  // the reader's bar draws the button that opens its field below 1100 px alone: from there the field stays in the row
  const toggled = () => Boolean(toggle.current?.getClientRects().length)
  // the reader's field closes empty, and gives the focus back to the button that opened it, or keeps it where none does
  const closeSearch = () => {
    setSearchOpen(false)
    if (!inReader) return
    setQuery('')
    if (toggled()) requestAnimationFrame(() => toggle.current?.focus({ preventScroll: true }))
  }
  const searchLabel = intl.formatMessage({ id: 'Search', defaultMessage: 'Search' })
  const settingsLabel = intl.formatMessage({ id: 'Settings', defaultMessage: 'Settings' })
  const listLabel = intl.formatMessage({ id: 'My list', defaultMessage: 'My list' })
  const calendarLabel = intl.formatMessage({ id: 'Calendar', defaultMessage: 'Calendar' })

  const start = (
    <div className="start">
      {historyVisible && !historyInMenu && <HistoryButtons/>}
      <Wordmark historyInMenu={historyInMenu} current={current} home={section?.path ?? getRoutePath(Route.HOME)} narrow={narrow}/>
      {!inReader && siteLinks.length > 0 && (
        <nav className="sites">
          <SiteLinks current={current}/>
        </nav>
      )}
    </div>
  )

  return (
    <Row css={style} className={[docked && 'docked', inReader && 'reader-nav', searchOpen && 'searching'].filter(Boolean).join(' ') || undefined}>
      {inReader ? <div className="reader-start">{start}{reader}</div> : start}
      <form
        ref={formRef}
        className={searchOpen ? 'search open' : 'search'}
        // the reader's bar is no header landmark, so its field is a landmark of its own
        role={inReader ? 'search' : undefined}
        aria-label={inReader ? searchLabel : undefined}
        onSubmit={event => {
          event.preventDefault()
          runSearch(query)
          inputRef.current?.blur()
        }}
        // an empty field closes once focus leaves it, and stays open while focus moves on to its own buttons
        onFocusOut={event => {
          if ((inReader || !query.trim()) && !event.currentTarget.contains(event.relatedTarget as Node | null)) setSearchOpen(false)
        }}
      >
        <input
          ref={inputRef}
          type="text"
          value={query}
          enterKeyHint={inReader ? 'search' : undefined}
          placeholder={inReader || section || narrow ? searchLabel : intl.formatMessage(PLACEHOLDERS[site])}
          aria-label={searchLabel}
          onInput={event => {
            const value = event.currentTarget.value
            setQuery(value)
            // in the reader a search leaves the chapter, so it waits for Enter rather than going at the first letter
            if (!inReader) runSearch(value)
          }}
          onKeyDown={event => {
            if (event.key !== 'Escape') return
            closeSearch()
            if (!inReader || toggled()) inputRef.current?.blur()
          }}
        />
        <PictureButton onPicture={searchPicture} size={20}/>
        <QuickJump filters={{ ...filters, category: section?.value ?? filters.category }}/>
        <button
          type="button"
          className="search-close"
          aria-label={intl.formatMessage({ id: 'Close search', defaultMessage: 'Close search' })}
          // keeps the field focused through the press, so its blur does not close the row under the finger
          onPointerDown={event => event.preventDefault()}
          onClick={closeSearch}
        >
          <X size={18}/>
        </button>
      </form>
      <button
        type="button"
        ref={toggle}
        className="icon-button search-toggle"
        aria-label={searchLabel}
        aria-expanded={searchOpen}
        onClick={() => setSearchOpen(true)}
      >
        <Search size={20}/>
      </button>
      <div className="actions">
        {!inReader && <PartyWidget/>}
        {/* the trackers keep anime alone */}
        {site === 'anime' || site === 'stub'
          ? (
            <Link to={getRoutePath(Route.LIST)} className="icon-button list-link" aria-label={listLabel} title={listLabel}>
              <ListVideo size={20} aria-hidden="true"/>
              {!inReader && <span className="label" aria-hidden="true">{listLabel}</span>}
            </Link>
          )
          : undefined}
        {offersCalendar()
          ? (
            <Link to={getRoutePath(Route.CALENDAR)} className={siteLinks.length ? 'icon-button calendar-link in-menu' : 'icon-button calendar-link'} aria-label={calendarLabel} title={calendarLabel}>
              <CalendarDays size={20}/>
            </Link>
          )
          : undefined}
        <Link to={getRoutePath(Route.SETTINGS)} className="icon-button" aria-label={settingsLabel} title={settingsLabel}>
          <Settings size={20} aria-hidden="true"/>
          {!inReader && <span className="label" aria-hidden="true">{settingsLabel}</span>}
        </Link>
        {!inReader && <AccountWidget/>}
      </div>
    </Row>
  )
}

export default Header
