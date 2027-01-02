import type { ComponentChild, ComponentChildren } from 'preact'

import { css } from '@emotion/react'
import { autoUpdate, flip, offset, safePolygon, shift, useClick, useDismiss, useFloating, useFocus, useHover, useInteractions } from '@floating-ui/react'
import { Check, ChevronsLeftRight, ChevronsRightLeft, LoaderCircle, Minus, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useIntl, type IntlShape } from 'react-intl'

import type { Said } from '../i18n/said'
import type { WindowSignIn } from '../sources/login-window'
import type { CompactPrefs } from '../tracking/compact-prefs'
import type { Activity, CompactAnswer, CompactTracking, Fields, Row, Settled, Target, TrackerOutcome } from '../tracking/compact'
import type { Book, Count, Terms } from '../tracking/terms'
import type { Watched } from '../tracking/watched'

import { NAME_LIST, wordsOf } from '../i18n'
import { forPage } from '../i18n/said'
import {
  LIST_STATUSES, activityOf, canRemove, countDiffers, createSaveQueue, holds, patchFor, pickerScale, rowOf, rowOfEntry, shownOf, singleToggle, stepsProgress, syncPatches, targetOf, unsettled, whyNot, writable,
} from '../tracking/compact'
import { supportsEntryDetails } from '../tracking/entry-details'
import { automaticCompletion } from '../utils/automatic-completion'
import { isScored, nativeScore } from '../tracking/score-scale'
import { changeOf, countingOf } from '../tracking/terms'
import { WATCHED_AT, startedPatches, watchedPatches } from '../tracking/watched'
import OriginIcon from './origin-icon'
import SaveProblems from './save-problems'
import ScorePicker from './score-picker'

/**
 * Call a tracker's sign-in action directly in the click so a window can open.
 * A key without an action holds the button's place while the account loads.
 */
export type SignIns = Record<string, (() => Promise<WindowSignIn>) | undefined>

const SIGN_IN_NOTES: Partial<Record<WindowSignIn, (name: string) => Said>> = {
  blocked: () => forPage.formatMessage({ id: 'The browser blocked the sign-in window: allow pop-ups, then press Log in again.', defaultMessage: 'The browser blocked the sign-in window: allow pop-ups, then press Log in again.' }),
  unsupported: name => forPage.formatMessage({ id: 'Sign in to {name} in this browser, then press Log in again.', defaultMessage: 'Sign in to {name} in this browser, then press Log in again.' }, { name }),
}

const statusLabel = (intl: IntlShape, terms: Terms, status: string) => {
  const label = terms.statuses[status]
  return label ? intl.formatMessage(label) : status
}

/**
 * The narrowest window a book's card keeps to one line at, its two counts named, in every language: Dutch's, the longest,
 * measured 669 px wide in Montserrat on 2026-12-07, beside the 16 px it keeps from the window's edges.
 */
const BOOK_CARD_ONE_LINE = 690

const style = css`
  margin-top: 2rem;
  display: flex;
  flex-direction: column;
  gap: 0.8rem;
  font-size: 1.4rem;

  .row { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 1rem 1.2rem; }
  .group { display: flex; flex-wrap: wrap; align-items: center; gap: 1rem 1.2rem; }
  .platforms {
    justify-content: flex-end;
    > .sync-all { order: -1; }
  }
  /* a line of its own where the trackers may not fit beside the controls once they answer, the chips
     below 768 px and the tiles on a phone, so it is there before they are */
  @media (max-width: 768px) {
    .row, .platforms { justify-content: flex-start; }
    .platforms > .sync-all { order: 1; }
    .platforms.expanded { flex-basis: 100%; }
  }
  @media (max-width: 480px) {
    .platforms { flex-basis: 100%; }
  }

  /* Above 768 px the two groups can share a line. Reserve the widths of Log in and
     the chapter field in Montserrat (55.23 and 164.23 px) so loading the font does
     not push the controls onto a new line. Longer translations can still grow. */
  @media (min-width: 769px) {
    .platforms.expanded .login-button, .platforms.expanded .room > .words { min-width: 5.6rem; }
    .platforms.expanded + .edit .progress-field { min-width: 16.5rem; }
  }

  button, select, .progress-field, .chip, .room > .words {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    height: 3.4rem;
    padding: 0 1rem;
    border-radius: 0.6rem;
    border: 0.1rem solid var(--stub-line, rgba(255, 255, 255, 0.18));
    background: var(--stub-control, rgba(255, 255, 255, 0.05));
    color: var(--stub-text, #fff);
    font: inherit;
    font-size: 1.4rem;
  }
  button { cursor: pointer; }
  button:disabled, select:disabled { opacity: 0.5; cursor: default; }
  .star .value { font-weight: 600; }
  select option { background: var(--stub-surface, #17171a); }
  /* the width "Plan to watch" gave it, so offering Remove from list never widens it and wraps the row; the longest
     status fits in it in DejaVu Sans only with this inset (Russian's Просмотрено, 2026-10-31) */
  select { width: 14rem; padding: 0 0.6rem; }

  button.watched svg { opacity: 0.35; }
  button.watched.on { border-color: rgba(74, 222, 128, 0.5); background: rgba(74, 222, 128, 0.12); color: var(--stub-ok, #4ade80); }
  button.watched.on svg { opacity: 1; }

  .progress-field {
    .word[data-reserve]::before { content: attr(data-reserve); visibility: hidden; }
    input {
      width: 4.4ch;
      padding: 0;
      border: none;
      border-bottom: 0.1rem solid var(--stub-edge, rgba(255, 255, 255, 0.3));
      background: none;
      color: var(--stub-text, #fff);
      font: inherit;
      text-align: center;
      -moz-appearance: textfield;
      &::-webkit-inner-spin-button { display: none; }
    }
    .of { color: var(--stub-muted, rgba(255, 255, 255, 0.6)); }
    .more {
      justify-content: center;
      width: 2.6rem;
      height: 2.6rem;
      padding: 0;
      border-radius: 50%;
      border-color: var(--stub-edge, rgba(255, 255, 255, 0.25));
    }
  }
  .differs { width: 0.7rem; height: 0.7rem; border-radius: 50%; background: #fb923c; }

  .expand {
    padding: 0 0.6rem;
    > svg { opacity: 0.6; }
  }
  /* two tiles high, as tall as the controls beside them */
  .tiles { display: grid; grid-template-rows: repeat(2, 1.4rem); grid-auto-flow: column; grid-auto-columns: 1.4rem; gap: 0.2rem 0.4rem; }
  .tile {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    .logo { width: 1.4rem; height: 1.4rem; border-radius: 0.3rem; font-size: 0.9rem; }
    &.loading .logo, &.cannot .logo { opacity: 0.35; }
    &.off .logo, &.login .logo { opacity: 0.45; }
    .mark {
      position: absolute;
      inset-inline-end: -0.25rem;
      bottom: -0.2rem;
      display: flex;
      width: 0.7rem;
      height: 0.7rem;
      border-radius: 50%;
      box-shadow: 0 0 0 0.1rem #17171a;
      color: #fff;
    }
    &.on .mark { background: #4ade80; }
    &.off .mark { box-sizing: border-box; border: 0.15rem solid rgba(255, 255, 255, 0.55); background: #17171a; }
    &.login .mark { background: rgba(255, 255, 255, 0.6); }
    &.error .mark { background: #f87171; }
    &.paused .mark { background: #fb923c; }
    &.cannot .mark { display: none; }
    &.loading .mark, &.busy .mark { inset-inline-end: -0.4rem; bottom: -0.35rem; width: auto; height: auto; background: #17171a; }
  }

  .logo {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 2.2rem;
    height: 2.2rem;
    border-radius: 0.5rem;
    background: var(--stub-hover, rgba(255, 255, 255, 0.08));
    font-size: 1.2rem;
    font-weight: 700;
    overflow: hidden;
    img { width: 100%; height: 100%; object-fit: contain; }
  }

  .chip {
    position: relative;
    padding: 0 0.6rem;
    border-color: var(--stub-line, rgba(255, 255, 255, 0.12));
    background: none;
    &:focus-within { outline: 0.2rem solid var(--stub-text, #fff); outline-offset: 0.1rem; }
    > .logo-button { height: auto; padding: 0; border: none; background: none; }
    /* the check takes the chip's free area, the gap and the padding beside it included */
    > label { display: flex; align-items: center; align-self: stretch; margin: 0 -0.6rem; padding: 0 0.6rem; cursor: pointer; }
    .slot { display: flex; align-items: center; justify-content: center; width: 1.6rem; height: 1.6rem; }
    .check { width: 1.6rem; height: 1.6rem; border-radius: 50%; background: #4ade80; color: #000; display: flex; align-items: center; justify-content: center; }
    .ring { width: 1.4rem; height: 1.4rem; border-radius: 50%; border: 0.15rem solid var(--stub-edge, rgba(255, 255, 255, 0.45)); }
    .badge { position: absolute; top: 0.2rem; inset-inline-start: 2.4rem; width: 0.8rem; height: 0.8rem; border-radius: 50%; }
    .badge.amber { background: #fb923c; }
    .badge.red { background: #f87171; }
    &.off > .logo-button { opacity: 0.45; }
    &.cannot > .logo-button, &.loading > .logo-button { opacity: 0.35; }
    .login-button, .room > .words { height: 2.6rem; padding: 0 0.8rem; font-size: 1.2rem; }
    /* A remembered login can have expired. The spinner, check and disabled mark take the
       same space as the localised Log in button. The entire check area is still clickable. */
    .slot.room { display: grid; place-items: center; width: auto; height: auto; }
    .room > * { grid-area: 1 / 1; }
    .room > .words { visibility: hidden; }
    .room > .words::before { content: attr(data-reserve); }
  }

  /* fixed and not portalled, so inside the modal it paints over the episode rows' z-index 1 links */
  .card {
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    width: max-content;
    max-width: calc(100vw - 1.6rem);
    padding: 1.2rem;
    border-radius: 0.8rem;
    border: 0.1rem solid var(--stub-line, rgba(255, 255, 255, 0.15));
    background: var(--stub-surface, #17171a);
    box-shadow: 0 1.2rem 3rem rgba(0, 0, 0, 0.6);
    cursor: default;
    &:has([data-entry-edit]) {
      max-height: calc(100dvh - 1.6rem);
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    .head { display: flex; align-items: center; gap: 0.8rem; font-weight: 600; }
    .account { font-weight: normal; color: var(--stub-muted, rgba(255, 255, 255, 0.55)); }
    .why { max-width: 34rem; font-size: 1.2rem; color: var(--stub-muted, rgba(255, 255, 255, 0.6)); }
  }
  .spin { animation: tracking-spin 1s linear infinite; }
  @keyframes tracking-spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .spin { animation: none; } }

  .notes { display: flex; flex-direction: column; gap: 0.4rem; font-size: 1.2rem; color: var(--stub-muted, rgba(255, 255, 255, 0.6)); }
  .note { display: flex; align-items: center; gap: 0.8rem; flex-wrap: wrap; }
  .note button { height: 2.6rem; font-size: 1.2rem; }

  /* not .hidden, which the app's global stylesheet sets to display: none */
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  /* a book's card names its counts at every width: on one line where the longest language's fit (tests/tracking-card.spec.ts
     measures them), and narrower each on a line of its own under the score and the status */
  @media (max-width: ${BOOK_CARD_ONE_LINE - 1}px) {
    .edit.named { display: grid; grid-template-columns: auto auto; justify-content: start; }
    .edit.named > .progress-field, .edit.named > button { grid-column: 1 / -1; justify-self: start; }
  }

  @media (max-width: 600px) {
    .edit:not(.named) > .progress-field .word { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
    .platforms { gap: 0.8rem; }
    .chip { gap: 0.4rem; padding: 0 0.4rem; }
    .chip > label { margin: 0 -0.4rem; padding: 0 0.4rem; }
    .chip .login-button, .chip .room > .words { padding: 0 0.6rem; }
  }

  /* an unscored star, the status and 97 / 232 took 337 px of a 360 px phone's 328 on the title page and 316 in the
     preview (2026-12-07), and this tighter 309 (2026-12-08); a score given still wraps the count */
  @media (max-width: 380px) {
    .row > .edit { column-gap: 0.6rem; }
    .row > .edit .star { padding: 0 0.8rem; }
    .row > .edit .progress-field { gap: 0.4rem; padding: 0 0.6rem; }
  }
`

const OUT_OF: Record<string, number> = { POINT_3: 3, POINT_5: 5, POINT_10: 10, POINT_10_DECIMAL: 10 }
// how long the post-window loading state stays active if tracking stays SIGNED_OUT; shorter on closed in case the viewer cancelled
const SIGN_IN_AUTHED_WAIT_MS = 30_000
const SIGN_IN_CLOSED_WAIT_MS = 4_000

const scoreText = (intl: IntlShape, score: number, scale?: string | null) => {
  const on = scale ?? 'POINT_100'
  return intl.formatMessage({ id: '{score, number} / {max, number}', defaultMessage: '{score, number} / {max, number}' }, { score: nativeScore(score, on), max: OUT_OF[on] ?? 100 })
}

// the status menu's choice that takes the media off the lists instead of setting a status
const REMOVE = 'REMOVE'
// the overrides key of the row itself; a card's is its tracker's id
const ROW = ''

const Logo = ({ answer }: { answer: CompactAnswer }) => (
  <span className="logo" style={answer.tracker.color ? { color: answer.tracker.color } : undefined}>
    <OriginIcon icon={answer.tracker.icon} name={answer.tracker.name}/>
  </span>
)

const problemOf = (answer: CompactAnswer) => answer.state === 'PAUSED' || answer.state === 'ERROR' ? wordsOf(whyNot(answer)) : undefined

type TileState = 'loading' | 'login' | 'cannot' | 'busy' | 'error' | 'paused' | 'on' | 'off'

const tileState = (answer: CompactAnswer, target: Target, { busy, failed }: { busy?: boolean, failed?: unknown }): TileState =>
  target.kind !== 'check' ? target.kind
  : busy ? 'busy'
  : failed || answer.state === 'ERROR' ? 'error'
  : answer.state === 'PAUSED' ? 'paused'
  : target.checked ? 'on' : 'off'

const Tile = ({ answer, state }: { answer: CompactAnswer, state: TileState }) => {
  const label = useIntl().formatMessage({
    id: '{name}: {state, select, loading {loading} login {signed out} cannot {cannot track this media} busy {updating} error {error} paused {paused} on {connected} other {off}}',
    defaultMessage: '{name}: {state, select, loading {loading} login {signed out} cannot {cannot track this media} busy {updating} error {error} paused {paused} on {connected} other {off}}',
  }, { name: answer.tracker.name, state })
  return (
    <span className={`tile ${state}`} data-tile={answer.tracker.id} role="img" aria-label={label} title={label}>
      <Logo answer={answer}/>
      <span className="mark">{state === 'loading' || state === 'busy' ? <LoaderCircle size={10} className="spin" aria-hidden="true"/> : undefined}</span>
    </span>
  )
}

const saved = ({ outcome }: { outcome: string }) => outcome === 'SAVED' || outcome === 'QUEUED'

const RECONNECTABLE_MESSAGES = new Set([
  'app.trakt.tv asked for a browser check',
])

const isReconnectableError = (answer: CompactAnswer): boolean => {
  if (answer.state !== 'ERROR' || !answer.error) return false
  if (typeof answer.error === 'string') return RECONNECTABLE_MESSAGES.has(answer.error)
  return RECONNECTABLE_MESSAGES.has(answer.error.message)
    || (answer.error.message === 'app.trakt.tv answered {status} with no session stub could read' && answer.error.values?.status === 403)
}

const Badge = ({ answer, failed }: { answer: CompactAnswer, failed?: unknown }) =>
  failed || answer.state === 'ERROR' ? <span className="badge red" data-badge="red"/>
  : answer.state === 'PAUSED' ? <span className="badge amber" data-badge="amber"/>
  : null

/**
 * One count: its word, the number, which a + raises by one or the viewer types, and the total it runs to. A typed
 * number goes a second after the last key, or on Enter or leaving the field, and Escape drops it.
 */
const CountField = (
  { name, count, value, total, disabled, dot, onChange }:
  {
    /** The input's id and name, one per instance on the page. */
    name: string
    count: Count
    value: number
    total: number | null
    disabled: boolean
    dot?: ComponentChild
    onChange: (fields: Fields, immediate: boolean) => void
  }
) => {
  const intl = useIntl()
  const [draft, setDraft] = useState<string>()
  const draftTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const commitLatest = useRef(() => {})

  const commitDraft = () => {
    clearTimeout(draftTimer.current)
    if (draft === undefined) return
    const typed = Number(draft)
    setDraft(undefined)
    if (draft.trim() === '' || !Number.isFinite(typed)) return
    const next = Math.max(0, Math.min(total ?? Infinity, Math.floor(typed)))
    if (next !== value) onChange(changeOf(count, next), true)
  }
  commitLatest.current = commitDraft

  return (
    <span className="progress-field">
      <label for={name} className="word" data-reserve={count.reserve && intl.formatMessage(count.reserve)}>
        {count.word && intl.formatMessage(count.word)}
      </label>
      <input
        id={name}
        aria-label={count.word ? undefined : intl.formatMessage({ id: 'Progress', defaultMessage: 'Progress' })}
        type="number"
        inputMode="numeric"
        name={name}
        min={0}
        max={total ?? undefined}
        disabled={disabled}
        value={draft ?? value}
        onInput={event => {
          setDraft(event.currentTarget.value)
          clearTimeout(draftTimer.current)
          draftTimer.current = setTimeout(() => commitLatest.current(), 1000)
        }}
        onBlur={commitDraft}
        onKeyDown={event => {
          if (event.key === 'Enter') commitDraft()
          if (event.key === 'Escape') {
            clearTimeout(draftTimer.current)
            setDraft(undefined)
            event.stopPropagation()
          }
        }}
      />
      {total ? <span className="of">{intl.formatMessage({ id: '/ {total}', defaultMessage: '/ {total}' }, { total })}</span> : undefined}
      {dot}
      <button
        type="button"
        className="more"
        aria-label={intl.formatMessage(count.more)}
        disabled={disabled || (total != null && value >= total)}
        onClick={() => onChange(changeOf(count, value + 1), false)}
      >
        <Plus size={14} aria-hidden="true"/>
      </button>
    </span>
  )
}

/**
 * A score, a status and a count of episodes, chapters or volumes, or for a work in one part, a film or a one-shot, a
 * toggle in place of the count. The row feeds it the summary and writes to every checked tracker; a tracker's card
 * feeds it that tracker's own entry and writes to that tracker alone.
 */
const Controls = (
  { name, shown, scale, mixed, disabled, listed, removable, onChange, dots = {}, terms, counts, single = false, named = false, statuses, clearable, canWriteProgress, requiresStatus }:
  {
    /** Prefixes the field names and the count inputs' ids, one per instance on the page. */
    name: string
    /** The words of what it tracks: its statuses and its toggle. */
    terms: Terms
    /** The counts it edits, the first of which a toggle or Mark completed reads. */
    counts: readonly Count[]
    /** A work in one part: one toggle instead of the counts. */
    single?: boolean
    /** Its counts keep their words at every width, and on a phone each takes a line of its own: a book's card. */
    named?: boolean
    /** The statuses offered, when the tracker keeps only some. */
    statuses?: readonly string[] | null
    /** Whether the score can be cleared once given. */
    clearable?: boolean
    /** A show can allow scores and status but report progress across all seasons. */
    canWriteProgress?: boolean | null
    /** A score cannot add an entry without a supported list status. */
    requiresStatus?: boolean
    shown: Row
    scale: string
    mixed: boolean
    disabled: boolean
    listed: boolean
    removable: boolean
    onChange: (fields: Fields, immediate: boolean) => void
    dots?: Partial<Record<'SCORE' | 'STATUS' | 'PROGRESS', ComponentChild>>
  }
) => {
  const intl = useIntl()
  const valueOf = (count: Count) => shown[count.field] ?? 0
  const totalOf = (count: Count) => shown[count.total] ?? null
  const [first] = counts as [Count]
  const total = totalOf(first)
  const progress = valueOf(first)
  const { done, change: toggled } = singleToggle(shown)
  const progressDisabled = disabled || canWriteProgress === false
  const statusAllowed = !!shown.status && (!statuses || statuses.includes(shown.status))

  return (
    <div className={`group edit${named ? ' named' : ''}`}>
      <ScorePicker
        score={shown.score}
        scale={scale}
        mixed={mixed}
        disabled={disabled || (!listed && (requiresStatus ? !statusAllowed : !shown.status && !shown.progress))}
        clearable={clearable}
        onPick={score => onChange({ score }, true)}
      />
      {dots.SCORE}
      <select
        name={`${name}-status`}
        aria-label={intl.formatMessage({ id: 'Status', defaultMessage: 'Status' })}
        value={shown.status ?? ''}
        disabled={disabled}
        onChange={event => {
          const value = event.currentTarget.value
          onChange(value === REMOVE ? { remove: true } : { status: value }, true)
        }}
      >
        {shown.status ? undefined : <option value="" disabled>{intl.formatMessage({ id: 'Add to list', defaultMessage: 'Add to list' })}</option>}
        {shown.status && !statusAllowed ? <option value={shown.status} disabled>{statusLabel(intl, terms, shown.status)}</option> : undefined}
        {LIST_STATUSES
          .filter(value => !statuses || statuses.includes(value))
          .map(value => <option key={value} value={value}>{statusLabel(intl, terms, value)}</option>)}
        {removable ? <option value={REMOVE}>{intl.formatMessage({ id: 'Remove from list', defaultMessage: 'Remove from list' })}</option> : undefined}
      </select>
      {dots.STATUS}
      {single
        ? (
          <>
            <button type="button" className={`watched${done ? ' on' : ''}`} aria-pressed={done} disabled={progressDisabled} onClick={() => onChange(toggled, true)}>
              <Check size={14} aria-hidden="true"/>{intl.formatMessage(terms.single)}
            </button>
            {dots.PROGRESS}
          </>
        )
        : counts.map(count => (
          <CountField
            key={count.field}
            name={`${name}-${count.field}`}
            count={count}
            value={valueOf(count)}
            total={totalOf(count)}
            disabled={progressDisabled}
            dot={count === first ? dots.PROGRESS : undefined}
            onChange={onChange}
          />
        ))}
      {!single && !disabled && total && progress === total && shown.status !== 'COMPLETED' && (!statuses || statuses.includes('COMPLETED'))
        ? <button type="button" onClick={() => onChange({ status: 'COMPLETED' }, true)}>{intl.formatMessage({ id: 'Mark completed', defaultMessage: 'Mark completed' })}</button>
        : undefined}
      {!single && !progressDisabled && total && shown.status === 'COMPLETED' && progress < total
        ? <button type="button" onClick={() => onChange(changeOf(first, total), true)}>{intl.formatMessage({ id: 'Set {total} / {total}', defaultMessage: 'Set {total} / {total}' }, { total })}</button>
        : undefined}
    </div>
  )
}

/**
 * A tracker's chip, and the card of that tracker's own entry under it. The card opens while the
 * pointer rests on the chip or the card, while the keyboard is in either, and on a press of the logo,
 * which is how a touch screen reaches it. A press anywhere else on a chip that can be checked checks
 * or unchecks it. While focus is inside the card, the pointer leaving does not close it, and resting
 * on another chip does not open that one's. It is not portalled, so inside the modal it stays within
 * the modal's focus trap; it is fixed, and flips or shifts to stay on screen. The row says which card
 * is open, so opening one closes any other.
 */
const Chip = (
  { answer, className, busy, open, onOpen, card, children }:
  {
    answer: CompactAnswer
    className: string
    busy?: boolean
    open: boolean
    onOpen: (open: boolean) => void
    card: () => ComponentChild
    children: ComponentChildren
  }
) => {
  const logo = useRef<HTMLButtonElement>(null)
  // drawn with its card open, as a note's Open draws it: focus goes where the card's own keyboard path starts
  useEffect(() => { if (open) logo.current?.focus() }, [])
  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: (next, _event, reason) => {
      const focused = refs.floating.current?.contains(document.activeElement) ?? false
      if (!next && (reason === 'hover' || reason === 'safe-polygon') && (focused || refs.floating.current?.querySelector('[data-entry-edit]'))) return
      // nor does the pointer passing over this chip take the screen from a card focus is in
      if (next && reason === 'hover' && document.activeElement?.closest('[data-card]')) return
      // Escape inside the card hands focus back to the logo. That focus asks to reopen the card, so it
      // goes first and the close has the last word.
      if (!next && focused && reason === 'escape-key') logo.current?.focus()
      onOpen(next)
    },
    placement: 'bottom-end',
    strategy: 'fixed',
    whileElementsMounted: autoUpdate,
    middleware: [offset(8), flip({ padding: 8 }), shift({ padding: 8, crossAxis: true })],
  })
  const { getReferenceProps: getPressProps } = useInteractions([useClick(context)])
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useHover(context, { mouseOnly: true, delay: { open: 100 }, handleClose: safePolygon() }),
    useFocus(context),
    useDismiss(context),
  ])
  const entry = useIntl().formatMessage({ id: '{name} entry', defaultMessage: '{name} entry' }, { name: answer.tracker.name })
  return (
    <span ref={refs.setReference} className={className} data-chip={answer.tracker.id} aria-busy={busy ? 'true' : undefined} {...getReferenceProps()}>
      <button ref={logo} type="button" className="logo-button" aria-label={entry} aria-haspopup="dialog" aria-expanded={open} {...getPressProps()}>
        <Logo answer={answer}/>
      </button>
      {children}
      {open
        ? (
          <div ref={refs.setFloating} style={floatingStyles} className="card" role="dialog" aria-label={entry} data-card={answer.tracker.id} {...getFloatingProps()}>
            {card()}
          </div>
        )
        : undefined}
    </span>
  )
}

/**
 * The way to track a media: a score, a status and an episode count, written at once to every tracker
 * whose chip is checked, and on each chip a card with the same controls over that tracker's own entry.
 * A `book` reads its statuses as a reader's and counts in chapters, a light novel's row in volumes, and each
 * card edits both counts (tracking/terms.ts `countingOf`).
 * The trackers come first, as their chips unless the viewer folded them into a grid of small tiles naming
 * each one's state (`prefs.expanded` false), and the controls end the row. While they are folded, a note
 * that sends the viewer to a chip's Log in or card carries that action itself.
 *
 * What the row shows is the worker's summary of EVERY listed tracker, checked or not: unchecking a
 * tracker means "do not write to it", never "ignore it". A change goes to each checked tracker that can
 * write, as only the fields the viewer touched (tracking/compact.ts `patchFor`), paced per tracker by
 * the save queue, so rapid + clicks become one save. Nothing is written to a tracker that is signed out,
 * paused, failing, or cannot tell which media this is. A change on a card goes to its tracker alone,
 * checked or not, through the same queue. With no `tracking` yet the row holds its place with loading
 * chips or one folded tile and nothing to act on; a tracking with no tracker in it draws nothing.
 *
 * Once `watched` passes 85% of an episode (tracking/watched.ts), each checked tracker that can write
 * decides on that episode once, and again only after deciding on another: it is raised to the episode
 * through the same queue if that is above the progress last staged to it. So a + and the update on the
 * same episode make one save, and a progress the viewer lowers stays where they put it. Nothing is
 * raised while the row reads Completed, the viewer's own pick included. A checked tracker that cannot
 * write shows the save it missed, and is written once it can.
 *
 * Once the first save that holds the row's own change, or an episode watched, lands (`holds`), `onActivity`
 * hears the strongest change since the last one it heard (`activityOf`): a burst of + presses is one.
 */
const TrackingCompact = (
  { tracking, places = ['stub'], episodeCount, movie = false, book, watched, counted: kept, onSaveFields, onRemove, onActivity, entryEditor, signIns = {}, prefs, onPrefs }:
  {
    tracking: CompactTracking | null | undefined
    /** Space for the trackers this address names, until the worker answers. */
    places?: readonly string[]
    /** The episodes a video counts, the chapters a book does. */
    episodeCount?: number | null
    /** A movie: a Watched toggle in place of the episode count, in the row and in every card. */
    movie?: boolean
    book?: Book
    /** What the watch page's player has played of the episode. */
    watched?: Omit<Watched, 'movie'>
    /** The episode each tracker last decided on, kept by the caller across the rows it draws for one work. */
    counted?: Map<string, number | null | undefined>
    onSaveFields: (targets: string[], entry: Fields) => Promise<TrackerOutcome[]>
    onRemove: (targets: string[]) => Promise<TrackerOutcome[]>
    onActivity?: (activity: Activity) => void
    entryEditor?: (tracker: string, id: string) => ComponentChild
    signIns?: SignIns
    prefs: CompactPrefs
    onPrefs: (prefs: CompactPrefs) => void
  }
) => {
  const intl = useIntl()
  const [, setTick] = useState(0)
  // the viewer's own values, by ROW or by the tracker whose card took them
  const [overrides, setOverrides] = useState<Record<string, Fields>>({})
  const [pendingTraktLower, setPendingTraktLower] = useState<{ patch: Fields, targetProgress: number, fromCard?: boolean }>()
  const [announced, setAnnounced] = useState<Settled & { name: string }>()
  const [signInPhase, setSignInPhase] = useState<Record<string, { phase: 'window' | 'loading', initialState: string }>>({})
  const [notes, setNotes] = useState<Record<string, Said>>({})
  // one card at a time: a card holding focus stays open when the pointer leaves, so a second card
  // opened beside it would be drawn under it
  const [openCard, setOpenCard] = useState<string>()
  const counting = countingOf(book, movie)
  const volumeCount = book ? book.volumeCount ?? null : undefined
  const latest = useRef({ onSaveFields, onRemove, onActivity, tracking, episodeCount, volumeCount })
  latest.current = { onSaveFields, onRemove, onActivity, tracking, episodeCount, volumeCount }
  const mounted = useRef(true)
  const signInTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      Object.values(signInTimers.current).forEach(clearTimeout)
      signInTimers.current = {}
    }
  }, [])
  useEffect(() => {
    setSignInPhase(previous => {
      let changed = false
      const next: Record<string, { phase: 'window' | 'loading', initialState: string }> = {}
      for (const [id, entry] of Object.entries(previous)) {
        const answer = tracking?.answers.find(each => each.tracker.id === id)
        if (entry.phase === 'loading' && answer?.state !== entry.initialState) {
          clearTimeout(signInTimers.current[id])
          delete signInTimers.current[id]
          changed = true
          continue
        }
        next[id] = entry
      }
      return changed ? next : previous
    })
  }, [tracking])
  // the row before the changes no save has landed yet, and after them
  const unsaid = useRef<{ from: Row, to: Row }>(undefined)

  const queue = useMemo(() => createSaveQueue({
    send: async (tracker, fields) => {
      const outcomes = await (fields.remove ? latest.current.onRemove([tracker]) : latest.current.onSaveFields([tracker], fields))
      return outcomes.find(outcome => outcome.tracker === tracker) ?? outcomes[0]
        ?? { outcome: 'FAILED', error: forPage.formatMessage({ id: 'The write did not reach the trackers', defaultMessage: 'The write did not reach the trackers' }) }
    },
    shape: (tracker, fields) => {
      const { tracking, episodeCount, volumeCount } = latest.current
      const answer = tracking?.answers.find(candidate => candidate.tracker.id === tracker)
      return answer && patchFor(answer, fields, { ...rowOf(tracking, episodeCount, volumeCount), ...fields })
    },
    steps: tracker => stepsProgress(latest.current.tracking, tracker),
    onChange: (settled?: Settled) => {
      setTick(tick => tick + 1)
      if (!settled) return
      const name = latest.current.tracking?.answers.find(answer => answer.tracker.id === settled.tracker)?.tracker.name ?? settled.tracker
      setAnnounced({ ...settled, name })
      if (saved(settled) && unsaid.current) {
        const activity = activityOf(unsaid.current.from, unsaid.current.to)
        // not told by a slower tracker's earlier save, nor by a card's save after every tracker refused the change
        if (!activity || holds(settled.fields, activity)) {
          unsaid.current = undefined
          if (activity) latest.current.onActivity?.(activity)
        }
      }
      // a save that did not land falls back to what the trackers hold, beside its note
      if (!saved(settled) && queue.idle()) setOverrides({})
    },
  }), [])
  const staged = useRef(new Map<string, number>())
  const own = useRef(new Map<string, number | null | undefined>())
  // the episode each tracker was last moved to Watching on, as the episode started
  const begun = useRef(new Map<string, number | null | undefined>())
  const counted = kept ?? own.current
  const traktChecked = tracking?.answers.find(answer => answer.tracker.id === 'trakt' && answer.state !== 'NO_ID')
  const traktTarget = traktChecked ? targetOf(traktChecked, prefs.targets.trakt) : undefined
  const traktActive = Boolean(traktTarget && traktTarget.kind === 'check' && traktTarget.sendable)
  const traktWritable = Boolean(traktChecked && writable(traktChecked))
  const traktSavedProgress = traktChecked?.entry?.progress ?? 0
  const canConfirmTraktLower = Boolean(
    pendingTraktLower
    && pendingTraktLower.targetProgress < traktSavedProgress
    && (pendingTraktLower.fromCard ? traktWritable : traktActive),
  )

  useEffect(() => {
    if (pendingTraktLower && !canConfirmTraktLower) {
      setPendingTraktLower(undefined)
    }
  }, [pendingTraktLower, canConfirmTraktLower])

  useEffect(() => {
    if (book || !watched) return
    return automaticCompletion.watch(() => {
      if (!automaticCompletion.read()) queue.discardCompletions()
    })
  }, [queue, Boolean(book), Boolean(watched)])

  const stageNow = (patches: Record<string, Fields>, immediate: boolean, source?: 'card' | 'completion') => {
    for (const [id, { progress }] of Object.entries(patches)) if (progress !== undefined) staged.current.set(id, progress)
    queue.stage(patches, immediate, source)
  }

  const stage = (patches: Record<string, Fields>, immediate: boolean, source?: 'card' | 'completion') => {
    const traktPatch = patches.trakt
    if (traktPatch && !traktPatch.remove && traktPatch.progress !== undefined && traktPatch.progress !== null) {
      if (traktPatch.progress < traktSavedProgress) {
        const { trakt: _held, ...rest } = patches
        if (Object.keys(rest).length) stageNow(rest, immediate, source)
        setPendingTraktLower({ patch: traktPatch, targetProgress: traktPatch.progress, fromCard: source === 'card' })
        return
      }
      setPendingTraktLower(undefined)
    }
    stageNow(patches, immediate, source)
  }

  const confirmTraktLower = () => {
    if (!pendingTraktLower) return
    const held = pendingTraktLower
    setPendingTraktLower(undefined)
    stageNow({ trakt: held.patch }, true, held.fromCard ? 'card' : undefined)
  }

  const cancelTraktLower = () => {
    if (!pendingTraktLower) return
    setPendingTraktLower(undefined)
    setOverrides(previous => {
      const next = { ...previous }
      delete next.trakt
      if (next[ROW]?.progress !== undefined) {
        const { progress: _drop, ...rest } = next[ROW]!
        if (Object.keys(rest).length) next[ROW] = rest
        else delete next[ROW]
      }
      return next
    })
  }

  useEffect(() => {
    const hidden = () => { if (document.visibilityState === 'hidden') queue.flush() }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      queue.flush()
    }
  }, [])

  const row = rowOf(tracking, episodeCount, volumeCount)
  const entryOf = (id: string) => {
    const answer = tracking?.answers.find(candidate => candidate.tracker.id === id)
    return answer && rowOfEntry(answer, row.total, row.volumeTotal)
  }
  // the viewer's own values show from the first click, until the trackers say the same or have all answered
  useEffect(() => {
    setOverrides(previous => queue.idle()
      ? {}
      : Object.fromEntries(Object.entries(previous).flatMap(([scope, mine]) => {
        const values = scope === ROW ? row : entryOf(scope)
        return values ? [[scope, unsettled(mine, values)]] : []
      })))
  }, [tracking])

  const shown = shownOf(row, overrides[ROW])
  const tell = (to: Row) => { unsaid.current = { from: unsaid.current?.from ?? shown, to } }
  const auto = watched && tracking && shown.status !== 'COMPLETED' ? watchedPatches({ ...watched, movie }, tracking, prefs.targets, episodeCount) : {}
  const decided = (id: string) => counted.has(id) && counted.get(id) === watched?.episode
  const due = tracking?.answers.filter(({ tracker: { id } }) => auto[id] && !decided(id) && auto[id].progress! > (staged.current.get(id) ?? 0)) ?? []
  const starts = watched?.started && tracking && shown.status !== 'COMPLETED' ? startedPatches(tracking, prefs.targets, episodeCount) : {}
  useEffect(() => {
    // each tracker is looked at once per episode, when it first has an answer after the start: Plan to
    // watch then is moved, and whatever the viewer picks later, Plan to watch too, stays. A tracker the
    // write at WATCHED_AT already moves is left to it
    const seen = (id: string) => begun.current.has(id) && begun.current.get(id) === watched?.episode
    const fresh = watched?.started && tracking ? tracking.answers.filter(answer => writable(answer) && !seen(answer.tracker.id)).map(answer => answer.tracker.id) : []
    for (const id of fresh) begun.current.set(id, watched?.episode)
    const begin = fresh.filter(id => starts[id] && !auto[id])
    if (begin.length) {
      tell({ ...shown, status: 'WATCHING' })
      stage(Object.fromEntries(begin.map(id => [id, starts[id]!])), true)
    }
    const ready = due.filter(writable)
    if (watched && tracking && watched.played >= WATCHED_AT) {
      for (const answer of tracking.answers) {
        const target = targetOf(answer, prefs.targets[answer.tracker.id])
        if (target.kind === 'check' && target.sendable) counted.set(answer.tracker.id, watched.episode)
      }
    }
    if (ready.length) {
      tell({ ...shown, ...auto[ready[0]!.tracker.id] })
      stage(Object.fromEntries(ready.map(({ tracker: { id } }) => [id, auto[id]!])), true, 'completion')
    }
  }, [watched, tracking, prefs])

  // a tracker with no id for the media can never track it, so it is left out rather than shown greyed
  const answers = tracking?.answers.filter(answer => answer.state !== 'NO_ID') ?? []
  if (tracking !== undefined && !answers.length) return null

  const targets = answers.map(answer => ({ answer, target: targetOf(answer, prefs.targets[answer.tracker.id]) }))
  const expanded = prefs.expanded !== false
  const sendable = targets.filter(({ target }) => target.kind === 'check' && target.sendable).map(({ answer }) => answer)
  const disabled = !sendable.length
  // The summary can include unchecked trackers. Offer only choices the sole destination can save.
  const onlySimkl = sendable.length === 1 && sendable[0]!.tracker.id === 'simkl' ? sendable[0] : undefined
  const picker = pickerScale(sendable.map(answer => answer.tracker.scoreScale))
  const pendingSync = answers.length > 1 && queue.idle() ? syncPatches(targets, row, picker?.scale) : {}
  const hasPendingSync = Object.keys(pendingSync).length > 0
  const syncAll = () => {
    if (!hasPendingSync) return
    tell(row)
    stage(pendingSync, true)
  }

  const remember = (scope: string, fields: Fields) => {
    if (!fields.remove) setOverrides(previous => ({ ...previous, [scope]: { ...previous[scope], ...fields } }))
  }

  // a status the viewer picks once the episode has started is theirs for the rest of it, so a tracker that
  // only answers or recovers later is not moved by the start either
  const keepPick = (ids: readonly string[], fields: Fields) => {
    if (!watched?.started || fields.status === undefined) return
    for (const id of ids) begun.current.set(id, watched.episode)
  }

  const change = (fields: Fields, immediate: boolean) => {
    keepPick(tracking?.answers.map(answer => answer.tracker.id) ?? [], fields)
    remember(ROW, fields)
    const next: Row = { ...shown, ...fields }
    tell(next)
    const patches: Record<string, Fields> = {}
    for (const { answer, target } of targets) {
      if (target.kind !== 'check' || !target.checked) continue
      const id = answer.tracker.id
      if (!writable(answer)) {
        queue.fail(id, fields, whyNot(answer))
        continue
      }
      const patch = patchFor(answer, fields, next)
      if (patch) patches[id] = patch
    }
    stage(patches, immediate)
  }

  // one tracker's card, on that tracker's own entry and count
  const changeOne = (answer: CompactAnswer, fields: Fields, immediate: boolean) => {
    const id = answer.tracker.id
    keepPick([id], fields)
    const values = shownOf(rowOfEntry(answer, row.total, row.volumeTotal), overrides[id])
    remember(id, fields)
    const patch = patchFor(answer, fields, { ...values, ...fields })
    if (patch) stage({ [id]: patch }, immediate, 'card')
  }

  const stateOf = (answer: CompactAnswer) => {
    const state = queue.state(answer.tracker.id)
    // a removal that could not go is moot once its tracker answers that it lists nothing
    if (state.failed?.fields.remove && answer.state === 'NOT_LISTED') return { ...state, failed: undefined }
    // an episode watched that a checked tracker cannot write yet: the line goes once it can, as the write then goes by itself
    if (!state.failed && due.includes(answer) && !writable(answer)) return { ...state, failed: { fields: auto[answer.tracker.id]!, error: whyNot(answer) } }
    return state
  }

  const reveal = (id: string) => {
    onPrefs({ ...prefs, expanded: true })
    setOpenCard(id)
  }

  const setChecked = (id: string, on: boolean) => {
    if (!on) queue.drop(id)
    if (!on && !queue.state(id).busy) staged.current.delete(id)
    onPrefs({ ...prefs, targets: { ...prefs.targets, [id]: on } })
  }

  const signIn = (answer: CompactAnswer) => {
    const start = signIns[answer.tracker.id]
    const id = answer.tracker.id
    const initialState = answer.state
    if (!start || signInPhase[id]) return
    clearTimeout(signInTimers.current[id])
    delete signInTimers.current[id]
    // first, before any state: the window opens with this click's activation
    const signingInNow = start()
    setSignInPhase(previous => ({ ...previous, [id]: { phase: 'window', initialState } }))
    setNotes(({ [id]: _dropped, ...rest }) => rest)
    void signingInNow
      .then(
        outcome => ({ note: SIGN_IN_NOTES[outcome]?.(answer.tracker.name), outcome }),
        (error): { note: Said, outcome?: WindowSignIn } => ({ note: error instanceof Error ? error.message : String(error) }),
      )
      .then(({ note, outcome }) => {
        if (!mounted.current) return
        if (note) setNotes(previous => ({ ...previous, [id]: note }))
        const currentState = latest.current.tracking?.answers.find(each => each.tracker.id === id)?.state
        if ((outcome === 'authed' || outcome === 'closed') && currentState === initialState) {
          const waitMs = outcome === 'authed' ? SIGN_IN_AUTHED_WAIT_MS : SIGN_IN_CLOSED_WAIT_MS
          setSignInPhase(previous => ({ ...previous, [id]: { phase: 'loading', initialState } }))
          signInTimers.current[id] = setTimeout(() => {
            delete signInTimers.current[id]
            if (!mounted.current) return
            setSignInPhase(({ [id]: _dropped, ...rest }) => rest)
          }, waitMs)
          return
        }
        setSignInPhase(({ [id]: _dropped, ...rest }) => rest)
      })
  }

  const cannotTrack = (name: string, reason: Said) =>
    intl.formatMessage({ id: '{name} cannot track this media: {reason}', defaultMessage: '{name} cannot track this media: {reason}' }, { name, reason: wordsOf(reason) })
  const trackersLoading = intl.formatMessage({ id: 'Trackers loading', defaultMessage: 'Trackers loading' })
  const slot = (id: string, child: ComponentChild, label?: string) => {
    const room = Object.hasOwn(signIns, id)
    return (
      <span className={`slot${room ? ' room' : ''}`} role={label ? 'img' : undefined} aria-label={label}>
        {child}
        {room ? <span className="words" aria-hidden="true" data-reserve={intl.formatMessage({ id: 'Log in', defaultMessage: 'Log in' })}/> : undefined}
      </span>
    )
  }
  const loadingSlot = (id: string, label?: string) => slot(id, label ? <LoaderCircle size={14} className="spin" aria-hidden="true"/> : undefined, label)
  // what a screen reader hears once a save settles
  const heard = ({ name, outcome, fields, error }: Settled & { name: string }) =>
    saved({ outcome })
      ? fields.remove
        ? intl.formatMessage({ id: 'Removed from {name}', defaultMessage: 'Removed from {name}' }, { name })
        : intl.formatMessage({ id: 'Saved to {name}', defaultMessage: 'Saved to {name}' }, { name })
      : error
        ? intl.formatMessage({ id: '{name} did not save: {error}', defaultMessage: '{name} did not save: {error}' }, { name, error: wordsOf(error) })
        : intl.formatMessage({ id: '{name} did not save: {outcome, select, REFUSED {refused} other {failed}}', defaultMessage: '{name} did not save: {outcome, select, REFUSED {refused} other {failed}}' }, { name, outcome })

  const authButton = (answer: CompactAnswer, mode: 'login' | 'reconnect', className?: string) => {
    const entry = signInPhase[answer.tracker.id]
    const busy = entry !== undefined
    const idleLabel = mode === 'reconnect'
      ? intl.formatMessage({ id: 'Reconnect', defaultMessage: 'Reconnect' })
      : intl.formatMessage({ id: 'Log in', defaultMessage: 'Log in' })
    const label = entry?.phase === 'loading'
      ? intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })
      : entry?.phase === 'window'
        ? intl.formatMessage({ id: 'Logging in', defaultMessage: 'Logging in' })
        : idleLabel
    const ariaLabel = mode === 'reconnect'
      ? intl.formatMessage({ id: 'Reconnect {name}', defaultMessage: 'Reconnect {name}' }, { name: answer.tracker.name })
      : intl.formatMessage({ id: 'Log in to {name}', defaultMessage: 'Log in to {name}' }, { name: answer.tracker.name })
    return (
      <button
        type="button"
        className={className}
        aria-label={ariaLabel}
        disabled={!signIns[answer.tracker.id] || busy}
        aria-busy={busy ? 'true' : undefined}
        onClick={() => signIn(answer)}
      >
        {busy ? <LoaderCircle size={14} className="spin" aria-hidden="true"/> : undefined}{label}
      </button>
    )
  }

  const loginButton = (answer: CompactAnswer, className?: string) => authButton(answer, 'login', className)
  const reconnectButton = (answer: CompactAnswer, className?: string) => authButton(answer, 'reconnect', className)

  const card = (answer: CompactAnswer, target: Target) => {
    const id = answer.tracker.id
    const name = answer.tracker.name
    const head = (
      <div className="head">
        <Logo answer={answer}/>
        {name}
        {answer.tracker.account ? <span className="account">{wordsOf(answer.tracker.account)}</span> : undefined}
      </div>
    )
    if (target.kind === 'loading') return head
    if (target.kind === 'login') return <>{head}<span className="why">{intl.formatMessage({ id: 'Signed out', defaultMessage: 'Signed out' })}</span>{loginButton(answer)}</>
    if (target.kind === 'cannot') return <>{head}<span className="why">{cannotTrack(name, target.reason)}</span></>
    const canWrite = writable(answer)
    const entry = rowOfEntry(answer, row.total, row.volumeTotal)
    const scale = pickerScale([answer.tracker.scoreScale])!
    return (
      <>
        {head}
        <Controls
          name={`card-${id}`}
          terms={counting.terms}
          counts={counting.card}
          single={counting.single}
          named={Boolean(book) && !counting.single}
          statuses={answer.tracker.statuses}
          clearable={answer.tracker.canClearScore !== false}
          canWriteProgress={answer.tracker.canWriteProgress}
          requiresStatus={id === 'simkl'}
          shown={shownOf(entry, overrides[id])}
          scale={scale.scale}
          mixed={false}
          disabled={!canWrite}
          listed={answer.state === 'LISTED'}
          removable={canWrite && canRemove(answer)}
          onChange={(fields, immediate) => changeOne(answer, fields, immediate)}
        />
        {canWrite && answer.state === 'LISTED' && answer.entry?._id && supportsEntryDetails(id)
          ? entryEditor?.(id, String(answer.entry._id)) : undefined}
        {canWrite ? undefined : <span className="why">{wordsOf(whyNot(answer))}</span>}
        {isReconnectableError(answer) && signIns[id] ? reconnectButton(answer) : undefined}
      </>
    )
  }

  const valuesOf = (read: (answer: CompactAnswer) => string | undefined) => intl.formatList(answers.filter(answer => answer.state === 'LISTED').map(answer => {
    const value = read(answer)
    return value === undefined
      ? intl.formatMessage({ id: '{name} none', defaultMessage: '{name} none' }, { name: answer.tracker.name })
      : intl.formatMessage({ id: '{name} {value}', defaultMessage: '{name} {value}' }, { name: answer.tracker.name, value })
  }), NAME_LIST)
  const differs = (field: string, read: (answer: CompactAnswer) => string | undefined) =>
    row.differs.includes(field) ? <span className="differs" data-differs={field} title={valuesOf(read)}/> : undefined
  const byProgress = counting.row.field === 'progress'

  return (
    <section css={style} className="tracking-compact" aria-label={intl.formatMessage({ id: 'Quick tracking', defaultMessage: 'Quick tracking' })}>
      <div className="row">
        <div className={`group platforms${expanded ? ' expanded' : ''}`}>
          <button
            type="button"
            className="expand"
            aria-expanded={expanded}
            aria-label={expanded ? intl.formatMessage({ id: 'Trackers', defaultMessage: 'Trackers' }) : undefined}
            title={expanded ? intl.formatMessage({ id: 'Collapse trackers', defaultMessage: 'Collapse trackers' }) : undefined}
            onClick={() => onPrefs({ ...prefs, expanded: !expanded })}
          >
            {expanded
              ? <ChevronsRightLeft size={14} aria-hidden="true"/>
              : (
                <>
                  <span className="tiles">
                    {
                      tracking === undefined
                        ? <span className="tile loading" role="img" aria-label={trackersLoading} title={trackersLoading}><LoaderCircle size={12} className="spin" aria-hidden="true"/></span>
                        : targets.map(({ answer, target }) => {
                          const phase = signInPhase[answer.tracker.id]
                          const signing = phase?.phase === 'window' || (phase?.phase === 'loading' && answer.state === phase.initialState)
                          return <Tile key={answer.tracker.id} answer={answer} state={signing ? 'loading' : tileState(answer, target, stateOf(answer))}/>
                        })
                    }
                  </span>
                  <ChevronsLeftRight size={12} aria-hidden="true"/>
                </>
              )}
          </button>
          {
            expanded && tracking === undefined
              ? places.map((id, index) => (
                <span key={id} className="chip loading" aria-hidden={index !== 0 || undefined}>
                  <span className="logo" aria-hidden="true"/>
                  {loadingSlot(id, index === 0 ? trackersLoading : undefined)}
                </span>
              ))
              : undefined
          }
          {expanded && targets.map(({ answer, target }) => {
            const id = answer.tracker.id
            const name = answer.tracker.name
            const chip = {
              answer,
              open: openCard === id,
              onOpen: (open: boolean) => setOpenCard(current => open ? id : current === id ? undefined : current),
              card: () => card(answer, target),
            }
            if (target.kind === 'loading') {
              return (
                <Chip key={id} {...chip} className="chip loading" busy>
                  {loadingSlot(id, intl.formatMessage({ id: '{name} loading', defaultMessage: '{name} loading' }, { name }))}
                </Chip>
              )
            }
            if (target.kind === 'login') {
              const busy = Boolean(signInPhase[id])
              return <Chip key={id} {...chip} busy={busy} className={`chip login${busy ? ' loading' : ''}`}>{loginButton(answer, 'login-button')}</Chip>
            }
            if (target.kind === 'cannot') {
              return (
                <Chip key={id} {...chip} className="chip cannot">
                  {slot(id, <Minus size={14} aria-hidden="true"/>, cannotTrack(name, target.reason))}
                </Chip>
              )
            }
            const { busy, failed } = stateOf(answer)
            const problem = problemOf(answer)
            return (
              <Chip key={id} {...chip} className={`chip${target.checked ? '' : ' off'}`} busy={busy}>
                <label>
                  <input
                    type="checkbox"
                    className="sr-only"
                    name={`compact-target-${id}`}
                    aria-label={intl.formatMessage({ id: 'Save to {name}', defaultMessage: 'Save to {name}' }, { name })}
                    aria-describedby={problem ? `compact-hint-${id}` : undefined}
                    checked={target.checked}
                    onChange={event => setChecked(id, event.currentTarget.checked)}
                  />
                  {slot(id, busy
                    ? <LoaderCircle size={14} className="spin" aria-hidden="true"/>
                    : target.checked ? <span className="check"><Check size={11} aria-hidden="true"/></span> : <span className="ring"/>)}
                </label>
                <Badge answer={answer} failed={failed}/>
                {problem ? <span id={`compact-hint-${id}`} className="sr-only">{problem}</span> : undefined}
              </Chip>
            )
          })}
          {!disabled && hasPendingSync
            ? <button type="button" className="sync-all" onClick={syncAll}>{intl.formatMessage({ id: 'Sync all', defaultMessage: 'Sync all' })}</button>
            : undefined}
        </div>
        <Controls
          name="compact"
          terms={counting.terms}
          counts={[counting.row]}
          single={counting.single}
          shown={shown}
          scale={picker?.scale ?? 'POINT_100'}
          mixed={picker?.mixed ?? false}
          disabled={disabled}
          canWriteProgress={sendable.some(answer => answer.tracker.canWriteProgress !== false)}
          statuses={onlySimkl?.tracker.statuses}
          requiresStatus={!!onlySimkl}
          listed={onlySimkl ? onlySimkl.state === 'LISTED' : answers.some(answer => answer.state === 'LISTED')}
          removable={sendable.some(canRemove)}
          onChange={change}
          dots={{
            SCORE: differs('SCORE', answer => isScored(answer.entry?.score) ? scoreText(intl, answer.entry.score, answer.tracker.scoreScale) : undefined),
            STATUS: differs('STATUS', answer => answer.entry?.status ? statusLabel(intl, counting.terms, answer.entry.status) : undefined),
            // the trackers' chapters, which say nothing of the volumes a light novel's row counts
            PROGRESS: byProgress ? differs('PROGRESS', answer => answer.entry?.progress != null ? String(answer.entry.progress) : undefined) : undefined,
          }}
        />
      </div>
      <div className="notes">
        {targets.flatMap(({ answer, target }) => {
          const id = answer.tracker.id
          const name = answer.tracker.name
          return [
            notes[id] && (answer.state === 'SIGNED_OUT' || isReconnectableError(answer))
              ? <div key={`${id}-sign-in`} className="note" data-note={id}>{wordsOf(notes[id])}{expanded ? undefined : (isReconnectableError(answer) ? reconnectButton(answer) : loginButton(answer))}</div>
              : undefined,
            <SaveProblems key={`${id}-problems`} answer={answer} state={stateOf(answer)} queue={queue} book={Boolean(book)}/>,
            byProgress && target.kind === 'check' && target.sendable && answer.tracker.canWriteProgress !== false && countDiffers(answer, row.total)
              ? (
                <div key={`${id}-count`} className="note" data-note={id}>
                  {intl.formatMessage({ id: '{name}: set progress on its card', defaultMessage: '{name}: set progress on its card' }, { name })}
                  {expanded ? undefined : <button type="button" aria-haspopup="dialog" onClick={() => reveal(id)}>{intl.formatMessage({ id: 'Open', defaultMessage: 'Open' })}</button>}
                </div>
              )
              : undefined,
          ].filter(Boolean)
        })}
        {canConfirmTraktLower && pendingTraktLower
          ? (
            <div key="trakt-confirm-lower" className="note" data-note="trakt" data-confirm="trakt-lower">
              <span>
                {movie && pendingTraktLower.targetProgress === 0
                  ? intl.formatMessage({
                      id: 'Marking this movie unwatched on Trakt deletes every recorded play, including rewatches.',
                      defaultMessage: 'Marking this movie unwatched on Trakt deletes every recorded play, including rewatches.',
                    })
                  : intl.formatMessage(
                      { id: 'Lowering progress on Trakt to {target} deletes every recorded play above it, including rewatches.', defaultMessage: 'Lowering progress on Trakt to {target} deletes every recorded play above it, including rewatches.' },
                      { target: pendingTraktLower.targetProgress },
                    )}
              </span>
              <button type="button" onClick={confirmTraktLower}>
                {intl.formatMessage({ id: 'Remove Trakt plays', defaultMessage: 'Remove Trakt plays' })}
              </button>
              <button type="button" onClick={cancelTraktLower}>
                {intl.formatMessage({ id: 'Cancel', defaultMessage: 'Cancel' })}
              </button>
            </div>
          )
          : undefined}
      </div>
      <div className="sr-only" role="status">{announced ? heard(announced) : ''}</div>
    </section>
  )
}

export default TrackingCompact
