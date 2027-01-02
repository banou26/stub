import type { ListEntryInput, MediaType, Medium } from '../generated/graphql'
import type { DetailAnswer } from '../tracking/entry-details'

import { css } from '@emotion/react'
import { useEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useMutation, useSubscription } from 'urql'

import { wordsOf } from '../i18n'
import { changedFields, draftOf, parseEntryDate } from '../tracking/entry-details'
import { ENTRY_DETAILS } from './entry-details-query'
import { SAVE_LIST_ENTRY } from './media-tracking-query'

type Target = { uri: string, id: string, tracker: string, medium?: Medium, type?: MediaType | null }

const style = css`
  display: grid;
  gap: 1rem;
  min-width: 0;
  font-size: 1.3rem;
  .details-toggle {
    justify-self: start;
    height: auto;
    padding: 0.3rem 0;
    background: none;
    border: none;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 0.35rem;
  }
  form { display: grid; gap: 1rem; min-width: 0; }
  label { display: grid; gap: 0.5rem; min-width: 0; overflow-wrap: anywhere; }
  .dates {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(12rem, 100%), 1fr));
    gap: 1rem;
  }
  input:not([type=checkbox]), textarea {
    width: 100%;
    min-width: 0;
    padding: 0.7rem;
    border: 1px solid var(--stub-edge, #66666c);
    background: var(--stub-background, #101013);
    border-radius: 0.5rem;
    font: inherit;
    color: inherit;
  }
  textarea { resize: vertical; }
  input[aria-invalid=true] { border-color: #ff9292; }
  .choices, .submit { display: flex; flex-wrap: wrap; gap: 0.6rem 1.5rem; }
  .choices label { display: flex; align-items: center; min-height: 3rem; cursor: pointer; }
  input[type=checkbox] { margin: 0; width: 1.6rem; height: 1.6rem; flex-shrink: 0; accent-color: var(--stub-accent, #fff); }
  fieldset { padding: 0; margin: 0; border: 0; min-width: 0; }
  legend { padding: 0; font-weight: 600; }
  .submit { align-items: center; justify-content: flex-end; }
  .submit button[type=submit] { color: var(--stub-on-accent, #17171a); background: var(--stub-accent, white); font-weight: 600; }
  button[aria-disabled=true] { cursor: wait; opacity: 0.65; }
  [role=alert] { color: var(--stub-error, #ffacac); overflow-wrap: anywhere; }
  :focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
`

const Fields = ({ target, answer, close }: { target: Target, answer: DetailAnswer, close: (saved: boolean) => void }) => {
  const intl = useIntl()
  const { uri, id, tracker, medium, type } = target
  const entry = answer.entry!
  const [original, setOriginal] = useState(() => draftOf(entry))
  const [draft, setDraft] = useState(original)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submitButton = useRef<HTMLButtonElement>(null)
  const [, save] = useMutation(SAVE_LIST_ENTRY)
  const changes = changedFields(original, draft)
  const patch = (fields: Partial<typeof draft>) => {
    setDraft(before => ({ ...before, ...fields }))
    setError('')
  }
  const current = useRef(true)
  useEffect(() => () => { current.current = false }, [])
  const send = async (fields: ListEntryInput) => {
    const result = await save({ input: {
      uri, trackers: [tracker], editId: id, entry: fields, ...medium && { medium, type },
      ...tracker === 'stub' && { stubDevice: answer.stubDevice },
      ...fields.customLists && { previousLists: original.customLists },
    } })
    const outcome = result.data?.saveListEntry.find(item => item.tracker === tracker)
    if (!result.error && (outcome?.outcome === 'SAVED' || outcome?.outcome === 'QUEUED')) return true
    if (current.current) setError(outcome?.error ? wordsOf(outcome.error) : intl.formatMessage({ id: 'Did not save', defaultMessage: 'Did not save' }))
    return false
  }
  const submit = async () => {
    if (busy || !changes || !Object.keys(changes).length) return
    submitButton.current?.focus({ preventScroll: true })
    setBusy(true)
    setError('')
    try {
      const { favorite, ...fields } = changes
      if (Object.keys(fields).length) {
        if (!await send(fields) || !current.current) return
        // A favorite is a separate operation. A retry should never repeat a saved entry edit.
        setOriginal({ ...draft, favorite: original.favorite })
      }
      if (favorite != null && !await send({ favorite })) return
      if (current.current) close(true)
    } catch {
      if (current.current) setError(intl.formatMessage({ id: 'Did not save', defaultMessage: 'Did not save' }))
    } finally {
      if (current.current) setBusy(false)
    }
  }
  const date = (field: 'startedAt' | 'completedAt', label: string) => (
    <label>
      {label}
      <input type="text" dir="ltr" autoComplete="off" value={draft[field]} disabled={busy} maxLength={10}
        placeholder={intl.formatMessage({ id: 'YYYY-MM-DD', defaultMessage: 'YYYY-MM-DD' })}
        aria-invalid={parseEntryDate(draft[field]) === undefined}
        onInput={event => patch({ [field]: event.currentTarget.value })}/>
    </label>
  )
  const flag = (field: 'isPrivate' | 'favorite', label: string) => draft[field] != null && (
    <label>
      <input type="checkbox" checked={draft[field]} disabled={busy} onChange={event => patch({ [field]: event.currentTarget.checked })}/>
      {label}
    </label>
  )
  return (
    <form autoComplete="off" aria-busy={busy} onSubmit={event => { event.preventDefault(); event.stopPropagation(); void submit() }}>
      <div className="dates">
        {date('startedAt', intl.formatMessage({ id: 'Start date', defaultMessage: 'Start date' }))}
        {date('completedAt', intl.formatMessage({ id: 'End date', defaultMessage: 'End date' }))}
        <label>
          {medium === 'BOOK' ? intl.formatMessage({ id: 'Rereads', defaultMessage: 'Rereads' }) : intl.formatMessage({ id: 'Rewatches', defaultMessage: 'Rewatches' })}
          <input type="number" min="0" max={tracker === 'anilist' ? 1000 : 2_147_483_647} step="1" required
            value={draft.rewatchCount} disabled={busy} onInput={event => patch({ rewatchCount: event.currentTarget.value })}/>
        </label>
      </div>
      {draft.notes != null && <label>
        {intl.formatMessage({ id: 'Notes', defaultMessage: 'Notes' })}
        <textarea rows={3} maxLength={6000} value={draft.notes} disabled={busy} onInput={event => patch({ notes: event.currentTarget.value })}/>
      </label>}
      {draft.customLists && !!entry.availableLists?.length && <fieldset>
        <legend>{intl.formatMessage({ id: 'Custom lists', defaultMessage: 'Custom lists' })}</legend>
        <div className="choices">
          {entry.availableLists.map(name => <label key={name}>
            <input type="checkbox" checked={draft.customLists!.includes(name)} disabled={busy} onChange={event =>
              patch({ customLists: event.currentTarget.checked ? [...draft.customLists!, name] : draft.customLists!.filter(list => list !== name) })}/>
            <bdi>{name}</bdi>
          </label>)}
        </div>
      </fieldset>}
      {(draft.isPrivate != null || draft.favorite != null) && <div className="choices">
        {flag('isPrivate', intl.formatMessage({ id: 'Private', defaultMessage: 'Private' }))}
        {flag('favorite', intl.formatMessage({ id: 'Favorite', defaultMessage: 'Favorite' }))}
      </div>}
      {error && <span role="alert">{error}</span>}
      <div className="submit">
        <button type="button" disabled={busy} onClick={() => close(false)}>{intl.formatMessage({ id: 'Cancel', defaultMessage: 'Cancel' })}</button>
        <button ref={submitButton} type="submit" aria-disabled={busy} disabled={!busy && (!changes || !Object.keys(changes).length)}>{intl.formatMessage({ id: 'Save', defaultMessage: 'Save' })}</button>
      </div>
    </form>
  )
}

const Details = ({ target, close }: { target: Target, close: (saved: boolean) => void }) => {
  const intl = useIntl()
  const { uri, id, tracker, medium } = target
  const [{ data, error }, retry] = useSubscription({ query: ENTRY_DETAILS, variables: { input: { uri, medium, trackers: [tracker], details: true } } })
  const answer = data?.tracking?.answers[0]
  if (!error && (!data || answer?.state === 'LOADING')) return <span role="status">{intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })}</span>
  if (error || answer?.state !== 'LISTED' || !answer.tracker.canWrite || answer.tracker.id !== tracker
    || answer.entry?._id !== id || answer.entry.tracker !== tracker || (tracker === 'stub' && !answer.stubDevice)) {
    return <>
      <span role="alert">{answer?.error ? wordsOf(answer.error) : intl.formatMessage({ id: 'Could not read the list on {name}', defaultMessage: 'Could not read the list on {name}' }, { name: answer?.tracker.name ?? tracker })}</span>
      <button type="button" onClick={() => retry({ requestPolicy: 'network-only' })}>{intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}</button>
    </>
  }
  return <Fields key={answer.stubDevice ?? id} target={target} answer={answer} close={close}/>
}

const EntryEditor = (target: Target) => {
  const intl = useIntl()
  const button = useRef<HTMLButtonElement>(null)
  // A title acquires more catalogue IDs as sources answer. Keep the edit on the one that opened it.
  const [open, setOpen] = useState<Target>()
  const [saved, setSaved] = useState(false)
  const close = (success: boolean) => {
    setOpen(undefined)
    setSaved(success)
    button.current?.focus({ preventScroll: true })
  }
  return (
    <div css={style} data-entry-edit={open ? '' : undefined}>
      <button type="button" className="details-toggle" ref={button} aria-expanded={!!open} onClick={() => {
        button.current?.focus({ preventScroll: true })
        setSaved(false)
        setOpen(open ? undefined : target)
      }}>{intl.formatMessage({ id: 'Edit details', defaultMessage: 'Edit details' })}</button>
      {open && <Details target={open} close={close}/>}
      {saved && <span role="status">{intl.formatMessage({ id: 'Saved', defaultMessage: 'Saved' })}</span>}
    </div>
  )
}

export default EntryEditor
