import type { ComponentChildren } from 'preact'
import type { SourceAccess } from '../plugin-api'

import { css } from '@emotion/react'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useRouter, Link } from 'wouter'

import { NAME_LIST } from '../i18n'
import { languageName } from '../sources/catalog'
import { siteStatuses } from '../tracking/site-status'
import { useHiddenIcons } from '../sources/hidden-icons'
import { nextThumbnail } from '../utils/thumbnails'
import Placeholder from './placeholder'
import SourcePopup from './source-popup'

/** One concrete pick within an origin, e.g. a single release out of several. */
export type SourceRelease = {
  uri: string
  label: string
  href?: string
  external: boolean
  active: boolean
  videoQualities?: readonly string[] | null
  audioQualities?: readonly string[] | null
  audioLanguages?: readonly string[] | null
  subtitleLanguages?: readonly string[] | null
}

export type WatchSource = {
  id: string
  uri?: string
  name: string
  icon?: string | null
  color?: string | null
  href?: string
  external: boolean
  active: boolean
  /**
   * Every handle this origin contributed for the episode, when there is more than one.
   *
   * An origin used to resolve to exactly one handle via `handles.find(h => h.origin === id)`, which
   * silently dropped the rest: a source contributing five releases for one episode showed a single
   * button pointing at whichever sorted first. When this is set the origin expands into a choice
   * instead, and the compact selector routes to the watch page so the choice has somewhere to happen.
   */
  releases?: SourceRelease[]
  /** set when the source is a plugin that renders its own picker, which replaces the inline list */
  picker?: { pluginUri: string }
  /** set when a plugin source exposes generic `catalogItems` metadata for Stub's source browser */
  hasCatalog?: true
  /**
   * What the watch page's card shows, and nothing else does: the pictures to try in order (the
   * source's own, then the episode's), and what the source states about its stream before it plays,
   * as the Episode fields of the same names carry it.
   */
  thumbnails?: readonly { url: string }[]
  videoQualities?: readonly string[] | null
  audioQualities?: readonly string[] | null
  audioLanguages?: readonly string[] | null
  subtitleLanguages?: readonly string[] | null
  /** What playing the source needs, which its card in Cards names in a tag. */
  access?: SourceAccess
  /** Available playback methods when a normal browser alone is insufficient. */
  requirement?: 'extension' | 'either'
}

const BRAND_COLORS: Record<string, string> = {
  cr: '#f47521',
  nf: '#e50914',
  jw: '#fcd53f',
  disney: '#0063e5',
  amazon: '#00a8e1',
  appletv: '#e8e8ed',
  hulu: '#1ce783',
  hbo: '#7b5cff',
  peacock: '#069de0',
  paramount: '#0064ff',
  fubo: '#fa4616',
}

const FALLBACK_COLOR = '#9aa0a6'

/** The colour a source is drawn in: its own, else its brand's, else a neutral grey. */
export const brandColor = (source: WatchSource) => source.color || BRAND_COLORS[source.id] || FALLBACK_COLOR

export const style = css`
  display: flex;
  flex-direction: column;
  gap: 1.1rem;

  .label {
    font-size: 1.2rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.4);
  }

  .list {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
  }

  .source {
    --brand: ${FALLBACK_COLOR};
    position: relative;
    display: flex;
    align-items: center;
    gap: 1.1rem;
    min-width: 17rem;
    padding-block: 0.9rem;
    padding-inline: 1.1rem 1.4rem;
    background: rgb(28, 28, 30);
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 1rem;
    color: #fff;
    text-decoration: none;
    overflow: hidden;
    transition: transform 0.15s ease, border-color 0.15s ease, background 0.15s ease;

    &::before {
      content: '';
      position: absolute;
      inset-inline-start: 0;
      top: 0;
      bottom: 0;
      width: 3px;
      background: var(--brand);
      opacity: 0.45;
      transition: opacity 0.15s ease, width 0.15s ease;
    }

    &:is(a, button) { cursor: pointer; }

    &:is(a, button):hover {
      transform: translateY(-2px);
      background: rgb(34, 34, 37);
      border-color: color-mix(in srgb, var(--brand) 55%, transparent);

      &::before {
        opacity: 1;
      }

      .play {
        opacity: 0.9;
      }
    }

    &.active {
      border-color: var(--brand);
      background:
        linear-gradient(
          to var(--inline-end, right),
          color-mix(in srgb, var(--brand) 24%, transparent),
          color-mix(in srgb, var(--brand) 7%, transparent)
        );

      &::before {
        width: 4px;
        opacity: 1;
      }
    }

    .icon {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      width: 3.2rem;
      height: 3.2rem;
      border-radius: 0.7rem;
      background: color-mix(in srgb, var(--brand) 16%, rgba(255, 255, 255, 0.04));
      color: var(--brand);
      font-size: 1.6rem;
      font-weight: 700;
      text-transform: uppercase;
      overflow: hidden;

      img {
        width: 100%;
        height: 100%;
        object-fit: contain;
        padding: 0.45rem;
        box-sizing: border-box;
      }
    }

    .name {
      flex: 1;
      font-size: 1.45rem;
      font-weight: 600;
      white-space: nowrap;
    }

    .play,
    .playing {
      flex-shrink: 0;
    }

    .count {
      flex-shrink: 0;
      padding: 0.1rem 0.6rem;
      border-radius: 1rem;
      background: color-mix(in srgb, var(--brand) 22%, rgba(255, 255, 255, 0.06));
      color: var(--brand);
      font-size: 1.1rem;
      font-weight: 700;
    }

    .play {
      font-size: 1rem;
      color: var(--brand);
      opacity: 0;
      transition: opacity 0.15s ease;
    }

    .playing {
      display: flex;
      align-items: flex-end;
      gap: 2px;
      height: 1.4rem;

      i {
        width: 3px;
        background: var(--brand);
        border-radius: 1px;
        transform-origin: bottom;
        animation: source-eq 0.9s ease-in-out infinite;
      }

      i:nth-of-type(1) {
        height: 45%;
        animation-delay: 0s;
      }

      i:nth-of-type(2) {
        height: 100%;
        animation-delay: 0.2s;
      }

      i:nth-of-type(3) {
        height: 70%;
        animation-delay: 0.4s;
      }
    }
  }

  &:not(.film) .list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(24rem, 1fr));

    @media (max-width: 768px) {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .source.detailed {
    flex-direction: column;
    align-items: stretch;
    gap: 0;
    min-width: 0;
    padding: 0;

    .thumbnail {
      display: block;
      width: 100%;
      aspect-ratio: 16 / 9;
      object-fit: cover;
      background: rgba(255, 255, 255, 0.04);
    }

    .body {
      display: flex;
      flex-direction: column;
      gap: 0.7rem;
      min-width: 0;
      padding-block: 0.9rem 1.1rem;
      padding-inline: 1.1rem 1.4rem;
    }

    .head {
      display: flex;
      align-items: center;
      gap: 1.1rem;
    }

    .name {
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .qualities {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }

    .languages {
      display: flex;
      gap: 0.6rem;
      color: rgba(255, 255, 255, 0.75);
      font-size: 1.2rem;
    }

    .languages-label {
      flex-shrink: 0;
      color: rgba(255, 255, 255, 0.45);
      font-weight: 600;
    }

    .names {
      min-width: 0;
    }

    .more {
      display: none;
      flex-shrink: 0;
    }

    /* Where a pointer can hover, the first three names and how many more, the rest in the tooltip and
       still read out; a phone, or a card the keyboard is on, lists them all. The names give way first,
       so how many more there are stays on screen. */
    @media (hover: hover) {
      &:not(:focus-visible) {
        .languages {
          white-space: nowrap;
        }

        .names {
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .rest {
          position: absolute;
          width: 1px;
          height: 1px;
          overflow: hidden;
          clip-path: inset(50%);
        }

        .more {
          display: block;
        }
      }
    }

    /* the picture beside what it says, so a phone's column of cards stays short */
    @media (max-width: 768px) {
      flex-direction: row;

      .thumbnail {
        flex-shrink: 0;
        align-self: center;
        width: 12rem;
        margin-inline-start: 0.4rem;
        border-radius: 0.6rem;
      }

      .body {
        flex: 1;
      }
    }
  }

  /* a film's are as wide as what they hold, and a name wraps only in one wider than its row */
  &.film .list > .source {
    min-width: 0;

    .name {
      white-space: normal;
    }
  }

  /* one source's box: its icon and padding, and its border */
  .pending {
    min-width: 17rem;
    height: calc(5rem + 2px);
    border-radius: 1rem;
  }

  .source-group {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;

    .source {
      width: 100%;
      font: inherit;
      text-align: start;
    }

    .chevron {
      flex-shrink: 0;
      font-size: 1rem;
      color: rgba(255, 255, 255, 0.45);

      /* a font mirrors the picker's › by itself, and not this ▸ */
      &.closed:dir(rtl) {
        scale: -1 1;
      }
    }
  }

  .releases {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding-inline-start: 1.2rem;
    border-inline-start: 1px solid rgba(255, 255, 255, 0.08);

    .release {
      display: flex;
      align-items: center;
      gap: 0.8rem;
      padding: 0.6rem 1rem;
      border-radius: 0.7rem;
      background: rgba(255, 255, 255, 0.03);
      color: rgba(255, 255, 255, 0.75);
      font-size: 1.25rem;
      text-decoration: none;
      transition: background 0.12s ease, color 0.12s ease;

      &[href]:hover {
        background: rgba(255, 255, 255, 0.07);
        color: #fff;

        .play {
          opacity: 0.9;
        }
      }

      &.active {
        background: color-mix(in srgb, var(--brand) 18%, transparent);
        color: #fff;
      }
    }

    .release-label {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  @keyframes source-eq {
    0%, 100% { transform: scaleY(0.35); }
    50% { transform: scaleY(1); }
  }
`

const compactStyle = css`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  min-width: 0;
  gap: 0.7rem;

  .src, .more-sources { flex: none; }

  .more-sources {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 2.8rem;
    max-width: 100%;
    padding: 0.35rem 0.8rem;
    border: 1px solid #ffffff30;
    border-radius: 0.6rem;
    background: #ffffff0d;
    font: inherit;
    font-size: 1.3rem;
    font-weight: 600;
    color: #fff;
    cursor: pointer;
    overflow-wrap: anywhere;
  }

  .more-sources:hover { background: #ffffff21; }
  .more-sources:focus-visible, .src:focus-visible { outline: 2px solid white; outline-offset: 2px; }

  .more-sources[aria-expanded=true] {
    width: 2.8rem;
    padding: 0;
    &::before {
      content: '';
      width: .75rem;
      height: .75rem;
      border-block-start: 2px solid currentColor;
      border-inline-start: 2px solid currentColor;
      transform: translateY(.2rem) rotate(45deg);
    }
    &:dir(rtl)::before { transform: translateY(.2rem) rotate(-45deg); }
  }

  @media (max-width: 768px) {
    &:has(.src:nth-child(5)) {
      gap: .4rem;
      .src .icon, .more-sources[aria-expanded=true] { width: 2.4rem; height: 2.4rem; }
      .src .icon img { padding: .2rem; }
      .more-sources { min-height: 2.4rem; font-size: 1.2rem; padding-inline: .5rem; }
    }
  }

  .src {
    --brand: ${FALLBACK_COLOR};
    display: flex;
    text-decoration: none;
    border-radius: 0.6rem;
    transition: transform 0.12s ease;

    &:is(a, button):hover {
      transform: translateY(-2px);
    }

    .icon {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 2.8rem;
      height: 2.8rem;
      border-radius: 0.6rem;
      border: 1px solid transparent;
      background: color-mix(in srgb, var(--brand) 18%, rgba(255, 255, 255, 0.05));
      color: var(--brand);
      font-size: 1.3rem;
      font-weight: 700;
      text-transform: uppercase;
      overflow: hidden;
      transition: border-color 0.12s ease, background 0.12s ease;

      img {
        width: 100%;
        height: 100%;
        object-fit: contain;
        padding: 0.4rem;
        box-sizing: border-box;
      }
    }

    &[href]:hover .icon {
      border-color: var(--brand);
      background: color-mix(in srgb, var(--brand) 30%, rgba(255, 255, 255, 0.05));
    }
  }
`

const Languages = ({ label, tags }: { label: string, tags?: readonly string[] | null }) => {
  const intl = useIntl()
  const names = [...new Set((tags ?? []).map(tag => languageName(intl, tag)))]
  if (!names.length) return null
  // the list as the language joins it, cut before its fourth name: the rest is drawn only where the card has room
  const parts = intl.formatListToParts(names, NAME_LIST)
  const fourth = parts.filter(part => part.type === 'element')[3]
  const cut = fourth ? parts.indexOf(fourth) - 1 : parts.length
  const text = (from: number, to?: number) => parts.slice(from, to).map(part => part.value).join('')
  return (
    <span className="languages" title={intl.formatMessage({ id: '{label}: {names}', defaultMessage: '{label}: {names}' }, { label, names: text(0) })}>
      <span className="languages-label">{label}</span>
      <span className="names">
        {text(0, cut)}
        {fourth ? <span className="rest">{text(cut)}</span> : undefined}
      </span>
      {fourth ? <span className="more" aria-hidden="true">{intl.formatNumber(names.length - 3, { signDisplay: 'always' })}</span> : undefined}
    </span>
  )
}

/** What a click on a source does, drawn the same in every language. */
export const MARKS = { play: '▶', picker: '›', open: '▾', closed: '▸' } as const

/** What playing a source needs, as a tag on its card: Premium for a paid plan, which says its account too, Account for a login alone, nothing otherwise. */
export const AccessTag = ({ access, origin }: { access?: SourceAccess, origin?: string }) => {
  const intl = useIntl()
  const [, changed] = useState(0)
  useLayoutEffect(() => {
    if (origin === 'cr' && access === 'paid') return siteStatuses.watch('crunchyroll', () => changed(value => value + 1))
  }, [origin, access])
  if (access === 'paid' && origin === 'cr' && siteStatuses.read('crunchyroll')?.noPlan) {
    return <span className="access">{intl.formatMessage({ id: 'No plan#source access', defaultMessage: 'No plan', description: 'source access' })}</span>
  }
  if (access === 'paid') return <span className="access">{intl.formatMessage({ id: 'Premium#source access', defaultMessage: 'Premium', description: 'source access' })}</span>
  if (access === 'account') return <span className="access">{intl.formatMessage({ id: 'Account#source access', defaultMessage: 'Account', description: 'source access' })}</span>
  return null
}

/** The method needed to play the title, separate from any paid plan on the site. */
export const PlaybackTag = ({ requirement }: Pick<WatchSource, 'requirement'>) => {
  const intl = useIntl()
  if (!requirement) return null
  return <span className="playback-requirement">{requirement === 'either'
    ? intl.formatMessage({ id: 'Extension or Desktop', defaultMessage: 'Extension or Desktop' })
    : intl.formatMessage({ id: 'Extension', defaultMessage: 'Extension' })}</span>
}

export const detailed = (source: WatchSource) =>
  Boolean(source.thumbnails?.length || source.videoQualities?.length || source.audioQualities?.length || source.audioLanguages?.length || source.subtitleLanguages?.length)

/** The watch page's card: the source's picture over its usual row, then what its stream offers, after the caller's tag when it has one. */
export const Details = ({ source, head, tag }: { source: WatchSource, head: ComponentChildren, tag?: ComponentChildren }) => {
  const intl = useIntl()
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set())
  const thumbnail = nextThumbnail(source.thumbnails, failed)
  const qualities = [...source.videoQualities ?? [], ...source.audioQualities ?? []]
  return (
    <>
      {thumbnail ? <img className="thumbnail" src={thumbnail} alt="" loading="lazy" onError={() => setFailed(seen => new Set(seen).add(thumbnail))}/> : undefined}
      <span className="body">
        <span className="head">{head}</span>
        {tag || qualities.length ? <span className="qualities">{tag}{qualities.map(quality => <span key={quality} className="count">{quality}</span>)}</span> : undefined}
        <Languages label={intl.formatMessage({ id: 'Audio', defaultMessage: 'Audio' })} tags={source.audioLanguages}/>
        <Languages label={intl.formatMessage({ id: 'Subtitles', defaultMessage: 'Subtitles' })} tags={source.subtitleLanguages}/>
      </span>
    </>
  )
}

export const SourceIcon = ({ source }: { source: WatchSource }) => {
  const [failed, setFailed] = useState(false)
  return (
    <span className="icon">
      {source.icon && !failed
        ? <img src={source.icon} alt="" onError={() => setFailed(true)} />
        : source.name.charAt(0)}
    </span>
  )
}

/** Internal route link that uses client navigation by default, or a native new-tab anchor preserving router hrefs. */
export const RouteLink = (
  { newTab, href, ...props }:
  { newTab?: boolean, href: string, className?: string, style?: Record<string, string>, title?: string, 'aria-current'?: 'true' | 'page', 'aria-label'?: string, onClick?: () => void, children?: ComponentChildren }
) => {
  const router = useRouter()
  if (!newTab) return <Link {...props} href={href}/>
  const resolved = router.hrefs(href[0] === '~' ? href.slice(1) : router.base + href, router)
  return <a {...props} href={resolved} target="_blank" rel="noopener noreferrer"/>
}

/**
 * Only the app's watch and reader routes can open media. An offer without
 * either route stays visible as availability information, even in new-tab mode.
 */
export const SourceLink = (
  { external, openInNewTab, href, ...props }:
  { external: boolean, openInNewTab?: boolean, href?: string, className: string, style?: Record<string, string>, title?: string, 'aria-current'?: 'true' | 'page', 'aria-label'?: string, children?: ComponentChildren }
) =>
  !external && href && (href.startsWith('/watch/') || href.startsWith('/read/'))
    ? <RouteLink {...props} href={href} newTab={openInNewTab}/>
    : <span {...props}/>

const FOLDED_ICONS = 5

/** Measure the entire set against the uncut title, independently of which icons are currently rendered. */
const CompactSources = ({ sources, openInNewTab }: { sources: WatchSource[], openInNewTab: boolean }) => {
  const intl = useIntl()
  const strip = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const focusNew = useRef(false)
  const [fits, setFits] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const count = sources.length
  const many = count > FOLDED_ICONS

  useLayoutEffect(() => {
    const icons = strip.current
    const origins = icons?.parentElement
    const header = origins?.closest('.episode .header')
    const title = header?.querySelector<HTMLElement>('.title')
    if (!many || !icons || !origins) {
      setExpanded(false)
      return
    }
    const measure = () => {
      // A settings change can replace the first link without changing the count.
      const first = icons.firstElementChild
      if (!first) return
      const style = getComputedStyle(origins)
      const gap = parseFloat(getComputedStyle(icons).columnGap) || 0
      const width = first.getBoundingClientRect().width * count + gap * (count - 1)
      // On phones the title has a line of its own. Keep the loading mark's
      // reserved space in either layout, even after the mark disappears.
      const beside = header && getComputedStyle(header).flexWrap === 'nowrap'
      const room = (header ?? origins).getBoundingClientRect().width
        - (beside && title ? title.scrollWidth : 0)
        - (parseFloat(style.marginInlineStart) || 0) - (parseFloat(style.paddingInlineEnd) || 0)
      const all = width > 0 && width <= room
      setFits(all)
      if (all) setExpanded(false)
    }
    measure()
    let frame = 0
    const resize = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    })
    resize.observe(header ?? origins)
    resize.observe(icons)
    if (title) resize.observe(title)
    document.fonts?.addEventListener('loadingdone', measure)
    return () => {
      resize.disconnect()
      cancelAnimationFrame(frame)
      document.fonts?.removeEventListener('loadingdone', measure)
    }
  }, [count, intl.locale])

  // The control comes after the icons, so keyboard users would otherwise
  // Tab past the sources they just revealed.
  useLayoutEffect(() => {
    if (!expanded || !focusNew.current) return
    focusNew.current = false
    strip.current?.querySelector<HTMLElement>(`a.src:nth-child(n+${FOLDED_ICONS + 1})`)?.focus()
  }, [expanded])

  const overflow = many && !fits
  const label = intl.formatMessage({ id: 'Show less', defaultMessage: 'Show less' })
  const more = overflow && !expanded && '+' + intl.formatMessage(
    { id: '{count, plural, one {{count} source} other {{count} sources}}', defaultMessage: '{count, plural, one {{count} source} other {{count} sources}}' },
    { count: count - FOLDED_ICONS },
  )
  const visible = overflow && !expanded ? sources.slice(0, FOLDED_ICONS) : sources
  return (
    <div css={compactStyle} ref={strip} data-many={many || undefined} onKeyDown={event => {
      if (expanded && event.key === 'Escape') {
        event.stopPropagation()
        setExpanded(false)
        toggle.current?.focus()
      }
    }}>
      {visible.map(source => {
        const name = source.external ? source.name : intl.formatMessage({ id: 'Watch on {name}', defaultMessage: 'Watch on {name}' }, { name: source.name })
        return (
          <SourceLink
            key={source.id}
            className="src"
            style={{ '--brand': brandColor(source) }}
            href={source.href}
            external={source.external}
            openInNewTab={openInNewTab}
            title={name}
            aria-label={name}
          >
            <SourceIcon source={source} />
          </SourceLink>
        )
      })}
      {overflow && (
        <button ref={toggle} type="button" className="more-sources" dir="auto" aria-expanded={expanded}
          aria-label={expanded ? label : undefined} title={expanded ? label : undefined}
          onClick={event => {
            focusNew.current = !expanded && event.detail === 0
            setExpanded(!expanded)
          }}>
          {more}
        </button>
      )}
    </div>
  )
}

/**
 * Where an episode plays or can be watched. `compact` folds only when short on space. `film` draws a film's buttons on its own
 * page: no label, every playable source a link (one with several releases opens the watch page), and a placeholder while
 * `pending`. Both leave out a source whose icon is hidden in Settings.
 */
export const SourceSelector = (
  { sources, compact = false, film = false, pending = false, openInNewTab = false, onPickRelease }:
  { sources: WatchSource[], compact?: boolean, film?: boolean, pending?: boolean, openInNewTab?: boolean, onPickRelease?: (uri: string) => void }
) => {
  const intl = useIntl()
  const [picking, setPicking] = useState<WatchSource | null>(null)
  const hidden = useHiddenIcons()
  const shown = film || compact ? sources.filter(source => !hidden.has(source.id)) : sources

  if (!shown.length && !(film && pending)) return null

  if (compact) return <CompactSources sources={shown} openInNewTab={openInNewTab}/>

  return (
    <div css={style} className={film ? 'watch film' : 'watch'}>
      {film ? undefined : <div className="label">{intl.formatMessage({ id: 'Watch on', defaultMessage: 'Watch on' })}</div>}
      <div className="list">
        {shown.length ? undefined : <Placeholder className="pending"/>}
        {shown.map(source => {
          if (source.releases && source.releases.length > 1 && !film) {
            return <MultiReleaseSource key={source.id} source={source} onOpenPicker={() => setPicking(source)} />
          }
          const head = (
            <>
              <SourceIcon source={source} />
              <span className="name">{source.name}</span>
              {source.releases && source.releases.length > 1 ? <span className="count">{source.releases.length}</span> : undefined}
              {source.active
                ? <span className="playing"><i/><i/><i/></span>
                : source.external
                  ? undefined
                  : <span className="play">{MARKS.play}</span>}
            </>
          )
          const card = !film && detailed(source)
          return (
            <SourceLink
              key={source.id}
              className={`source${card ? ' detailed' : ''}${source.active ? ' active' : ''}`}
              aria-current={source.active ? 'true' : undefined}
              style={{ '--brand': brandColor(source) }}
              href={source.href}
              external={source.external}
              title={source.name}
            >
              {card ? <Details source={source} head={head}/> : head}
            </SourceLink>
          )
        })}
      </div>
      {picking?.picker
        ? (
          <SourcePopup
            pluginUri={picking.picker.pluginUri}
            origin={picking.id}
            name={picking.name}
            uris={(picking.releases ?? []).map(release => release.uri)}
            playing={picking.releases?.find(release => release.active)?.uri}
            onPick={uri => { setPicking(null); onPickRelease?.(uri) }}
            onClose={() => setPicking(null)}
          />
        )
        : undefined}
    </div>
  )
}

const MultiReleaseSource = ({ source, onOpenPicker }: { source: WatchSource, onOpenPicker: () => void }) => {
  const intl = useIntl()
  const releases = source.releases ?? []
  const [open, setOpen] = useState(releases.some(release => release.active))
  // a plugin that renders its own picker replaces the inline list entirely: it knows what its entries
  // are (metrics, size, subtitle tracks) where stub only ever sees a flattened label
  const owned = Boolean(source.picker)
  const head = (
    <>
      <SourceIcon source={source} />
      <span className="name">{source.name}</span>
      <span className="count">{releases.length}</span>
      <span className={!owned && !open ? 'chevron closed' : 'chevron'}>{owned ? MARKS.picker : open ? MARKS.open : MARKS.closed}</span>
    </>
  )
  const card = detailed(source)
  return (
    <div className="source-group" style={{ '--brand': brandColor(source) }}>
      <button
        type="button"
        className={`source${card ? ' detailed' : ''}${source.active ? ' active' : ''}`}
        aria-current={source.active ? 'true' : undefined}
        style={{ '--brand': brandColor(source) }}
        onClick={() => owned ? onOpenPicker() : setOpen(value => !value)}
        title={intl.formatMessage({ id: '{count, plural, one {{count} release on {name}} other {{count} releases on {name}}}', defaultMessage: '{count, plural, one {{count} release on {name}} other {{count} releases on {name}}}' }, { count: releases.length, name: source.name })}
        aria-expanded={owned ? undefined : open}
        aria-haspopup={owned ? 'dialog' : undefined}
      >
        {card ? <Details source={source} head={head}/> : head}
      </button>
      {!owned && open
        ? (
          <div className="releases">
            {releases.map(release => (
              <SourceLink
                key={release.uri}
                className={`release${release.active ? ' active' : ''}`}
                aria-current={release.active ? 'true' : undefined}
                href={release.href}
                external={release.external}
                title={release.label}
              >
                <span className="release-label">{release.label}</span>
                {release.active
                  ? <span className="playing"><i/><i/><i/></span>
                  : release.external
                    ? undefined
                    : <span className="play">{MARKS.play}</span>}
              </SourceLink>
            ))}
          </div>
        )
        : undefined}
    </div>
  )
}

export default SourceSelector
