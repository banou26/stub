import type { SearchCardFragment } from '../generated/graphql'
import type { SearchFilters } from '../router/search/params'

import { fullscreenElement } from '@banou/ponyfill/fullscreen'
import { css } from '@emotion/react'
import { CalendarDays, ChevronRight, House, Library, ListVideo, Search, Settings, X } from 'lucide-react'
import { createPortal } from 'preact/compat'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useClient } from 'urql'
import { useLocation } from 'wouter'

import { SearchMediaPageDocument } from '../generated/graphql'
import { namesSameWork } from '../router/home/modal-media'
import { getRoutePath, Route } from '../router/path'
import { inReadingCategory, READING_CATEGORIES, readingCategory, searchInput, searchPath } from '../router/search/params'
import { SETTINGS_SECTIONS } from '../router/settings/sections'
import { listsBooks, offersCalendar } from '../site'
import { useCatalogueFilter } from '../utils/adult-titles'
import { preferredTitle } from '../utils/title-preference'
import { useTitlePreference } from '../utils/use-title-preference'

const style = css`
  width: min(54rem, 100% - 2.4rem);
  max-width: none;
  max-height: 80dvh;
  margin: min(13dvh, 10rem) auto auto;
  border: 1px solid var(--stub-edge, #444447);
  border-radius: 1.4rem;
  color: var(--stub-text, #efefef);
  background: var(--stub-surface, #1a1a1c);
  box-shadow: 0 2rem 6rem #0007;
  overflow: hidden;
  &::backdrop { background: #0009; }
  .field, li { display: flex; align-items: center; gap: 1.2rem; }
  .field { padding: 1rem 1.2rem 1rem 1.8rem; border-bottom: 1px solid var(--stub-line, #363639); }
  input, button { background: none; border: none; font: inherit; color: inherit; }
  input { flex: 1; min-width: 0; outline: none; font-size: 1.7rem; }
  input::placeholder { color: var(--stub-muted, #adadb1); }
  .field:focus-within { border-color: var(--stub-accent, #ff9554); }
  button { display: grid; place-items: center; width: 3.6rem; height: 3.6rem; border-radius: .6rem; cursor: pointer; }
  button:focus-visible { outline: 2px solid var(--stub-accent, #ff9554); }
  ul { max-height: min(48rem, 80dvh - 6rem); overflow-y: auto; overscroll-behavior: contain; padding: .7rem; }
  li { min-height: 4.4rem; padding: .7rem 1rem; border-radius: .8rem; font-size: 1.45rem; cursor: pointer; }
  svg { flex: none; color: var(--stub-muted, #b6b6bc); }
  li[aria-selected=true], button:hover { background: var(--stub-control, #303033); color: var(--stub-text, white); }
  li[aria-selected=true] svg { color: var(--stub-accent, #ffa268); }
  bdi { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { color: var(--stub-muted, #bdbdc2); }
  img { width: 3rem; height: 4.2rem; border-radius: .35rem; object-fit: cover; }
`

const slash = '/'
const editing = 'input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=reset]), textarea, select, [role="textbox"], [role="combobox"]'
const occupied = () => fullscreenElement(document)
  || document.querySelector('dialog[open], [role="dialog"], [role="menu"], [role="listbox"]')

const shortcut = (event: KeyboardEvent) => {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey) return false
  const key = event.key
  if (!key) return false
  if (!(key === slash && !event.ctrlKey && !event.metaKey)
    && !(key.toLowerCase() === 'k' && event.ctrlKey !== event.metaKey && !event.shiftKey)) return false
  return !occupied()
    && !event.composedPath().some(target => target instanceof HTMLElement &&
      (target.isContentEditable || target.matches(editing)))
}

type Choice = { label: string, href: string, icon: typeof Search, uri?: string, cover?: string, year?: number | null }

// Subscribe only while the dialog is open. Never keep the last query's suggestions under a new term.
const useMatches = (query: string, filters: SearchFilters) => {
  const client = useClient()
  const visible = useCatalogueFilter()
  const key = searchPath({ ...filters, query })
  const [result, setResult] = useState<{ key: string, nodes: SearchCardFragment[] }>()
  useEffect(() => {
    if (query.length < 2) return
    let current = true
    let subscription: { unsubscribe: () => void } | undefined
    const timer = setTimeout(() => {
      const input = searchInput({ ...filters, query })
      const reading = readingCategory(filters.category)
      subscription = client.subscription(SearchMediaPageDocument, { input, shortDescriptionInput: { count: 1 } }).subscribe(({ data }) => {
        if (!current) return
        const rows = data?.mediaPage?.nodes ?? []
        setResult({ key, nodes: reading ? rows.filter(row => inReadingCategory(reading, row)) : rows })
      })
    }, 350)
    return () => {
      current = false
      clearTimeout(timer)
      subscription?.unsubscribe()
    }
  }, [key, client])
  return result?.key === key && query.length >= 2 ? result.nodes.filter(visible).slice(0, 6) : []
}

const Palette = ({ filters, close, label }: { filters: SearchFilters, close: () => void, label: string }) => {
  const intl = useIntl()
  const [, navigate] = useLocation()
  const dialog = useRef<HTMLDialogElement>(null)
  const list = useId()
  const [term, setTerm] = useState('')
  const [picked, pick] = useState<Choice>()
  const query = term.trim()
  const preference = useTitlePreference()
  const pages: Choice[] = [
    { label: intl.formatMessage({ id: 'Home', defaultMessage: 'Home' }), href: '/', icon: House },
    ...(offersCalendar() ? [
      { label: intl.formatMessage({ id: 'My list', defaultMessage: 'My list' }), href: getRoutePath(Route.LIST), icon: ListVideo },
      { label: intl.formatMessage({ id: 'Calendar', defaultMessage: 'Calendar' }), href: getRoutePath(Route.CALENDAR), icon: CalendarDays },
    ] : []),
    { label: intl.formatMessage({ id: 'Continue watching', defaultMessage: 'Continue watching' }), href: getRoutePath(Route.CONTINUE), icon: ListVideo },
    ...(listsBooks() ? READING_CATEGORIES.map(section => ({ label: intl.formatMessage(section.label), href: section.path, icon: Library })) : []),
    { label: intl.formatMessage({ id: 'Settings', defaultMessage: 'Settings' }), href: getRoutePath(Route.SETTINGS), icon: Settings },
    ...SETTINGS_SECTIONS.map(section => ({ label: intl.formatMessage(section.title), href: '/settings#' + section.id, icon: Settings })),
    { label: intl.formatMessage({ id: 'Rewind', defaultMessage: 'Rewind' }), href: getRoutePath(Route.REWIND), icon: Library },
    { label: intl.formatMessage({ id: 'Privacy', defaultMessage: 'Privacy' }), href: getRoutePath(Route.PRIVACY), icon: Library },
    { label: intl.formatMessage({ id: 'Legal', defaultMessage: 'Legal' }), href: getRoutePath(Route.LEGAL), icon: Library },
  ]
  const fold = (value: string) => value.normalize('NFKC').toLocaleLowerCase(intl.locale)
  const needle = fold(query)
  const matches = pages.filter(page => fold(page.label).includes(needle))
  const exact = matches.find(page => fold(page.label) === needle)
  const media = useMatches(exact ? '' : query, filters)
  const choices = exact ? [exact, ...matches.filter(page => page !== exact)] : matches
  if (query) {
    const search = { label: intl.formatMessage({ id: 'Search', defaultMessage: 'Search' }) + ' · ' + query, href: searchPath({ ...filters, query }), icon: Search }
    if (exact) choices.push(search)
    else choices.unshift(search)
    for (const node of media) {
      const name = preferredTitle(node.titles, preference)?.title
      if (!name || !node.uri) continue
      choices.push({
        label: name, uri: node.uri, href: getRoutePath(Route.TITLE, { uri: node.uri, name: node.titles[0]?.title }), icon: Library,
        cover: node.covers[0]?.url ?? undefined, year: node.seasonYear,
      })
    }
  }
  const active = Math.max(0, choices.findIndex(item => item.href === picked?.href || namesSameWork(item.uri, picked?.uri)))
  const go = (url: string) => {
    close()
    navigate(url)
  }
  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    const dismiss = () => close()
    for (const event of ['popstate', 'pushState', 'hashchange']) addEventListener(event, dismiss)
    return () => {
      for (const event of ['popstate', 'pushState', 'hashchange']) removeEventListener(event, dismiss)
      node.close()
    }
  }, [])
  useLayoutEffect(() => {
    document.getElementById(list + active)?.scrollIntoView({ block: 'nearest' })
  }, [active, list, query])
  return (
    <dialog ref={dialog} css={style} aria-label={label} onCancel={close} onClick={e => { if (e.target === e.currentTarget) close() }}
      onKeyDown={e => {
        if (e.isComposing || e.keyCode === 229) return
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          close()
        }
      }}>
      <div className="field">
        <Search aria-hidden="true" size={21}/>
        <input role="combobox" aria-expanded="true" aria-label={label} placeholder={label} aria-controls={list}
          aria-autocomplete="list" aria-activedescendant={list + active} autocomplete="off" value={term} dir="auto"
          onInput={e => { setTerm(e.currentTarget.value); pick(undefined) }}
          onKeyDown={e => {
            if (e.isComposing || e.keyCode === 229 || e.altKey || e.ctrlKey || e.metaKey) return
            if (e.key === 'Enter') {
              e.preventDefault()
              go(choices[active]!.href)
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const next = (active + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length
              pick(choices[next])
            }
          }}/>
        <button type="button" onClick={close} aria-label={intl.formatMessage({ id: 'Close', defaultMessage: 'Close' })}><X size={19}/></button>
      </div>
      <ul id={list} role="listbox" aria-label={label}>
        {choices.map(({ href, label, icon: Icon, cover, year }, index) => (
          <li key={href} role="option" id={list + index} aria-selected={active === index}
            onMouseMove={() => { if (index !== active) pick(choices[index]) }} onClick={() => go(href)}>
            {cover ? <img referrerPolicy="no-referrer" src={cover} alt=""/> : <Icon size={18} aria-hidden="true"/>}
            <bdi>{label}</bdi>
            {year && <small>{year}</small>}
            {active === index && <ChevronRight size={17} aria-hidden="true"/>}
          </li>
        ))}
      </ul>
    </dialog>
  )
}

export const QuickJump = ({ filters }: { filters: SearchFilters }) => {
  const intl = useIntl()
  const [open, show] = useState(false)
  const label = intl.formatMessage({ id: 'Search or jump to…', defaultMessage: 'Search or jump to…' })
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (!shortcut(event)) return
      event.preventDefault()
      show(true)
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [])
  return (
    <>
      <button type="button" className="jump-key" aria-label={label} title={label} aria-haspopup="dialog"
        aria-keyshortcuts="Control+k Meta+k /" onClick={() => { if (!occupied()) show(true) }}><kbd aria-hidden="true">{slash}</kbd></button>
      {open && createPortal(<Palette filters={filters} label={label} close={() => show(false)}/>, document.body)}
    </>
  )
}
