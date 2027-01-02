import type { ComponentChildren } from 'preact'
import type { WatchTarget } from '../../comments/watch'

import { css } from '@emotion/react'
import { ChevronDown } from 'lucide-react'
import { useId, useMemo, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { watchComments } from '../../comments/watch'
import { CommentList, useCommentFeed } from '../../components/comments'
import { identify } from '../../tracking/identity'
import { browserFetch } from '../../worker/browser-fetch'

const tabs = css`
  display: flex;
  flex-wrap: wrap;
  gap: 0 2.4rem;
  margin-block-end: 1.6rem;
  box-shadow: inset 0 -1px rgba(255, 255, 255, 0.12);

  & > h2 {
    min-width: 0;
    margin: 0;
  }

  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.8rem;
    min-height: 4.4rem;
    max-width: 100%;
    padding: 0.4rem 0.2rem;
    border: none;
    border-block-end: 2px solid transparent;
    background: none;
    color: var(--stub-muted, rgba(255, 255, 255, 0.7));
    font: inherit;
    font-size: 2rem;
    font-weight: 700;
    overflow-wrap: anywhere;
    cursor: pointer;

    &:hover, &[aria-expanded] { color: var(--stub-text, #fff); }
    &[aria-selected='true'] { border-block-end-color: var(--stub-text, #fff); color: var(--stub-text, #fff); }
    &:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
    &[aria-expanded='true'] > svg { rotate: 180deg; }
  }
`

/**
 * One visit belongs to the current title and episode. The first press starts the feed. Switching back to
 * Episodes keeps its page and spoiler choices until the target or the enabled sources change.
 */
export function useWatchComments({ uri, film, episode }: WatchTarget, disabled: readonly string[]) {
  const candidate = useMemo(() => {
    const feed = watchComments({ uri, film, episode }, browserFetch, disabled)
    // A merged URI can grow during playback. Keep the same cursors for unrelated handles, but recheck
    // a new catalogue id before showing a discussion that could belong to a different run.
    const identity = identify(uri)
    const verify = identity.kind === 'catalogue' && !disabled.includes('offline') ? identity.ids : []
    return { feed, key: JSON.stringify([feed.sources.map(source => source.uri), verify]) }
  }, [uri, film, episode, disabled])
  const { feed, visit } = useMemo(() => ({ feed: candidate.feed, visit: Symbol() }), [candidate.key])
  const [opened, setOpened] = useState<{ visit: symbol, visible: boolean }>()
  const state = useCommentFeed(feed, opened?.visit === visit)
  return {
    state,
    open: state.active && !!opened?.visible,
    show: (visible: boolean) => {
      if (state.available && (visible || state.active)) setOpened({ visit, visible })
    },
  }
}

type Props = { comments: ReturnType<typeof useWatchComments>, children?: ComponentChildren }

/** The film has no episode list. Its one disclosure opens and closes in that column, leaving sources alone. */
export const FilmComments = ({ comments: { state, open, show } }: Props) => {
  const intl = useIntl()
  const id = useId()
  if (!state.available) return null
  return (
    <section>
      <div css={tabs}>
        <button id={id} type="button" aria-expanded={open} aria-controls={id + '-panel'} onClick={() => show(!open)}>
          {intl.formatMessage({ id: 'Comments', defaultMessage: 'Comments' })}
          <ChevronDown size={18} aria-hidden="true"/>
        </button>
      </div>
      <div id={id + '-panel'} role="region" aria-labelledby={id} hidden={!open} data-watch-comments>
        {open && <CommentList state={state}/>}
      </div>
    </section>
  )
}

/** The episode list remains mounted when hidden, preserving the viewer's page. Arrow keys move focus only. */
export const EpisodeTabs = ({ comments: { state, open, show }, children }: Props) => {
  const intl = useIntl()
  const id = useId()
  const episodes = intl.formatMessage({ id: 'Episodes', defaultMessage: 'Episodes' })
  const comments = intl.formatMessage({ id: 'Comments', defaultMessage: 'Comments' })
  const listId = id + '-episodes'
  const commentsId = id + '-comments'
  const listTab = useRef<HTMLButtonElement>(null)
  const commentsTab = useRef<HTMLButtonElement>(null)
  const move = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    // With two tabs, either arrow wraps to the other one in both directions of text.
    const target = event.key === 'Home' ? listTab : event.key === 'End' ? commentsTab
      : event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? event.currentTarget === listTab.current ? commentsTab : listTab : undefined
    if (!target) return
    event.preventDefault()
    target.current?.focus()
  }
  return (
    <section data-episodes>
      {state.available ? (
        <div css={tabs} role="tablist" aria-label={intl.formatList([episodes, comments])}>
          <h2 role="presentation">
            <button type="button" role="tab" id={listId} ref={listTab} onKeyDown={move} tabIndex={open ? -1 : 0} aria-selected={!open}
              aria-controls={listId + '-panel'} onClick={() => show(false)}>{episodes}</button>
          </h2>
          <button type="button" role="tab" id={commentsId} ref={commentsTab} onKeyDown={move} tabIndex={open ? 0 : -1} aria-selected={open}
            aria-controls={commentsId + '-panel'} onClick={() => show(true)}>{comments}</button>
        </div>
      ) : <h2>{episodes}</h2>}
      <div id={listId + '-panel'} role={state.available ? 'tabpanel' : undefined}
        aria-labelledby={state.available ? listId : undefined} hidden={open}>
        {children}
      </div>
      {state.available && (
        <div id={commentsId + '-panel'} role="tabpanel" aria-labelledby={commentsId} tabIndex={0} hidden={!open} data-watch-comments>
          {open && <CommentList state={state}/>}
        </div>
      )}
    </section>
  )
}
