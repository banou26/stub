import type { CommentSource, ReaderComment } from '../../comments'
import type { useReaderComments } from './use-reader-comments'

import { EyeOff, MessageCircle, RotateCw, ThumbsDown, ThumbsUp } from 'lucide-react'
import { memo } from 'preact/compat'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { READING_SITES } from '../../sources/reading/sites'
import { releaseDateDisplay } from '../../utils/release-date'
import { style } from './style'

export { useCommentFeed, useReaderComments } from './use-reader-comments'

type State = ReturnType<typeof useReaderComments>
type Row = { comment: ReaderComment, session: State['session'] }

const edition = (source: CommentSource) => {
  if (source.origin === 'anilist') return 'AniList'
  if (source.origin === 'trakt') return 'Trakt'
  const site = READING_SITES.find(site => site.origin === source.origin)
  return [site?.name ?? source.origin, source.language.toUpperCase()].join(' ')
}

const initials = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : undefined
const initial = (name: string) => (initials?.segment(name).containing(0)?.segment ?? name.match(/^./u)?.[0] ?? '?').toUpperCase()

const Time = ({ at }: { at: number }) => {
  const intl = useIntl()
  const date = new Date(at)
  if (!Number.isFinite(date.getTime())) return null
  const instant = date.toISOString()
  const seconds = Math.max(0, (Date.now() - at) / 1000)
  const label = seconds < 3600 ? intl.formatRelativeTime(-Math.floor(seconds / 60), 'minute', { numeric: 'auto' })
    : seconds < 86400 ? intl.formatRelativeTime(-Math.floor(seconds / 3600), 'hour', { numeric: 'auto' })
      : releaseDateDisplay(instant, { locale: intl.locale })
  return <time dateTime={instant}>{label}</time>
}

const Face = ({ comment: { avatar, name } }: Pick<Row, 'comment'>) => {
  const [failed, setFailed] = useState<string>()
  return (
    <span className="face" aria-hidden="true">
      {avatar && avatar !== failed
        ? <img referrerPolicy="no-referrer" src={avatar} alt="" loading="lazy" onError={() => setFailed(avatar)}/>
        : initial(name.trim().normalize('NFC'))}
    </span>
  )
}

/** A narrow panel can turn a short comment into a long one. Measure again after a resize or font change. */
const Words = ({ comment, session }: Row) => {
  const intl = useIntl()
  const [whole, setWhole] = useState(session.expanded.has(comment.key))
  const [long, setLong] = useState(false)
  const text = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const node = text.current
    if (!node || whole) return
    const measure = () => setLong(node.scrollHeight > node.clientHeight + 1)
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    document.fonts?.addEventListener('loadingdone', measure)
    measure()
    return () => {
      observer.disconnect()
      document.fonts?.removeEventListener('loadingdone', measure)
    }
  }, [whole, comment.text])
  return (
    <>
      <p ref={text} dir="auto" className={whole ? 'words' : 'words cut'}>{comment.text}</p>
      {(long || whole) && (
        <button type="button" className="expand" aria-expanded={whole} onClick={event => {
          if (whole) {
            session.expanded.delete(comment.key)
            const button = event.currentTarget
            requestAnimationFrame(() => {
              if (button.isConnected) button.scrollIntoView({ block: 'nearest', behavior: 'instant' })
            })
          } else session.expanded.add(comment.key)
          setWhole(!whole)
        }}>
          {whole ? intl.formatMessage({ id: 'Show less', defaultMessage: 'Show less' }) : intl.formatMessage({ id: 'Read more', defaultMessage: 'Read more' })}
        </button>
      )}
    </>
  )
}

const Comment = ({ comment, session }: Row) => {
  const intl = useIntl()
  // Overlapping pages can replace the same comment with an edited spoiler.
  const [revealed, setRevealed] = useState(session.revealed.get(comment.key))
  const hidden = comment.spoiler && revealed !== comment.text
  const pressed = useRef(false)
  const body = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (pressed.current) body.current?.focus({ preventScroll: true })
    pressed.current = false
  }, [hidden])
  return (
    <li className="comment" tabIndex={-1}>
      <Face comment={comment}/>
      <div className="entry">
        <div className="byline">
          <bdi>{comment.name}</bdi>
          {comment.at !== undefined && <Time at={comment.at}/>}
          <bdi dir="ltr" className="edition">{edition(comment.source)}</bdi>
        </div>
        {hidden ? (
          <button type="button" className="spoiler" onClick={() => {
            session.revealed.set(comment.key, comment.text)
            pressed.current = true
            setRevealed(comment.text)
          }}>
            <EyeOff size={16} aria-hidden="true"/>{intl.formatMessage({ id: 'Spoiler', defaultMessage: 'Spoiler' })}
          </button>
        ) : (
          <div ref={body} tabIndex={-1} className="content">
            {comment.text && <Words comment={comment} session={session}/>}
            {comment.attachment && (
              <span className="attachment">{comment.attachment === 'gif'
                ? intl.formatMessage({ id: 'GIF', defaultMessage: 'GIF' })
                : intl.formatMessage({ id: 'Sticker', defaultMessage: 'Sticker' })}</span>
            )}
            <div className="counts">
              <span><ThumbsUp size={15} aria-hidden="true"/>{intl.formatNumber(comment.likes)}<span className="unseen">{intl.formatMessage({ id: 'Likes', defaultMessage: 'Likes' })}</span></span>
              {(comment.source.origin === 'webtoon' || comment.source.origin === 'naver') && <span><ThumbsDown size={15} aria-hidden="true"/>{intl.formatNumber(comment.dislikes)}<span className="unseen">{intl.formatMessage({ id: 'Dislikes', defaultMessage: 'Dislikes' })}</span></span>}
              {comment.replies > 0 && <span><MessageCircle size={15} aria-hidden="true"/>{intl.formatNumber(comment.replies)}<span className="unseen">{intl.formatMessage({ id: 'Replies', defaultMessage: 'Replies' })}</span></span>}
            </div>
          </div>
        )}
      </div>
    </li>
  )
}

/** One newest-first list for the enabled sources of a chapter, episode or film. */
export const CommentList = memo(({ state }: { state: State }) => {
  const intl = useIntl()
  const { page, session, loading, active, available } = state
  const list = useRef<HTMLDivElement>(null)
  const pending = useRef<{ keys: Set<string>, button: HTMLButtonElement } | undefined>(undefined)
  useLayoutEffect(() => { pending.current = undefined }, [session])
  useLayoutEffect(() => {
    const before = pending.current
    if (!before || loading) return
    pending.current = undefined
    if (!page || !list.current || (document.activeElement !== before.button && document.activeElement !== document.body)) return
    const first = page.comments.findIndex(comment => !before.keys.has(comment.key))
    if (first >= 0) list.current.querySelectorAll<HTMLElement>('.comment')[first]?.focus()
    else if (!before.button.isConnected) list.current.focus({ preventScroll: true })
  }, [page, loading])
  if (!active || !available) return null
  const rows = page?.comments ?? []
  const failed = page?.failed ?? []
  const ask = (action: 'more' | 'retry', button: HTMLButtonElement) => {
    if (loading) return
    pending.current = { keys: new Set(rows.map(row => row.key)), button }
    void session.request(action)
  }
  return (
    <div ref={list} css={style} data-comments tabIndex={-1}>
      {rows.length > 0 && (
        <ol>
          {rows.map(comment => <Comment key={comment.key} comment={comment} session={session}/>)}
        </ol>
      )}
      <div className="feedback" role="status">
        {loading || !page ? intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })
          : failed.length ? rows.length
            ? intl.formatMessage({ id: '{name} did not answer. Try again.', defaultMessage: '{name} did not answer. Try again.' }, { name: intl.formatList(failed.map(edition)) })
            : intl.formatMessage({ id: 'Could not load comments', defaultMessage: 'Could not load comments' })
            : !rows.length && !page.more ? intl.formatMessage({ id: 'No comments yet', defaultMessage: 'No comments yet' }) : undefined}
      </div>
      {failed.length > 0 && (
        <button type="button" className="retry" aria-disabled={loading} onClick={event => ask('retry', event.currentTarget)}>
          <RotateCw size={18} aria-hidden="true"/>{intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}
        </button>
      )}
      {page?.more && (
        <button type="button" className="more" aria-disabled={loading} onClick={event => ask('more', event.currentTarget)}>
          {intl.formatMessage({ id: 'Load more', defaultMessage: 'Load more' })}
        </button>
      )}
    </div>
  )
})
