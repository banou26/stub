/** @jsxImportSource preact */
import { render } from 'preact'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'

import { STUB_UI_PROTOCOL, type UiCard, type UiHost, type UiPart, type UiResult, type UiScreen, type UiSurface } from '../../src/plugin-sdk'
import styles from './paper.css?inline'

type Page = Extract<UiResult, { tag: 'results' | 'title' }>
type Format = UiCard['format']
type Catalogue = Exclude<UiScreen, { kind: 'title' }>
type ReturnPoint = { screen: Catalogue, top: number, focus?: string, filter?: Format }
type Bookmarks = { last?: ReturnPoint }
type PageProps = {
  viewport: Window
  host: UiHost, screen: UiScreen, top: number, saved: Bookmarks, nextId: () => string
}

const names = { series: 'Series', book: 'Book', film: 'Film' }
const formats = { series: 'Series', film: 'Films', book: 'Books' }
const meta = (card: UiCard) => [names[card.format], card.year].filter(Boolean).join(' · ')
const action = (part: UiPart) => part.kind === 'chapter' ? 'Read' : 'Play'
const number = (part: UiPart) => part.season == null ? String(part.number) : `S${part.season} E${part.number}`

function Cover({ card, eager = false }: { card: UiCard, eager?: boolean }) {
  const [failed, setFailed] = useState(false)
  return <span class="cover" aria-hidden="true">
    {card.art && !failed
      ? <img alt="" src={card.art} loading={eager ? 'eager' : 'lazy'} onError={() => setFailed(true)} referrerPolicy="no-referrer" />
      : <span>{Array.from(card.title)[0]}</span>}
  </span>
}

function CatalogueView({ cards, screen, visit }: { cards: UiCard[], screen: Catalogue, visit: (card: UiCard, index: number) => void }) {
  const [feature, ...others] = cards
  const hero = screen.kind === 'home' && feature
  const list = hero ? others : cards
  return <>
    {hero && <button class="feature" data-slot="0" onClick={() => visit(hero, 0)}>
      <Cover card={hero} eager />
      <span class="lead">
        <span class="meta">{meta(hero)}</span>
        <span class="headline" dir="auto">{hero.title}</span>
        <span class="view">View title <span aria-hidden="true">→</span></span>
      </span>
    </button>}
    {screen.kind === 'search' && <h1>Results for <bdi>{screen.text}</bdi></h1>}
    {!!list.length && <>
      {hero && <h1>Explore</h1>}
      <div class="shelf">
        {list.map((card, i) => {
          const slot = i + (hero ? 1 : 0)
          return <button key={card.ref} data-slot={slot} onClick={() => visit(card, slot)}>
            <Cover card={card} />
            <bdi>{card.title}</bdi>
            <small>{meta(card)}</small>
          </button>
        })}
      </div>
    </>}
    {!cards.length && <p role="status">No titles found.</p>}
  </>
}

function TitleView({ page, parts, open }: {
  page: Extract<Page, { tag: 'title' }>, parts: UiPart[], open: (ref: string) => void
}) {
  const { card, synopsis } = page
  const first = parts[0]
  const chapters = card.format === 'book'
  return <>
    <section class="detail">
      <Cover card={card} eager />
      <div>
        <h1 class="headline" dir="auto">{card.title}</h1>
        <div class="meta">{meta(card)}</div>
        {synopsis && <p dir="auto">{synopsis}</p>}
        <div class="actions">
          {first && <button class="primary" onClick={() => open(first.ref)}>
            {card.format === 'film' ? 'Play film' : `${action(first)} ${first.kind} ${number(first)}`}
          </button>}
          <button class={first ? 'link' : 'primary'} onClick={() => open(card.ref)}>Open in Stub</button>
        </div>
      </div>
    </section>
    {first && !(card.format === 'film' && parts.length === 1) && <>
      <h2>{chapters ? 'Chapters' : 'Episodes'}</h2>
      {parts.map((part, i) => <button key={part.ref} class="part" data-slot={i} onClick={() => open(part.ref)}>
        <span class="num">{number(part).padStart(2, '0')}</span>
        <bdi>{part.title || `${chapters ? 'Chapter' : 'Episode'} ${part.number}`}</bdi>
        <small>{action(part)} <span aria-hidden="true">›</span></small>
      </button>)}
    </>}
  </>
}

function View({ host, screen, top, saved, nextId, viewport }: PageProps) {
  const { document, innerHeight } = viewport
  const { last } = saved
  const returning = last?.screen.kind === screen.kind && (screen.kind !== 'search' || (last.screen.kind === 'search' && last.screen.text === screen.text))
  const [filter, setFilter] = useState<Format | undefined>(returning ? last.filter : undefined)
  const [search, setSearch] = useState(screen.kind === 'search')
  const [pages, setPages] = useState<Page[]>([])
  const [pending, setPending] = useState(true)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const content = useRef<HTMLElement>(null)
  const request = useRef<string | undefined>(undefined)
  const firstDisplay = useRef(true)
  const restoring = useRef(true)
  const added = useRef<number | undefined>(undefined)
  const retryCursor = useRef<string | undefined>(undefined)
  const first = pages[0]
  const next = pages.at(-1)?.next
  const cards = pages.flatMap(page => page.tag === 'results' ? page.cards : [])
  const parts = pages.flatMap(page => page.tag === 'title' ? page.parts : [])
  const choices = (Object.keys(formats) as Format[]).filter(key => cards.some(card => card.format === key))
  const active = filter && choices.includes(filter) ? filter : undefined

  async function load(cursor?: string) {
    if (request.current) return
    const id = nextId()
    request.current = id
    retryCursor.current = cursor
    setFailed(false)
    setPending(true)
    try {
      let answer: Page | undefined
      await host.browse({ id, screen, cursor }, async page => {
        if ((page.tag === 'title' || page.tag === 'results') && page.settled) answer = page
      })
      if (request.current !== id) return
      if (!answer) setFailed(true)
      else {
        retryCursor.current = undefined
        setPages(cursor ? [...pages, answer] : [answer])
      }
    } catch {
      if (request.current === id) setFailed(true)
    } finally {
      if (request.current === id) {
        request.current = undefined
        setPending(false)
      }
    }
  }

  useLayoutEffect(() => {
    void load()
    const keys = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return
      if (event.key === '/' && event.target !== input.current) {
        event.preventDefault()
        setSearch(true)
        input.current?.focus()
      } else if (event.key === 'Escape' && input.current) {
        event.preventDefault()
        setSearch(false)
        toggle.current?.focus()
      }
    }
    viewport.addEventListener('keydown', keys)
    return () => {
      viewport.removeEventListener('keydown', keys)
      const id = request.current
      request.current = undefined
      if (id) void host.cancel(id).catch(() => {})
    }
  }, [])

  useLayoutEffect(() => {
    if (search && !firstDisplay.current) input.current?.focus({ preventScroll: true })
    firstDisplay.current = false
  }, [search])

  // Reissue public reads when returning to a scrolled screen. A new connection has new references.
  useLayoutEffect(() => {
    if (pending || failed || !first) return
    if (!restoring.current) {
      if (added.current !== undefined) {
        const buttons = content.current?.querySelectorAll<HTMLButtonElement>('[data-slot]')
        const target = buttons?.[added.current] ?? content.current?.querySelector<HTMLButtonElement>('.more')
        if (document.hasFocus()) target?.focus()
        added.current = undefined
      }
      return
    }
    const offset = top || (returning ? last.top : 0)
    const focus = returning ? last.focus : undefined
    const target = focus && content.current?.querySelector<HTMLButtonElement>(`[data-slot="${focus}"]`)
    if (next && pages.length < 8 && ((focus && !target) || (offset > 0 && document.documentElement.scrollHeight < offset + innerHeight))) {
      void load(next)
      return
    }
    restoring.current = false
    if (document.hasFocus()) (target || content.current)?.focus({ preventScroll: true })
    viewport.scrollTo(0, offset)
  }, [pages, pending])

  async function go(to: UiScreen, focus?: string) {
    if (busy) return
    setBusy(true)
    const y = Math.max(0, viewport.scrollY)
    if (screen.kind !== 'title' && to.kind === 'title') saved.last = { screen, filter: active, focus, top: y }
    if (to.kind === 'search' && screen.kind !== 'title') saved.last = undefined
    if (!await host.navigate(to, y).catch(() => false)) setFailed(true)
    setBusy(false)
  }

  function find() {
    const text = input.current?.value.trim()
    if (text) void go({ kind: 'search', text })
  }

  async function open(ref: string) {
    if (busy) return
    setBusy(true)
    const result = await host.requestOpen(ref, Math.max(0, viewport.scrollY)).catch(() => 'stale')
    if (result === 'stale') setFailed(true)
    setBusy(false)
  }

  return <>
    <header>
      <button class="brand" onClick={() => { saved.last = undefined; void go({ kind: 'home' }) }}>Paper</button>
      {choices.length > 1 && choices.map(key => <button key={key} aria-pressed={key === active}
        onClick={() => setFilter(key === active ? undefined : key)}>{formats[key]}</button>)}
      <button ref={toggle} class="find" aria-label={search ? 'Close search' : 'Search'} aria-expanded={search} onClick={() => setSearch(!search)}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" /></svg>
      </button>
    </header>
    {search && <div role="search">
      <input ref={input} type="search" dir="auto" maxLength={128} aria-label="Search titles" placeholder="Search titles"
        defaultValue={screen.kind === 'search' ? screen.text : ''}
        onKeyDown={event => { if (event.key === 'Enter' && !event.isComposing) find() }} />
      <button class="primary" onClick={find}>Search</button>
    </div>}
    {screen.kind === 'title' && <button class="back link" onClick={() => go(last?.screen ?? { kind: 'home' })}>← Back to catalogue</button>}
    <main ref={content} tabIndex={-1} aria-busy={busy || pending}>
      {first?.tag === 'results' && screen.kind !== 'title' &&
        <CatalogueView screen={screen} cards={active ? cards.filter(card => card.format === active) : cards}
          visit={(card, slot) => go({ kind: 'title', ref: card.ref }, String(slot))} />}
      {first?.tag === 'title' && <TitleView page={first} parts={parts} open={open} />}
      {pending ? <div role="status">Loading…</div>
        : failed ? <div role="alert">Unavailable. <button class="link" onClick={() => load(retryCursor.current)}>Try again</button></div>
        : next && <button class="more link" onClick={() => {
          added.current = content.current?.querySelectorAll('[data-slot]').length
          void load(next)
        }}>Show more</button>}
    </main>
  </>
}

/** Mount Paper for one host connection. Reads begin on display, and dispose revokes pending work. */
export function start(host: UiHost | Promise<UiHost>, root: HTMLElement = document.body) {
  const doc = root.ownerDocument
  const shell = doc.createElement('div')
  shell.className = 'paper'
  shell.lang = 'en'
  const style = doc.createElement('style')
  style.textContent = styles
  doc.head.append(style)
  root.append(shell)
  const saved: Bookmarks = {}
  let page = 0
  let id = 0
  let disposed = false
  const surface: UiSurface = {
    describe: async () => ({ protocol: STUB_UI_PROTOCOL, screens: ['home', 'search', 'title'] }),
    display: async (screen, top) => {
      const client = await host
      if (disposed) return
      render(<View viewport={doc.defaultView!} key={++page} host={client} screen={screen} top={top} saved={saved} nextId={() => String(++id)} />, shell)
    },
  }
  return {
    surface,
    dispose() {
      disposed = true
      render(null, shell)
      shell.remove()
      style.remove()
    },
  }
}
