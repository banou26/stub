import type { WidgetHost } from '@banou/social'
import type { AnimePick } from './data'
import type { Message } from './messages'

import { css } from '@emotion/react'
import { ChevronDown, ChevronRight, ChevronUp, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'

import { useSubscription } from 'urql'
import { SearchMediaPageDocument, MediaCategory, type SearchCardFragment } from '../generated/graphql'
import { useDetails, type Card } from './catalogue'
import { dataOf, isPick } from './data'
import { useFit } from './fit'
import { added, focusAfterRemove, moved, offerOf, removed } from './list'
import { MESSAGES } from './messages'
import { Art } from './shelf'
import { buttonStyle, FULL_HEIGHT } from './ui'
import { isRightToLeft, LANGUAGE, t } from './words'

/** How long the search waits after the last key, and how many characters it needs, before it asks Stub. */
export const SEARCH_DELAY_MS = 350
export const SEARCH_MIN_LENGTH = 2

const FORMATS: Readonly<Record<string, Message>> = {
  TV: MESSAGES.TV, TV_SHORT: MESSAGES.TV_SHORT, MOVIE: MESSAGES.MOVIE, SPECIAL: MESSAGES.SPECIAL, OVA: MESSAGES.OVA, ONA: MESSAGES.ONA, MUSIC: MESSAGES.MUSIC,
}

// a found work's year and format, isolated right to left as stub's own facts are (src/i18n, `joinFacts`)
const factsOf = ({ seasonYear, type: format }: Card) => {
  const facts = [seasonYear ? String(seasonYear) : '', format && FORMATS[format] ? t(FORMATS[format]) : ''].filter(Boolean)
  return (isRightToLeft(LANGUAGE) ? facts.map(fact => `\u2068${fact}\u2069`) : facts).join(' · ')
}

const pickerStyle = css`
  container: picker / inline-size;
  block-size: ${FULL_HEIGHT};
  padding: 10px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto;
  gap: 10px;
  h2 { margin: 0; font-size: 0.875rem; font-weight: 650; display: flex; align-items: baseline; gap: 8px; }
  .count { color: var(--muted); font-weight: 600; font-variant-numeric: tabular-nums; }
  input {
    flex: 1 1 auto;
    min-block-size: 44px;
    min-inline-size: 0;
    border-radius: 8px;
    border: 1px solid var(--control);
    background: var(--bg);
    padding-block: 0;
    padding-inline: 10px;
  }
  input::placeholder { color: var(--muted); opacity: 1; }
  input::-webkit-search-cancel-button { display: none; }
  .body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; min-block-size: 0; }
  @container picker (min-width: 560px) { .body { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
  section { display: grid; grid-template-rows: auto minmax(0, 1fr); gap: 8px; min-block-size: 0; }
  .mine { grid-template-rows: minmax(0, 1fr); }
  .scroll { overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; min-block-size: 0; }
  ol, ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
  .row {
    display: grid;
    grid-template-columns: 1.25rem 40px minmax(0, 1fr) auto;
    grid-template-areas: 'num art text acts';
    align-items: center;
    gap: 4px 8px;
    padding: 4px;
    border-radius: 6px;
  }
  .found button.row {
    grid-template-columns: 40px minmax(0, 1fr) auto;
    grid-template-areas: 'art text acts';
    text-align: start;
    inline-size: 100%;
    background: transparent;
    border: 1px solid var(--control);
    cursor: pointer;
  }
  .found button.row[aria-disabled='true'] { cursor: default; border-color: var(--line); }
  .found button.row:dir(rtl) svg { transform: scaleX(-1); }
  .num { grid-area: num; color: var(--muted); font-variant-numeric: tabular-nums; text-align: end; }
  .row > span[data-art] { grid-area: art; }
  .text { grid-area: text; display: grid; gap: 2px; min-inline-size: 0; }
  .title { font-weight: 600; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
  .facts, .line { color: var(--muted); margin: 0; }
  .line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .acts { grid-area: acts; display: flex; gap: 2px; }
  .acts button { padding-inline: 0; }
  .found .acts button { padding-inline: 12px; }
  .found .row svg { inline-size: 18px; block-size: 18px; }
  .field { display: flex; gap: 6px; }
  .details { display: grid; gap: 10px; min-inline-size: 0; overflow-wrap: anywhere; }
  .details [data-art] { inline-size: min(104px, 45%); }
  .details .acts { grid-area: auto; flex-wrap: wrap; gap: 8px; }
  .details p { margin: 0; }
  .foot { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .foot .end { margin-inline-start: auto; }
  @container picker (max-width: 559px) {
    .body { grid-template-rows: auto minmax(0, 1fr); }
    .find { display: contents; }
    .find .field { order: -1; }
    .body[data-searching] .mine, .body:not([data-searching]) .found { display: none; }
    .mine .row { grid-template-columns: 1.25rem 40px minmax(0, 1fr); grid-template-areas: 'num art text' 'num art acts'; }
  }
`

type Hit = SearchCardFragment & { uri: AnimePick }
type Actions = { picks: readonly AnimePick[], add: (uri: AnimePick) => void }

const Selection = ({ card, picks, add, cancel }: Actions & { card: Hit, cancel: () => void }) => {
  const answer = useDetails(card.uri)
  const media = answer ?? card
  // The first detail result can still be the search card. Wait for Stub's sources
  // to settle, then save the URI of the confirmed detail, exactly as returned.
  const waiting = answer === undefined || answer?.settled === false
  const uri = media.uri
  const name = media.titles[0]?.title ?? card.titles[0]?.title ?? uri
  const offer = isPick(uri) ? offerOf(picks, uri) : 'full'
  const button = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => { button.current?.focus() }, [])
  return (
    <div className="details" data-details={uri} onKeyDown={event => { if (event.key === 'Escape') cancel() }}>
      <Art media={media}/>
      <strong dir="auto">{name}</strong>
      <p className="facts">{factsOf(media)}</p>
      <p dir="auto">{card.shortDescriptions[0]?.shortDescription}</p>
      <div className="acts">
        <button ref={button} type="button" css={buttonStyle} className="primary" data-add
          aria-label={!waiting && offer === 'add' ? t(MESSAGES.addName, { name }) : undefined}
          aria-disabled={waiting || offer !== 'add'}
          onClick={() => { if (!waiting && offer === 'add' && isPick(uri)) { add(uri); cancel() } }}>
          {t(waiting ? MESSAGES.loading : offer === 'added' ? MESSAGES.added : offer === 'full' ? MESSAGES.full : MESSAGES.add)}
        </button>
        <button type="button" css={buttonStyle} onClick={cancel}>{t(MESSAGES.cancel)}</button>
      </div>
    </div>
  )
}

// Keyed by the debounced term so a previous search can never supply the next one's cards.
const Results = ({ term, picks, add, retry }: Actions & { term: string, retry: () => void }) => {
  const [{ data, error }] = useSubscription({
    query: SearchMediaPageDocument,
    variables: { input: { search: term, categories: [MediaCategory.Anime] }, shortDescriptionInput: { count: 1 } },
  })
  const [selected, select] = useState<Hit>()
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const back = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    if (!selected && back.current) buttons.current.get(back.current)?.focus()
  }, [selected])
  if (selected) return <Selection key={selected.uri} card={selected} picks={picks} add={add} cancel={() => select(undefined)}/>
  const items = data?.mediaPage.nodes.filter((card): card is Hit => isPick(card.uri)) ?? []
  if (!items.length && error) return (
    <p className="line">{t(MESSAGES.searchFailed)}<button type="button" css={buttonStyle} data-retry onClick={retry}>{t(MESSAGES.retry)}</button></p>
  )
  if (!items.length) return <p className="line">{data?.mediaPage.settled ? t(MESSAGES.nothing, { term }) : t(MESSAGES.searching)}</p>
  return (
    <ul>
      {items.map(card => {
        const { uri } = card
        const name = card.titles[0]?.title ?? uri
        const offer = offerOf(picks, uri)
        return (
          <li key={uri} data-found={uri}>
            <button ref={el => { if (el) buttons.current.set(uri, el); else buttons.current.delete(uri) }} type="button"
              className="row" data-offer={offer} aria-disabled={offer !== 'add'} aria-label={offer === 'add' ? name : undefined}
              onClick={() => { if (offer === 'add') { back.current = uri; select(card) } }}>
              <Art media={card}/>
              <span className="text">
                <span className="title" dir="auto">{name}</span>
                <span className="facts">{factsOf(card)}</span>
              </span>
              <span className="acts">{offer === 'add' ? <ChevronRight/> : t(offer === 'added' ? MESSAGES.added : MESSAGES.full)}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

const SavedRow = ({ uri, index, count, move, remove }: {
  uri: AnimePick, index: number, count: number, move: (by: -1 | 1) => void, remove: () => void,
}) => {
  const media = useDetails(uri)
  const name = media?.titles[0]?.title ?? uri
  return (
    <li className="row" data-row={uri}>
      <span className="num">{index + 1}</span>
      <Art media={media ?? undefined}/>
      <span className="text"><span className="title" dir="auto">{name}</span></span>
      <span className="acts">
        <button type="button" css={buttonStyle} data-up aria-label={t(MESSAGES.up, { name })} aria-disabled={index === 0}
          onClick={() => { if (index > 0) move(-1) }}><ChevronUp/></button>
        <button type="button" css={buttonStyle} data-down aria-label={t(MESSAGES.down, { name })} aria-disabled={index === count - 1}
          onClick={() => { if (index < count - 1) move(1) }}><ChevronDown/></button>
        <button type="button" css={buttonStyle} data-remove aria-label={t(MESSAGES.remove, { name })} onClick={remove}><X/></button>
      </span>
    </li>
  )
}

type Status = 'idle' | 'saving' | 'saved' | 'failed'

const STATUS: Record<Status, Message | null> = { idle: null, saving: MESSAGES.saving, saved: MESSAGES.saved, failed: MESSAGES.notSaved }

/**
 * The holder's picker, inside the widget's frame at its whole height: find an anime by name, add it, move it, remove
 * it. Each change is a press, the only thing Social takes a save from, so each saves at once and no draft can be lost;
 * Done closes once the last save holds, trying it again first when it did not. An emptied list saves no data.
 */
export const Picker = ({ host, saved, onClose }: { host: Pick<WidgetHost, 'resize' | 'save'>, saved: readonly AnimePick[], onClose: () => void }) => {
  const [picks, setPicks] = useState(saved)
  // the picks as of the last change, for a press handled before the change is drawn
  const latest = useRef(picks)
  const [query, setQuery] = useState('')
  const [term, setTerm] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<Status>('idle')
  const lastSave = useRef(Promise.resolve(true))
  const [focus, setFocus] = useState<{ id: AnimePick, what: 'up' | 'down' | 'remove' } | { index: number } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const finish = useRef<HTMLButtonElement>(null)
  useFit(host, root)

  useEffect(() => { field.current?.focus() }, [])

  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [query])

  // a moved pick keeps the focus on the button that moved it; a removed one hands it to the next Remove, else the
  // one before, else the search field
  useLayoutEffect(() => {
    if (!focus || !root.current) return
    const target = 'index' in focus
      ? root.current.querySelectorAll<HTMLElement>('[data-remove]')[focus.index] ?? field.current
      : root.current.querySelector<HTMLElement>(`[data-row="${CSS.escape(focus.id)}"] [data-${focus.what}]`)
    target?.focus()
    setFocus(null)
  }, [focus])

  const save = (next: readonly AnimePick[]) => {
    setStatus('saving')
    const pending = host.save(dataOf(next)).catch(() => false).then((ok) => {
      if (pending === lastSave.current) setStatus(ok ? 'saved' : 'failed')
      return ok
    })
    lastSave.current = pending
    return pending
  }
  const change = (next: readonly AnimePick[]) => {
    if (next === latest.current) return
    latest.current = next
    setPicks(next)
    void save(next)
  }
  const done = async () => {
    // A new edit while Done waits supersedes this press, even if its retry succeeds.
    const pending = lastSave.current
    const ok = await pending
    if (pending !== lastSave.current) return
    if (!ok) {
      const retry = save(latest.current)
      if (!await retry || retry !== lastSave.current) return
    }
    onClose()
  }

  return (
    <div ref={root} css={pickerStyle} data-state="picking">
      <h2>{t(MESSAGES.yourPicks)}<span className="count">{picks.length}</span></h2>
      <div className="body" data-searching={query.trim() !== '' || undefined}>
        <section className="mine" aria-label={t(MESSAGES.yourPicks)}>
          <div className="scroll">
            {picks.length === 0
              ? <p className="line">{t(MESSAGES.none)}</p>
              : (
                  <ol>
                    {picks.map((uri, index) => (
                      <SavedRow key={uri} uri={uri} index={index} count={picks.length}
                        move={by => { change(moved(latest.current, index, by)); setFocus({ id: uri, what: by < 0 ? 'up' : 'down' }) }}
                        remove={() => { change(removed(latest.current, index)); setFocus({ index: focusAfterRemove(index, latest.current.length) }) }}/>
                    ))}
                  </ol>
                )}
          </div>
        </section>
        <section className="find">
          <div className="field">
            <input ref={field} type="search" dir="auto" aria-label={t(MESSAGES.search)} placeholder={t(MESSAGES.searchAnime)} value={query}
              onInput={event => setQuery(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === 'Escape' && query !== '') { event.preventDefault(); setQuery('') } }}/>
            {query !== '' && (
              <button type="button" css={buttonStyle} data-clear aria-label={t(MESSAGES.clearSearch)} onClick={() => { setQuery(''); field.current?.focus() }}><X/></button>
            )}
          </div>
          <div className="scroll found" aria-live="polite">
            {term === query.trim() && Array.from(term).length >= SEARCH_MIN_LENGTH && (
              <Results key={JSON.stringify([term, attempt])} term={term} picks={picks}
                add={uri => change(added(latest.current, uri))}
                retry={() => { field.current?.focus(); setAttempt(n => n + 1) }}/>
            )}
          </div>
        </section>
      </div>
      <div className="foot">
        <span role="status" data-status={status}>{STATUS[status] && t(STATUS[status])}</span>
        {status === 'failed' && <button type="button" css={buttonStyle} data-again
          onClick={() => { finish.current?.focus(); void save(latest.current) }}>{t(MESSAGES.tryAgain)}</button>}
        <button ref={finish} type="button" css={buttonStyle} className="primary end" data-done onClick={() => void done()}>{t(MESSAGES.done)}</button>
      </div>
    </div>
  )
}
