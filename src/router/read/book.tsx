import type { RouteParams } from '../path'

import { ArrowLeft, ExternalLink, RotateCw } from 'lucide-react'
import { useEffect, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useSubscription } from 'urql'
import { Link, Redirect, useLocation, useParams } from 'wouter'

import { readChapter } from '../../worker'
import { MediaDescriptionContentType } from '../../generated/graphql'
import { ReaderHeader } from '../../components/header'
import { asksReading } from '../../site'
import { safeHttpUrl } from '../../utils/url'
import { useDocumentTitle } from '../../utils/use-document-title'
import { routeMediaUri } from '../../utils/uri'
import { useBookChapter, useChapterList } from '../home/chapters'
import { GET_MEDIA_DETAILS, useAskedAddress, useTracking } from '../home/media-details'
import { currentMedia, notKept } from '../home/modal-media'
import NotFound from '../not-found'
import { getRoutePath, Route } from '../path'
import { cancelReset, keepRow } from '../scroll-reset'
import { readOn } from '../title/facts'
import { PLACE, style } from './index'
import { continueFromIndex } from './naver-index'
import { COUNT_WAIT_MS } from './resolve'

/**
 * A book in stub's reader with no chapter named, at `/read/<book>`: the reading page's waiting box until `resolveBook`
 * names the chapter, whose address then takes this one's place, so Back leaves to where the viewer came from. One opened
 * at its end has the strip's end kept on the history entry first, so the reading page opens it there. With no chapter to
 * name, the reading page's failed line: `retry` and Read on the book's official reader. An address the worker keeps no
 * book at, or that names none, is found nowhere, as the book's page says (`notKept`).
 */
const Book = ({ retry }: { retry: () => void }) => {
  const intl = useIntl()
  const params = useParams<RouteParams['READ_BOOK']>()
  const [, navigate] = useLocation()
  const asked = useAskedAddress(routeMediaUri(params.bookUri), undefined)
  // as the reading page asks them, so its first answer is this one's
  const [{ data, operation }] = useSubscription({
    query: GET_MEDIA_DETAILS,
    variables: { input: { ...asked, details: true }, descriptionInput: { type: MediaDescriptionContentType.Html }, details: true },
    pause: !asked.uri,
  })
  const book = currentMedia({ data, operation }, asked.uri)
  const bookTitle = book?.titles.at(0)?.title
  useDocumentTitle(bookTitle)
  const tracking = useTracking(book?.uri, book?.categories)
  const { rows, settled } = useChapterList(asked, tracking?.summary, true)
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), COUNT_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])
  const opened = useBookChapter({ rows, settled, links: book?.streamingLinks, tracking, late })
  useEffect(() => {
    if (!opened) return
    const go = (uri: string, end: boolean) => {
      if (end) keepRow(PLACE, 1)
      navigate(getRoutePath(Route.READ, { bookUri: params.bookUri, chapterUri: uri }), { replace: true })
      // The strip opens at the end we kept. A scroll reset on the new address would undo it.
      if (end) cancelReset()
    }
    const { lookup } = opened
    if (!lookup || !rows) return go(opened.uri, opened.end)

    // A page we cannot read, or one whose index disagrees with the book, must not strand Continue.
    let left = false
    const finish = (uri?: string) => {
      if (left) return
      left = true
      clearTimeout(timer)
      if (uri) go(uri, false)
      else go(opened.uri, opened.end)
    }
    const timer = setTimeout(() => finish(), COUNT_WAIT_MS)
    void readChapter(lookup.uri).then(answer => {
      const list = answer.kind === 'pictures' && answer.list
      finish(list ? continueFromIndex(rows, list, lookup.after) : undefined)
    }, () => finish())
    return () => {
      left = true
      clearTimeout(timer)
    }
  }, [opened?.uri, opened?.end, opened?.lookup?.uri, opened?.lookup?.after])

  if (notKept({ data, operation }, asked.uri)) return <NotFound/>

  const reader = book && readOn(book.streamingLinks ?? [], intl.locale).reader
  const out = safeHttpUrl(reader?.url)
  return (
    <div css={style}>
      <ReaderHeader>
        <h1>
          <span className="chapter"/>
          {
            // named by the book's title alone, so drawn once that is known
            bookTitle
              ? (
                <Link className="book" href={getRoutePath(Route.TITLE, { uri: params.bookUri, name: bookTitle })}>
                  <ArrowLeft size={24} aria-hidden="true"/><span>{bookTitle}</span>
                </Link>
              )
              : undefined
          }
        </h1>
      </ReaderHeader>
      {
        opened === null
          ? (
            <div className="line" role="alert">
              <p>{intl.formatMessage({ id: 'Could not load this chapter', defaultMessage: 'Could not load this chapter' })}</p>
              <div>
                <button type="button" className="button primary" onClick={retry}><RotateCw size={18} aria-hidden="true"/>{intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}</button>
                {
                  out
                    ? <a className="button out" href={out} target="_blank" rel="noreferrer"><ExternalLink size={18} aria-hidden="true"/>{intl.formatMessage({ id: 'Read on {name}', defaultMessage: 'Read on {name}' }, { name: reader!.site })}</a>
                    : undefined
                }
              </div>
            </div>
          )
          : <div className="waiting" aria-busy="true"/>
      }
    </div>
  )
}

/** A book's own reader address where the site asks the reading platforms; elsewhere, the book's own page in its place. */
const ReadBook = () => {
  const { bookUri } = useParams<RouteParams['READ_BOOK']>()
  // Retry draws the address afresh, which asks the book's chapters and its count anew
  const [tries, setTries] = useState(0)
  return asksReading()
    ? <Book key={tries} retry={() => setTries(tries => tries + 1)}/>
    : <Redirect to={getRoutePath(Route.TITLE, { uri: bookUri })} replace/>
}

export default ReadBook
