import type { RouteParams } from '../path'
import type { ChapterRow } from '../home/units'

import { ArrowLeft, RotateCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useSubscription } from 'urql'
import { Link, Redirect, useLocation, useParams, useSearch } from 'wouter'

import { readChapter } from '../../worker'
import { MediaDescriptionContentType } from '../../generated/graphql'
import { ReaderHeader } from '../../components/header'
import { PHONE, stepOf } from '../../components/reader/strip'
import { asksReading } from '../../site'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { READING_SITES } from '../../sources/reading/sites'
import { mangaPlusTitle, MANGA_PLUS } from '../../sources/reading/manga-plus'
import { firstPermissions } from '../../tracking/permission-batch'
import { useSetting } from '../../utils/use-setting'
import { useMediaQuery } from '../../utils/use-media-query'
import { useDocumentTitle } from '../../utils/use-document-title'
import { useDisplayTitle } from '../../utils/use-title-preference'
import { decodeRouteUri, routeMediaUri } from '../../utils/uri'
import { chapterName, useBookChapter, useChapterList } from '../home/chapters'
import { GET_MEDIA_DETAILS, useAskedAddress, useTracking } from '../home/media-details'
import { currentMedia, notKept } from '../home/modal-media'
import NotFound from '../not-found'
import { getRoutePath, Route } from '../path'
import { cancelReset, keepRow } from '../scroll-reset'
import { readOn, readTarget } from '../title/facts'
import Read, { ADDRESSES, ChaptersButton, PLACE, ReaderFullscreen, Step, style } from './index'
import { ChapterPanel } from './panel'
import { Publisher, publisherChapter } from './publisher'
import { PluginReader } from './plugin-reader'
import { publisherSteps } from './publisher-steps'
import { continueFromIndex } from './naver-index'
import { COUNT_WAIT_MS } from './resolve'

type Index = { uri: string, rows: readonly ChapterRow[] }

const ChapterBar = ({ book, index, steps }: {
  book: string
  index: Index
  steps: NonNullable<ReturnType<typeof publisherSteps>>
}) => {
  const intl = useIntl()
  const [, navigate] = useLocation()
  const phone = useMediaQuery(`(max-width: ${PHONE}px)`)
  const [open, setOpen] = useState(false)
  const tools = useRef<HTMLDivElement>(null)
  const wasOpen = useRef(false)
  // The sheet releases the inert toolbar in passive cleanup.
  useEffect(() => {
    if (!open && wasOpen.current && document.activeElement === document.body) {
      tools.current?.querySelector<HTMLButtonElement>('button.chapters')?.focus({ preventScroll: true })
    }
    wasOpen.current = open
  }, [open])
  const link = (step: typeof steps.next) => step?.platform.uri
    ? getRoutePath(Route.READ, { bookUri: book, chapterUri: step.platform.uri }) : undefined
  const previous = link(steps.previous)
  const next = link(steps.next)
  useEffect(() => {
    const keyed = (event: KeyboardEvent) => {
      if (open) return
      const step = stepOf(event, document.documentElement.dir === 'rtl')
      const target = step === 'next' ? next : step === 'previous' ? previous : undefined
      if (!target) return
      event.preventDefault()
      navigate(target)
    }
    addEventListener('keydown', keyed)
    return () => removeEventListener('keydown', keyed)
  }, [previous, next, open, navigate])

  return (
    <>
      <div className="bar bottom">
        <div>
          {previous && steps.previous && <Step href={previous} target={chapterName(intl, steps.previous.row).label}
            label={intl.formatMessage({ id: 'Previous chapter', defaultMessage: 'Previous chapter' })}
            word={intl.formatMessage({ id: 'Previous', defaultMessage: 'Previous' })}/>}
          <div className="tools" ref={tools}>
            <ChaptersButton open={open} toggle={() => setOpen(!open)}/>
            {!phone && <ReaderFullscreen/>}
          </div>
          {next && steps.next && <Step next href={next} target={chapterName(intl, steps.next.row).label}
            label={intl.formatMessage({ id: 'Next chapter', defaultMessage: 'Next chapter' })}
            word={intl.formatMessage({ id: 'Next', defaultMessage: 'Next' })}/>}
        </div>
      </div>
      {open && <ChapterPanel book={book} rows={index.rows} current={index.uri} modal={phone} onClose={() => setOpen(false)}/>}
    </>
  )
}

/**
 * A book in stub's reader with no chapter named, at `/read/<book>`: the reading page's waiting box until `resolveBook`
 * names the chapter, whose address then takes this one's place, so Back leaves to where the viewer came from. One opened
 * at its end has the strip's end kept on the history entry first, so the reading page opens it there. With no chapter to
 * name, try the official viewer in the reading page. An address the worker keeps no
 * book at, or that names none, is found nowhere, as the book's page says (`notKept`).
 */
const Book = ({ retry }: { retry: () => void }) => {
  const intl = useIntl()
  const params = useParams<RouteParams['READ']>()
  const selected = params.chapterUri && decodeRouteUri(params.chapterUri)
  const disabled = useSetting(readDisabledSources, watchDisabledSources)
  const [failed, setFailed] = useState(false)
  const [issues, setIssues] = useState<Index & { title: string }>()
  const [, navigate] = useLocation()
  const asked = useAskedAddress(routeMediaUri(params.bookUri), undefined)
  // as the reading page asks them, so its first answer is this one's
  const [{ data, operation }] = useSubscription({
    query: GET_MEDIA_DETAILS,
    variables: { input: { ...asked, details: true }, descriptionInput: { type: MediaDescriptionContentType.Html }, details: true },
    pause: !asked.uri,
  })
  const book = currentMedia({ data, operation }, asked.uri)
  const bookTitle = useDisplayTitle(book?.titles)?.title
  const name = book?.titles.at(0)?.title
  useDocumentTitle(bookTitle)
  const tracking = useTracking(book?.uri, book?.categories)
  const { rows, settled, connecting } = useChapterList(asked, tracking?.summary, true)
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), COUNT_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])
  const opened = useBookChapter({ rows, settled, links: book?.streamingLinks, tracking, late })
  useEffect(() => {
    if (selected || !opened) return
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
  const title = mangaPlusTitle(reader?.url)
  const named = rows && readTarget(rows, tracking?.summary).chapter?.platforms[0]?.uri
  const chapter = selected || named
  const publisher = chapter && rows && publisherChapter(chapter, rows, disabled)
  const site = selected && READING_SITES.find(item => selected.startsWith(item.origin + ':') && !disabled.includes(item.origin))
  const address = site && ADDRESSES[site.family]?.(selected!.slice(site.origin.length + 1))
  const framed = site && address && { url: address, name: site.name }
  const plus = title && (!selected || selected.startsWith(`mangaplus:${title}-`)) && !disabled.includes('anilist') && !disabled.includes('mangaplus')
    ? { url: `${MANGA_PLUS}/titles/${title}`, title, selected, name: 'MANGA Plus' }
    : undefined
  const publication = framed || publisher || plus
  const retryChapter = () => {
    if (!plus || publication !== plus || !firstPermissions.deferred('mangaplus')) return retry()
    void firstPermissions.retry('mangaplus', 'cloud').then(allowed => { if (allowed) retry() })
  }
  const plugin = selected && rows?.flatMap(row => row.platforms).find(item => item.uri === selected)?.reader
  const provider = plugin || publication
  const resolved = selected ? Boolean(provider || (settled && (!connecting || late))) : opened === null
  const index = plus && publication === plus ? (issues?.title === title ? issues : undefined)
    : chapter && rows ? { uri: chapter, rows } : undefined
  const steps = resolved && provider && !failed && index && publisherSteps(index.rows, index.uri)

  return (
    <div css={style} className={steps ? 'publisher-reader' : undefined}>
      <ReaderHeader>
        <h1>
          <span className="chapter">
            {steps && <span className="number">{chapterName(intl, steps.row).label}</span>}
            {provider && <span dir="auto">{provider.name}</span>}
          </span>
          {
            // named by the book's title alone, so drawn once that is known
            bookTitle
              ? (
                <Link className="book" href={getRoutePath(Route.TITLE, { uri: params.bookUri, name })}>
                  <ArrowLeft size={24} aria-hidden="true"/><span>{bookTitle}</span>
                </Link>
              )
              : undefined
          }
        </h1>
      </ReaderHeader>
      {
        !resolved ? <div className="waiting" aria-busy="true"/>
          : plugin && selected && !failed
            ? <PluginReader key={plugin.pluginUri} reader={plugin} uri={selected} failed={() => setFailed(true)}/>
          : publication && !failed
            ? <Publisher key={publication.url} publication={publication} summary={tracking?.summary} onIssue={setIssues} failed={() => setFailed(true)}/>
            : (
              <div className="line" role="alert">
                <p>{intl.formatMessage({ id: 'Could not load this chapter', defaultMessage: 'Could not load this chapter' })}</p>
                <div>
                  <button type="button" className="button primary" onClick={retryChapter}><RotateCw size={18} aria-hidden="true"/>{intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}</button>
                  {bookTitle && <Link className="button" href={getRoutePath(Route.TITLE, { uri: params.bookUri, name })}>
                    {intl.formatMessage({ id: 'More details', defaultMessage: 'More details' })}
                  </Link>}
                </div>
              </div>
            )
      }
      {index && steps && <ChapterBar key={index.uri} book={params.bookUri} index={index} steps={steps}/>}
    </div>
  )
}

/** A book's own reader address where the site asks the reading platforms; elsewhere, the book's own page in its place. */
const ReadBook = () => {
  const { bookUri, chapterUri } = useParams<RouteParams['READ']>()
  // Retry draws the address afresh, which asks the book's chapters and its count anew
  const [tries, setTries] = useState(0)
  const publisher = new URLSearchParams(useSearch()).get('viewer') === 'publisher'
  const chapter = decodeRouteUri(chapterUri)
  if (chapter && !publisher && READING_SITES.some(site => site.reads && chapter.startsWith(site.origin + ':'))) return <Read/>
  return asksReading()
    ? <Book key={`${bookUri}/${chapterUri ?? ''}/${tries}`} retry={() => setTries(tries => tries + 1)}/>
    : <Redirect to={getRoutePath(Route.TITLE, { uri: bookUri })} replace/>
}

export default ReadBook
