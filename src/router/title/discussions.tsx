import type { DiscussionReader, DiscussionTarget, Topic } from '../../sources/anilist/discussions'

import { css } from '@emotion/react'
import { ChevronDown, ExternalLink, MessageCircle } from 'lucide-react'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { CommentList, useCommentFeed } from '../../components/comments'
import { discussionFeed, discussionReader, discussionTarget, stripSpoilerMarkers, topics } from '../../sources/anilist/discussions'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { useSetting } from '../../utils/use-setting'

const style = css`
  font-size: 1.4rem;
  overflow-wrap: anywhere;

  .action, .row a, .count {
    display: inline-flex;
    align-items: center;
    gap: 0.8rem;
    min-height: 4.4rem;
    color: inherit;
  }

  .action {
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    font-weight: 600;
    text-align: start;
    cursor: pointer;
    scroll-margin-block: 9rem;
  }

  .action:hover, .row a:hover { text-decoration: underline; color: var(--stub-text, #fff); }
  :is(.action, .row a, .opening, .topics):focus-visible { outline: 2px solid var(--stub-text, #fff); outline-offset: 2px; }
  .action[aria-expanded='true'] > svg { rotate: 180deg; }
  .action > svg { flex: none; }

  .topics {
    display: grid;
    gap: 0.6rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .topics > li {
    padding-inline: 1.2rem 0.4rem;
    border-radius: 0.6rem;
    background: var(--stub-control, rgba(255, 255, 255, 0.05));
  }

  .row { display: flex; align-items: center; gap: 0.8rem; }
  .row > .action { flex: 1; min-width: 0; padding-block: 0.7rem; }
  .row a { justify-content: center; width: 4.4rem; }
  .row a, .count { flex: none; color: var(--stub-muted, rgba(255, 255, 255, 0.7)); }
  .reading { padding-block: 0.8rem 1.6rem; padding-inline-end: 0.8rem; }
  .opening { margin: 0 0 2rem; max-width: 75ch; line-height: 1.5; white-space: pre-wrap; }
  .status:not(:empty) { margin-block: 1rem; }
`

const Reading = ({ reader, thread }: { reader: DiscussionReader, thread: number }) => {
  const intl = useIntl()
  const [body, setBody] = useState('')
  const [revealed, reveal] = useState(false)
  const opening = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    if (revealed) opening.current?.focus({ preventScroll: true })
  }, [revealed])
  const feed = useMemo(() => discussionFeed(reader, thread, setBody), [reader, thread])
  const state = useCommentFeed(feed, true)
  return (
    <div className="reading">
      {body && (body.includes('~!') && !revealed
        ? <button type="button" className="action" onClick={() => reveal(true)}>{intl.formatMessage({ id: 'Spoiler', defaultMessage: 'Spoiler' })}</button>
        : <p ref={opening} tabIndex={-1} dir="auto" className="opening">{stripSpoilerMarkers(body)}</p>)}
      <CommentList state={state}/>
    </div>
  )
}

const Thread = ({ reader, topic: { id, title, replies }, open, toggle }: {
  reader: DiscussionReader, topic: Topic, open: boolean, toggle: () => void,
}) => {
  const intl = useIntl()
  const key = useId()
  const label = title.includes('~!') && !open ? intl.formatMessage({ id: 'Spoiler', defaultMessage: 'Spoiler' }) : stripSpoilerMarkers(title)
  return (
    <li>
      <div className="row">
        <button type="button" className="action" aria-expanded={open} aria-controls={key} onClick={toggle}>
          <ChevronDown size={16} aria-hidden="true"/><bdi id={key + '-label'}>{label}</bdi>
        </button>
        <span className="count"><MessageCircle size={15} aria-label={intl.formatMessage({ id: 'Replies', defaultMessage: 'Replies' })}/>{replies}</span>
        <a href={`https://anilist.co/forum/thread/${id}`} rel="noopener noreferrer" target="_blank" aria-describedby={key + '-label'}
          aria-label={intl.formatMessage({ id: 'Open {host}', defaultMessage: 'Open {host}' }, { host: 'AniList' })}>
          <ExternalLink size={16} aria-hidden="true"/>
        </a>
      </div>
      <div hidden={!open} id={key}>{open && <Reading reader={reader} thread={id}/>}</div>
    </li>
  )
}

type Listing = { rows: Topic[], next?: number, status: 'loading' | 'ready' | 'failed' }

const Threads = ({ target, onConflict }: { target: DiscussionTarget, onConflict: () => void }) => {
  const intl = useIntl()
  const reader = useMemo(() => discussionReader(target.media), [target.media])
  useLayoutEffect(() => {
    let current = true
    void reader.check(target.check).then(matches => {
      if (current && !matches) onConflict()
    })
    return () => { current = false }
  }, [reader, target.check])
  const [open, select] = useState<number>()
  const [listing, setListing] = useState<Listing>({ rows: [], next: 1, status: 'loading' })
  const { rows, status, next } = listing
  const list = useRef<HTMLUListElement>(null)
  const pending = useRef<{ button: HTMLButtonElement, offset: number } | undefined>(undefined)
  useLayoutEffect(() => {
    const before = pending.current
    if (!before || status === 'loading') return
    pending.current = undefined
    if (status === 'failed' || (document.activeElement !== before.button && document.activeElement !== document.body)) return
    const first = list.current?.children[before.offset]?.querySelector('button')
    if (first) first.focus()
    else if (!before.button.isConnected) list.current?.focus({ preventScroll: true })
  }, [listing])
  useLayoutEffect(() => {
    if (status !== 'loading' || !next) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)])
    void topics(reader, next, signal).then(page => {
      if (controller.signal.aborted) return
      const byId = new Map(rows.map(topic => [topic.id, topic]))
      for (const topic of page.rows) byId.set(topic.id, topic)
      setListing({ rows: [...byId.values()], next: page.more ? next + 1 : undefined, status: 'ready' })
    }, () => {
      if (!controller.signal.aborted) setListing({ rows, next, status: 'failed' })
    })
    return () => controller.abort()
  }, [listing, reader])

  return (
    <>
      <ul ref={list} tabIndex={-1} className="topics">
        {rows.map(topic => <Thread key={topic.id} reader={reader} topic={topic} open={open === topic.id}
          toggle={() => select(open === topic.id ? undefined : topic.id)}/>)}
      </ul>
      <div className="status" role="status">
        {status === 'loading' ? intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })
          : status === 'failed' ? intl.formatMessage({ id: '{name} did not answer. Try again.', defaultMessage: '{name} did not answer. Try again.' }, { name: 'AniList' })
            : !rows.length && !next ? intl.formatMessage({ id: 'No discussions yet', defaultMessage: 'No discussions yet' }) : undefined}
      </div>
      {next && (status !== 'loading' || pending.current) && (
        <button className="action" type="button" aria-disabled={status === 'loading'} onClick={event => {
          if (status === 'loading') return
          pending.current = { button: event.currentTarget, offset: rows.length }
          setListing({ ...listing, status: 'loading' })
        }}>
          {status === 'failed' ? intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' }) : intl.formatMessage({ id: 'Load more', defaultMessage: 'Load more' })}
        </button>
      )}
    </>
  )
}

const Forum = ({ target }: { target: DiscussionTarget }) => {
  const intl = useIntl()
  const key = useId()
  const [open, setOpen] = useState(false)
  const [conflict, setConflict] = useState<string>()
  if (target.check && conflict === target.check) return null
  const dismiss = () => {
    setOpen(false)
    setConflict(target.check)
  }
  return (
    <section data-discussions css={style}>
      <h2>
        <button className="action" type="button" aria-controls={key} aria-expanded={open} onClick={() => setOpen(!open)}>
          {intl.formatMessage({ id: 'AniList discussions', defaultMessage: 'AniList discussions' })}
          <ChevronDown size={18} aria-hidden="true"/>
        </button>
      </h2>
      <div id={key} hidden={!open}>{open && <Threads target={target} onConflict={dismiss}/>}</div>
    </section>
  )
}

const Discussions = ({ uri, medium }: { uri: string, medium: 'BOOK' | 'VIDEO' }) => {
  const disabled = useSetting(readDisabledSources, watchDisabledSources)
  const target = discussionTarget(uri, medium, disabled)
  return target ? <Forum key={target.media} target={target}/> : null
}

export default Discussions
