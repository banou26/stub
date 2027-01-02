import type { ComponentChildren } from 'preact'
import type { MessageDescriptor } from 'react-intl'
import type { AccountsProps } from './accounts'

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { css } from '@emotion/react'
import { ChevronDown, ChevronUp, Eye, EyeOff, GripVertical, Search, X } from 'lucide-react'
import { defineMessages, useIntl } from 'react-intl'

import OriginIcon from '../../components/origin-icon'
import { switchStyle } from '../../components/switch-style'
import { onPluginsChange, pluginStatuses, type PluginStatus } from '../../plugins'
import { builtInSources, drawnAs } from '../../sources/built-in'
import { setIconShown, useHiddenIcons } from '../../sources/hidden-icons'
import { readDisabledSources, setSourceEnabled, turnSourcesOn, watchDisabledSources } from '../../sources/disabled-sources'
import { mergeOrder, readMergeOrder, watchMergeOrder, writeMergeOrder } from '../../sources/merge-order'
import { DEFAULT_PLAY_ORDER, moved, playOrder, readPlayOrder, watchPlayOrder, writePlayOrder } from '../../sources/play-order'
import { siteAsks } from '../../site'
import { sourceWebsite } from '../../utils/url'
import { READING_ORIGINS } from '../../worker/graph/plugins/origins'
import { SourceAccount } from './accounts'
import { CountryRow } from './country'
import { reorder } from './reorder'

const style = css`
  container: sources / inline-size;

  & [hidden] { display: none !important; }

  .sources-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-block-end: 1.6rem;
  }
  .sources-head #settings-section-title { margin: 0; }
  .source-search {
    display: flex;
    align-items: center;
    gap: .8rem;
    min-width: 0;
    width: 24rem;
    padding-inline: 1rem .2rem;
    border: 1px solid var(--stub-edge, #39393d);
    border-radius: .8rem;
    color: var(--settings-muted);
    background: var(--settings-panel);
  }
  .source-search:focus-within { border-color: var(--settings-accent); }
  .source-search input {
    flex: 1;
    min-width: 0;
    height: 3.4rem;
    font: inherit;
    font-size: 1.35rem;
    color: var(--stub-text, white);
    background: none;
    border: none;
    outline: none;
    appearance: none;
  }
  .source-search input::-webkit-search-cancel-button { appearance: none; }
  .source-search input::placeholder { color: var(--settings-muted); }
  .source-search svg { flex: none; }
  .source-search button { width: 3.2rem; padding: 0; background: transparent; border: 0; }
  @media (max-width: 768px) {
    .sources-head { margin-block-end: 1rem; }
    .source-search { width: 100%; }
  }

  h3.part {
    margin: 2rem 0 0.8rem;
    font-size: 1.4rem;
    font-weight: 600;
    color: var(--stub-text, #ededee);
  }

  .part-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 1.6rem;
    color: var(--settings-muted);
    font-size: 1.3rem;
    padding: 0.6rem var(--settings-pad);
    border-block-start: 1px solid var(--settings-line);
  }

  .part-head .link-button { margin-inline-start: auto; }

  @container sources (min-width: 58rem) {
    .rows.overview { flex-direction: row; align-items: center; }
    .overview .row { flex: 1; }
    .part-head {
      max-width: 46%;
      padding-block: 0;
      border-block-start: 0;
      border-inline-start: 1px solid var(--settings-line);
    }
  }

  .cards {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    background: var(--settings-panel);
    border: 1px solid var(--settings-line);
    border-radius: 1.2rem;
  }

  .card {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-content: center;
    align-items: center;
    gap: 0.5rem 0.8rem;
    min-width: 0;
    min-height: 5.6rem;
    padding: 0.8rem 1.2rem;
  }

  .card:not([hidden]) ~ .card { border-block-start: 1px solid var(--settings-line); }
  ol.cards .card { padding-inline-start: 0.6rem; }
  .card.brief .top { grid-column: 1 / -1; }

  @container sources (min-width: 72rem) {
    .cards:not(.results) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .cards:not(.results) .card:nth-of-type(2) { border-block-start: 0; }
    .cards:not(.results) .card:nth-of-type(even) { border-inline-start: 1px solid var(--settings-line); }
  }

  .card .top {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }

  .card .icon {
    flex: none;
    display: grid;
    place-items: center;
    width: 2.8rem;
    height: 2.8rem;
    border-radius: 0.7rem;
    background: var(--stub-control, #ffffff0f);
    overflow: hidden;
    transition: opacity 0.15s;
  }

  .card .icon img { width: 1.9rem; height: 1.9rem; object-fit: contain; }
  .card .icon .letter { font-size: 1.4rem; font-weight: 600; color: var(--stub-text, #dedee0); }

  .card .title { flex: 1; min-width: 0; }
  /* two digits wide, so the icons of a list past nine line up */
  .card .place { flex: none; width: 1.8rem; white-space: nowrap; text-align: end; font-size: 1.25rem; color: var(--settings-muted); font-variant-numeric: tabular-nums; }
  .card .order { flex: none; display: flex; }

  /* touch-action: none, or a touch on the grip scrolls the page and the drag never starts */
  .card .grip {
    flex: none;
    display: grid;
    place-items: center;
    width: 2.6rem;
    height: 3.8rem;
    margin-inline-end: -0.6rem;
    color: var(--stub-muted, #8d8d93);
    cursor: grab;
    touch-action: none;
    user-select: none;
    -webkit-touch-callout: none;

    svg { width: 1.6rem; height: 1.6rem; }
  }

  .card .grip:hover { color: var(--stub-text, #fff); }

  /* it takes no pointer, so the card under the pointer can be found */
  .card[data-dragging] {
    position: relative;
    z-index: 1;
    pointer-events: none;
    background: var(--settings-panel);
    border-radius: 0.8rem;
    box-shadow: 0 0.8rem 2.4rem rgba(0, 0, 0, 0.6);
  }

  .card[data-over] { outline: 2px solid var(--settings-accent); outline-offset: -2px; }

  .card .order button {
    display: grid;
    place-items: center;
    width: 2.8rem;
    height: 3.2rem;
    padding: 0;
    background: none;
    border: 0;
    color: var(--settings-muted);

    svg { width: 1.7rem; height: 1.7rem; }
  }

  .card .order button:hover:not([aria-disabled='true']) { color: var(--stub-text, #fff); background: var(--stub-hover, #ffffff12); }
  .card .order button[aria-disabled='true'] { opacity: 0.35; cursor: default; }
  .card h4 { font-size: 1.4rem; font-weight: 600; color: var(--stub-text, #f2f2f3); overflow-wrap: anywhere; transition: color 0.15s; }
  .card h4 a { color: inherit; text-decoration: none; }
  .card h4 a:hover, .card h4 a:focus-visible { color: var(--settings-accent); text-decoration: underline; text-underline-offset: 0.2em; }
  .card h4:focus-visible, .card h4 a:focus-visible { outline: 2px solid var(--settings-accent); outline-offset: 3px; }
  .card .from {
    display: block;
    margin-top: 0.15rem;
    font-size: 1.2rem;
    color: var(--settings-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .card.off h4 { color: var(--settings-muted); }
  .card.off .icon { opacity: 0.5; }

  .card .switches {
    display: grid;
    grid-template-columns: 3.8rem 3.2rem;
    gap: .6rem;
  }
  .switches label {
    position: relative;
    display: grid;
    place-items: center;
    min-height: 3.6rem;
    color: var(--settings-muted);
    cursor: pointer;
  }
  .switches label > span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .icon-switch { grid-column: 2; border-radius: .6rem; }
  .icon-switch:hover { color: var(--stub-text, white); background: #ffffff0d; }
  .icon-switch input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
  .icon-switch:has(:focus-visible) { outline: 2px solid var(--settings-accent); outline-offset: 1px; }

  .card .account {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 1rem;
    color: var(--settings-muted);
    overflow-wrap: anywhere;
  }

  ol.cards .account { padding-inline-start: 2.6rem; }
  .card .account .state { margin-inline-end: auto; font-size: 1.25rem; }
  .card .account .state.on { color: var(--stub-ok, #4ade80); }
  .card .account .actions { margin-inline-start: auto; }
  .card .account .actions button { display: inline-flex; align-items: center; gap: 0.6rem; }
  .card .account .actions .confirm + .sync { display: none; }
  .card .account .spin { animation: sources-spin 1s linear infinite; }
  @keyframes sources-spin { to { transform: rotate(360deg); } }
  .card .account p { font-size: 1.3rem; }
  .card .account .note { flex-basis: 100%; }
  .card .account button { padding: 0.4rem 1rem; font-size: 1.3rem; }

  @container sources (max-width: 35rem) {
    .card { padding: .5rem .8rem; gap: .4rem; }
    .card .top { gap: .4rem; }
    .card .top:has(.grip) {
      display: grid;
      grid-template-columns: 2.4rem 2.8rem minmax(0, 1fr) 2.8rem;
      grid-template-rows: 1fr 1fr;
      row-gap: 0;
    }
    .card .grip { grid-area: 1 / 1 / 3; height: 100%; padding-bottom: 1.6rem; margin: 0; }
    .card .place { grid-area: 2 / 1; text-align: center; width: auto; pointer-events: none; }
    .card .top:has(.grip) :is(.icon, .title, .order) { grid-row: 1 / 3; }
    .card .order { flex-direction: column; }
    .card .order button { min-height: 2.6rem; height: 2.6rem; }
    .card .switches { gap: .3rem; }
  }
  @container sources (max-width: 27rem) {
    ol.cards .card:not(.brief) { grid-template-columns: minmax(0, 1fr); }
    .card .switches { justify-self: end; }
  }

  @media (prefers-reduced-motion: reduce) {
    .card .icon, .card h4 { transition: none; }
    .card .account .spin { animation: none; }
  }

  button.link-button {
    padding: 0;
    border: none;
    background: none;
    color: var(--settings-accent);
    font-size: 1.3rem;
    font-weight: 600;
  }

  button.link-button:hover:not([aria-disabled='true']) { color: var(--stub-accent, #ffad77); }
  button.link-button[aria-disabled='true'] { color: var(--settings-muted); cursor: default; }

  .row.empty {
    font-size: 1.3rem;
    color: var(--settings-muted);
  }
`

const MOVE = defineMessages({
  up: { id: 'Move {name} up', defaultMessage: 'Move {name} up' },
  down: { id: 'Move {name} down', defaultMessage: 'Move {name} down' },
  mergeUp: { id: 'Move {name} up in the merge order', defaultMessage: 'Move {name} up in the merge order' },
  mergeDown: { id: 'Move {name} down in the merge order', defaultMessage: 'Move {name} down in the merge order' },
})

// the site a source reads, with its path when it has one: the offline database's site is a project on github.com
const siteOf = (url: string) => {
  const { host, pathname } = new URL(url)
  return host.replace(/^www\./, '') + pathname.replace(/\/$/, '')
}

type Card = {
  origin: string
  name: string
  /** The site it reads, or the address of the package that added it. */
  from: string
  website?: string
  icon?: string | null
  /** The origin its icon is drawn as, when stub draws one. */
  drawn?: string
  /** This site asks it, so it has a switch. */
  asked: boolean
}

// every drawn icon on every site, not only the sources this site asks: Simkl and Watchmode mint `mal`, `anilist` and `cr` handles everywhere.
// A reading platform's is drawn only in a book's chapter list, so only where the site asks it
const BUILT_IN: Card[] = builtInSources
  .map(source => ({ origin: source.origin, name: source.name, from: siteOf(source.url), website: sourceWebsite(source.url), icon: source.icon, drawn: drawnAs(source.origin), asked: siteAsks(source.origin) }))
  .filter(card => card.asked || (card.drawn && !READING_ORIGINS.has(card.origin)))

const addedCards = (plugins: readonly PluginStatus[], subtitlesOnly: boolean): Card[] => plugins.flatMap(plugin => plugin.state === 'connected'
  ? (plugin.sources ?? [])
      .filter(source => Boolean(source.subtitlesOnly) === subtitlesOnly)
      .map(source => ({ origin: source.origin, name: source.name, from: plugin.uri, website: sourceWebsite(source.originUrl), icon: source.icon, drawn: subtitlesOnly || source.isApiOnly ? undefined : source.origin, asked: true }))
  : [])

/**
 * A source's card; in a ranked list it has its place, the grip that drags it and the buttons that move it. A `brief`
 * card is a source's second one, its switches and sign-in on its first.
 */
const SourceCard = ({ card, on, shown, accounts, place, grab, brief, children, filtered }: { filtered: boolean, card: Card, on: boolean, shown: boolean, accounts: AccountsProps, place?: number, grab?: (event: PointerEvent) => void, brief?: boolean, children?: ComponentChildren }) => {
  const intl = useIntl()
  const heading = useRef<HTMLHeadingElement>(null)
  const sourceLabel = intl.formatMessage({ id: '{name} source', defaultMessage: '{name} source' }, { name: card.name })
  const iconLabel = intl.formatMessage({ id: '{name} icon', defaultMessage: '{name} icon' }, { name: card.name })
  return (
    <li hidden={filtered} className={`card${brief ? ' brief' : ''}${on ? '' : ' off'}`} data-source={card.origin}>
      <div className="top">
        {grab ? <span className="grip" aria-hidden="true" onPointerDown={grab}><GripVertical/></span> : undefined}
        {place ? <span className="place" aria-hidden="true">{place}</span> : undefined}
        <span className="icon">
          {card.icon ? <OriginIcon icon={card.icon} name={card.name}/> : <span className="letter" aria-hidden="true">{card.name.charAt(0)}</span>}
        </span>
        <div className="title">
          <h4 ref={heading} tabIndex={-1}>
            {card.website ? <a href={card.website} target="_blank" rel="noopener noreferrer">{card.name}</a> : card.name}
          </h4>
          <span className="from">{card.from}</span>
        </div>
        {children ? <div className="order">{children}</div> : undefined}
      </div>
      {brief
        ? undefined
        : (
          <>
            <div className="switches">
              {card.asked
                ? (
                  <label title={sourceLabel}>
                    <span>{intl.formatMessage({ id: 'Source#switch using a source', defaultMessage: 'Source', description: 'switch using a source' })}</span>
                    <input type="checkbox" role="switch" css={switchStyle} aria-label={sourceLabel} checked={on} onChange={event => setSourceEnabled(card.origin, (event.target as HTMLInputElement).checked)}/>
                  </label>
                )
                : undefined}
              {card.drawn
                ? (
                  <label className="icon-switch" title={iconLabel}>
                    <span>{intl.formatMessage({ id: 'Icon#switch showing a source icon', defaultMessage: 'Icon', description: 'switch showing a source icon' })}</span>
                    {shown ? <Eye size={17} aria-hidden="true"/> : <EyeOff size={17} aria-hidden="true"/>}
                    <input type="checkbox" role="switch" aria-label={iconLabel} checked={shown} onChange={event => setIconShown(card.drawn!, (event.target as HTMLInputElement).checked)}/>
                  </label>
                )
                : undefined}
            </div>
            <SourceAccount origin={card.origin} heading={heading} enabled={on} {...accounts}/>
          </>
        )}
    </li>
  )
}

// whether this page load brought a source's card into view already (SourcesSection)
let brought = false

/**
 * The viewer's country, then a card for every source stub ships with or the viewer added, each with its
 * switches and its sign-in, the ones Play tries first and in the order it tries them, then the built-in
 * ones the merge weighs in the order it weighs them, a player among them again as a brief card. Opened
 * at `?source=<origin>` (a Home widget's link to a tracker's sign-in), it brings that source's card into
 * view with the focus on its name, once a page load; an origin with no card changes nothing, and the
 * address stays as it is.
 */
export const SourcesSection = ({ children, ...accounts }: AccountsProps & { children?: ComponentChildren }) => {
  const intl = useIntl()
  const [plugins, setPlugins] = useState<PluginStatus[]>(pluginStatuses)
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const searchLabel = intl.formatMessage({ id: 'Search sources', defaultMessage: 'Search sources' })
  const [disabled, setDisabled] = useState(() => new Set(readDisabledSources()))
  const [kept, setKept] = useState(readPlayOrder)
  const [keptMerge, setKeptMerge] = useState(readMergeOrder)
  const hidden = useHiddenIcons()
  const refresh = () => setPlugins(pluginStatuses())

  // Re-read on subscribe, not just on notify: a plugin whose frame is already warm connects before the effect subscribes, leaving a connected source stuck reading "connecting"
  useEffect(() => {
    refresh()
    return onPluginsChange(refresh)
  }, [])
  useEffect(() => watchDisabledSources(() => setDisabled(new Set(readDisabledSources()))), [])
  useEffect(() => watchPlayOrder(() => setKept(readPlayOrder())), [])
  useEffect(() => watchMergeOrder(() => setKeptMerge(readMergeOrder())), [])
  const section = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (brought) return
    brought = true
    const origin = new URLSearchParams(globalThis.location?.search).get('source')
    const card = [...section.current?.querySelectorAll<HTMLElement>('.card:not(.brief)') ?? []].find(each => each.dataset.source === origin)
    if (!card) return
    card.scrollIntoView({ block: 'center' })
    card.querySelector('h4')?.focus({ preventScroll: true })
  }, [])

  // every added video source is ranked; subtitle-only sources stay out of Play order in their own section below
  const added = addedCards(plugins, false)
  const subtitleCards = addedCards(plugins, true)
  const players = [...BUILT_IN.filter(card => card.asked && DEFAULT_PLAY_ORDER.includes(card.origin)), ...added]
  const order = playOrder(kept, added.map(card => card.origin))
  const ranked = order.flatMap(origin => players.filter(card => card.origin === origin))
  const merging = mergeOrder(keptMerge)
  const merged = merging.flatMap(origin => BUILT_IN.filter(card => card.origin === origin && card.asked))
  const others = BUILT_IN.filter(card => !players.includes(card) && !merged.includes(card))
  const switched = [...ranked, ...merged.filter(card => !players.includes(card)), ...others, ...subtitleCards].filter(card => card.asked)
  const off = switched.filter(card => disabled.has(card.origin)).length
  const term = query.trim().toLowerCase()
  const matches = (card: Card) => !term || [card.name, card.from, card.origin].some(value => value.toLowerCase().includes(term))

  // a keyed card moved in the DOM loses the focus, so the pressed button takes it back; the end buttons stay
  // focusable for it
  const pressed = useRef<HTMLButtonElement | undefined>(undefined)
  useLayoutEffect(() => {
    pressed.current?.focus()
    pressed.current = undefined
  })

  type Ranking = { cards: Card[], order: string[], write: (order: string[]) => void, up: MessageDescriptor, down: MessageDescriptor }
  const play: Ranking = { cards: ranked, order, write: writePlayOrder, up: MOVE.up, down: MOVE.down }
  const merge: Ranking = { cards: merged, order: merging, write: writeMergeOrder, up: MOVE.mergeUp, down: MOVE.mergeDown }

  const move = (card: Card, step: -1 | 1, at: number, ranking: Ranking) => {
    const end = step < 0 ? at === 0 : at === ranking.cards.length - 1
    return (
      <button
        type="button"
        className="secondary"
        aria-label={intl.formatMessage(step < 0 ? ranking.up : ranking.down, { name: card.name })}
        aria-disabled={end ? true : undefined}
        onClick={event => {
          if (end) return
          pressed.current = event.currentTarget
          ranking.write(moved(ranking.order, card.origin, step, ranking.cards.map(other => other.origin)))
        }}
      >
        {step < 0 ? <ChevronUp/> : <ChevronDown/>}
      </button>
    )
  }
  // the grip is for a pointer only: the buttons are how a keyboard or a screen reader moves a card
  const drag = (card: Card, at: number, ranking: Ranking) =>
    reorder(onto => ranking.write(moved(ranking.order, card.origin, onto - at, ranking.cards.map(other => other.origin))))
  // Keep account forms mounted while searching. A filtered list has no drag indices.
  const group = (title: string, cards: Card[], className = '', ranking?: Ranking) => {
    const List = ranking ? 'ol' : 'ul'
    const brief = (card: Card) => ranking === merge && players.includes(card)
    const visible = (card: Card) => !term || (!brief(card) && matches(card))
    const rank = term ? undefined : ranking
    return (
      <div hidden={!!term && !cards.some(visible)}>
        <h3 className="part">{title}</h3>
        <List className={`cards ${className}${term ? ' results' : ''}`}>
          {cards.map((card, at) => (
            <SourceCard key={card.origin} card={card} filtered={!visible(card)} accounts={accounts}
              on={!card.asked || !disabled.has(card.origin)} shown={!card.drawn || !hidden.has(card.drawn)}
              place={rank ? at + 1 : undefined} grab={rank ? drag(card, at, rank) : undefined} brief={brief(card)}>
              {rank ? <>{move(card, -1, at, rank)}{move(card, 1, at, rank)}</> : undefined}
            </SourceCard>
          ))}
        </List>
      </div>
    )
  }

  // Turn all on stays mounted when nothing is off, so no line comes or goes under the pointer and focus stays put
  return (
    <div css={style} ref={section}>
      <div className="sources-head">
        {children}
        <div className="source-search">
          <Search size={16} aria-hidden="true"/>
          <input ref={search} type="search" placeholder={searchLabel} aria-label={searchLabel} autoComplete="off"
            value={query} onInput={event => setQuery(event.currentTarget.value)} onKeyDown={event => {
              if (event.key === 'Escape') setQuery('')
            }}/>
          {query && <button type="button" aria-label={intl.formatMessage({ id: 'Clear search', defaultMessage: 'Clear search' })}
            onClick={() => { setQuery(''); search.current?.focus() }}><X size={16} aria-hidden="true"/></button>}
        </div>
      </div>
      <div className="rows overview" hidden={!!term}>
        <CountryRow/>
        <div className="part-head">
          <span className="count">
            {off
              ? intl.formatMessage({ id: '{on, plural, one {{on} of {count} on} other {{on} of {count} on}}', defaultMessage: '{on, plural, one {{on} of {count} on} other {{on} of {count} on}}' }, { on: switched.length - off, count: switched.length })
              : intl.formatMessage({ id: '{count, plural, one {All {count} on} other {All {count} on}}', defaultMessage: '{count, plural, one {All {count} on} other {All {count} on}}' }, { count: switched.length })}
          </span>
          <button type="button" className="link-button" aria-disabled={off ? undefined : true} onClick={() => { if (off) turnSourcesOn(switched.map(card => card.origin)) }}>
            {intl.formatMessage({ id: 'Turn all on', defaultMessage: 'Turn all on' })}
          </button>
        </div>
      </div>
      {group(intl.formatMessage({ id: 'Play order', defaultMessage: 'Play order' }), ranked, 'play-order', play)}
      {group(intl.formatMessage({ id: 'Merge order', defaultMessage: 'Merge order' }), merged, 'merge-order', merge)}
      {group(intl.formatMessage({ id: 'Other sources', defaultMessage: 'Other sources' }), others)}
      {!!subtitleCards.length && group(intl.formatMessage({ id: 'Subtitles', defaultMessage: 'Subtitles' }), subtitleCards, 'subtitle-sources')}
      {!!term && ![...BUILT_IN, ...added, ...subtitleCards].some(matches) &&
        <p className="row empty" role="status">{intl.formatMessage({ id: 'No results found.', defaultMessage: 'No results found.' })}</p>}
    </div>
  )
}
