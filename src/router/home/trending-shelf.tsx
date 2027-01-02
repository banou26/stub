import type { GetReleasingMediaPageSubscription } from '../../generated/graphql'

import { ChevronLeft, ChevronRight, Info } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useSubscription } from 'urql'
import { Link } from 'wouter'

import { GetMediaDetailsDocument, MediaDescriptionContentType } from '../../generated/graphql'
import { isRightToLeft, joinFacts } from '../../i18n'
import { site } from '../../site'
import { useCatalogueFilter } from '../../utils/adult-titles'
import { loadedSize } from '../../utils/use-cover-url'
import { type ConnectionReading, isSameShow, slowConnection, standsInFor } from '../../utils/theater'
import { preferredTitle } from '../../utils/title-preference'
import { useMediaQuery } from '../../utils/use-media-query'
import { useDisplayTitle, useTitlePreference } from '../../utils/use-title-preference'
import { sourceWebsite } from '../../utils/url'
import { getRoutePath, Route } from '../path'
import { rowLeft, showRow } from '../scroll-reset'
import { genreLabel } from '../search/params'
import { currentMedia } from './modal-media'
import { categories } from './preview-facts'
import RowTitle from './row-title'
import { artUrls, fillsFrame, fittingArt, type FeaturedCard, type FrameSize } from './trending-art'
import TrendingListAction from './trending-list-action'
import { GLIDE_MS, glide, positionPanels } from './trending-motion'
import { trendingStyle } from './trending-style'

type Cards = GetReleasingMediaPageSubscription['mediaPage']['nodes']
type Card = Cards[number]
const wrap = (n: number, size: number) => (n % size + size) % size
const range = (n: number) => Array.from({ length: n }, (_, i) => i)
const useName = (media: Card) => useDisplayTitle(media.titles)?.title ?? media.titles[0]!.title

// AniList often has only a 1900 by 400 strip. Reuse the title preview's
// subscription for the visible selection once the user stops moving it.
const useArtwork = (media: FeaturedCard, band: { current: HTMLElement | null }, frame: FrameSize, failed: ReadonlySet<string>) => {
  const [request, ask] = useState<{ id: string, uri: string }>()
  const [upgrade, setUpgrade] = useState<string>()
  const visible = useCatalogueFilter()
  useEffect(() => {
    ask(undefined)
    const connection = (navigator as { connection?: ConnectionReading }).connection
    if (site !== 'anime' || !band.current || slowConnection(connection)) return
    const still = loadedSize(media.artwork)
    if (media.titleLogo && still && still.width >= 720 && still.width / still.height < 3) return
    let timer: ReturnType<typeof setTimeout>
    const observer = new IntersectionObserver(([entry]) => {
      clearTimeout(timer)
      if (entry?.isIntersecting) timer = setTimeout(() => ask({ id: media._id, uri: media.uri }), GLIDE_MS)
      else ask(undefined)
    })
    observer.observe(band.current)
    return () => { clearTimeout(timer); observer.disconnect() }
  }, [media._id])
  const uri = request?.id === media._id ? request.uri : undefined
  const [result] = useSubscription({
    query: GetMediaDetailsDocument,
    variables: { input: { uri }, descriptionInput: { type: MediaDescriptionContentType.Html } },
    pause: !uri,
  })
  const answer = currentMedia(result, uri)
  const details = answer && visible(answer) ? answer : undefined
  const alternatives = details ? artUrls(details).filter(url => url !== media.artwork && !failed.has(url)) : []
  const key = JSON.stringify(alternatives)
  useEffect(() => {
    const size = loadedSize(media.artwork)
    if (!alternatives.length || !size || size.width < size.height * 3) return
    const controller = new AbortController()
    void fittingArt(alternatives, frame, controller.signal).then(url => {
      if (!controller.signal.aborted) setUpgrade(url)
    })
    return () => controller.abort()
  }, [key, media.artwork, frame.width, frame.height])
  if (!details) return media
  const better = upgrade && alternatives.includes(upgrade) && fillsFrame(loadedSize(upgrade), frame)
  return {
    ...media, titleLogo: details.titleLogo ?? media.titleLogo,
    artwork: better ? upgrade : media.artwork,
    startDate: details.startDate ?? media.startDate,
  }
}

const Name = ({ media }: { media: Card }) => {
  const name = useName(media)
  const language = useTitlePreference()
  const url = !language && sourceWebsite(media.titleLogo)
  const [loaded, setLoaded] = useState<string>()
  return <>
    {url && <img key={url} referrerPolicy="no-referrer" className="brand" alt="" draggable={false}
      style={{ display: loaded === url ? undefined : 'none' }} src={url}
      onLoad={({ currentTarget }) => {
        // Some catalogues pad a wide wordmark to a square, reducing it to a
        // few pixels of lettering in this shallow title area on a phone.
        if (currentTarget.naturalWidth > currentTarget.naturalHeight) setLoaded(url)
      }} onError={() => setLoaded(undefined)}/>}
    {(!url || url !== loaded) && <span className="words" dir="auto">{name}</span>}
  </>
}

const Plane = ({ media, position, reject }: { media: FeaturedCard, position: number, reject: (url: string) => void }) => {
  return <div data-plane={position}>
    <div className="picture">
      <img key={media.artwork} className="art" src={media.artwork} alt="" onError={() => reject(media.artwork)}/>
    </div>
    <div className="shade"/>
    <div className="mark"><Name media={media}/></div>
  </div>
}

const Wing = ({ media, slot, select, peek }: {
  media: Card, slot: number, select: () => void, peek: (slot: number) => void
}) => (
  <button type="button" className={`angle ${Math.abs(slot) === 1 ? 'inner' : 'outer'}-${slot < 0 ? 'left' : 'right'}`}
    aria-label={useName(media)} onClick={select}
    onPointerEnter={event => { if (event.pointerType === 'mouse' && !event.buttons) peek(slot) }}
    onPointerLeave={() => peek(0)}/>
)

type Selection = { media: Card, position: number, leaving: number[] }
type Gesture = { x: number, y: number, time: number, id: number, dragging: boolean }

/** The selection follows the work as sources merge. Positions are unwrapped
 * so crossing the last title moves by one panel in the requested direction. */
export default function TrendingShelf({ name, title, cards, frame, failed, reject }: {
  name: string, title: string, cards: FeaturedCard[], frame: FrameSize, failed: ReadonlySet<string>, reject: (url: string) => void
}) {
  const intl = useIntl()
  const direction = isRightToLeft(intl.locale) ? -1 : 1
  const calm = useMediaQuery('(prefers-reduced-motion: reduce)')
  const band = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const copy = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture>(undefined)
  const dragged = useRef(false)
  const hover = useRef(0)
  const last = useRef(0)
  const [width, setWidth] = useState(0)
  const [selection, setSelection] = useState<Selection>(() => ({
    media: cards[rowLeft(name + ' selected') ?? 0] ?? cards[0]!, position: 0, leaving: [],
  }))
  const { position, leaving } = selection
  const count = cards.length
  const media = cards.find(card => isSameShow(card, selection.media))
    ?? cards.find(card => standsInFor(card, selection.media)) ?? cards[0]!
  const featured = useArtwork(media, band, frame, failed)
  const index = cards.indexOf(media)
  const item = (by: number) => cards[wrap(index + by, count)]!
  const titleText = useName(media)
  const language = useTitlePreference()
  const sides = width > 650 && count >= 5 ? 2 : 1
  const layout = { width, sides, direction }
  const slots = range(2 * sides + 1).map(i => i - sides)
  // Keep one extra neighbour on either edge so a drag never reveals a blank strip.
  const planes = new Set([...leaving, position].flatMap(at => range(sides * 2 + 3).map(i => at + i - sides - 1)))

  useLayoutEffect(() => {
    const element = band.current!
    const measure = () => setWidth(element.clientWidth)
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => showRow(name + ' selected', () => index), [name, index])
  useLayoutEffect(() => {
    if (media._id !== selection.media._id) setSelection(held => ({ ...held, media }))
  }, [media._id, selection.media._id])

  const draw = (from: number, duration: number, drag = 0, peek = 0) => {
    positionPanels(track.current!, layout, { from, to: position, duration: calm ? 0 : duration, drag, peek })
  }
  useLayoutEffect(() => {
    const from = last.current
    last.current = position
    band.current!.style.setProperty('--lean', `${-Math.atan2(width * (sides === 1 ? .075 : .055), band.current!.clientHeight)}rad`)
    const change = !calm && from !== position
    draw(from, change ? GLIDE_MS : 0)
    const words = copy.current!
    words.getAnimations({ subtree: true }).forEach(animation => animation.cancel())
    if (!change) {
      if (leaving.length) setSelection(held => ({ ...held, leaving: [] }))
      return
    }
    const way = Math.sign(position - from) * direction
    const delay = way * direction > 0 ? 298 : 208
    Array.from(words.children).forEach((child, i) => child.animate([
      { opacity: 0, transform: `translateX(${way * (32 - i * 3)}px)` },
      { opacity: 1, transform: 'none' },
    ], { delay: delay + i * 22, duration: 356, easing: glide, fill: 'backwards' }))
    let retired = false
    const moves = track.current!.getAnimations({ subtree: true })
    void Promise.allSettled(moves.map(move => move.finished)).then(() => {
      if (!retired) setSelection(held => held.position === position ? { ...held, leaving: [] } : held)
    })
    return () => { retired = true }
  }, [position, width, sides, direction, calm])

  const select = (step: number) => {
    hover.current = 0
    if (!step) return
    // An interrupted glide may still show the first panel many steps later.
    // Retire all outgoing positions together once the last move settles.
    const next = item(step)
    setSelection(held => ({
      media: next,
      position: held.position + step,
      leaving: calm ? [] : held.leaving.includes(held.position) ? held.leaving : [...held.leaving, held.position],
    }))
  }
  const peek = (slot: number) => {
    if (calm || gesture.current || hover.current === slot || leaving.length) return
    hover.current = slot
    draw(position, 350, 0, slot)
  }
  const release = (event: PointerEvent, cancel = false) => {
    const held = gesture.current
    if (!held || event.pointerId !== held.id) return
    gesture.current = undefined
    if (!held.dragging) return
    delete band.current!.dataset.dragging
    const distance = held.x - event.clientX
    const speed = Math.abs(distance) / Math.max(1, event.timeStamp - held.time)
    const move = Math.abs(distance) >= Math.min(88, width * .14) || (Math.abs(distance) > 28 && speed > .46)
    copy.current!.style.removeProperty('opacity')
    if (!cancel && move) select(Math.sign(distance) * direction)
    else draw(position, 330)
  }
  const facts = [featured.startDate?.match(/^\d{4}/)?.[0], ...categories(media.genres).genres.slice(0, 2).map(genreLabel)]
    .filter((fact): fact is string => !!fact)
  const description = media.shortDescriptions[0]?.shortDescription
  const stepStart = Math.max(0, Math.min(count - 7, index - 3))
  return <section className="home-row" data-shelf={name} data-trending="" data-sides={sides} css={trendingStyle}
    aria-label={title} onKeyDown={event => {
      if (!event.currentTarget.contains(event.target as Node) || event.altKey || event.ctrlKey || event.metaKey) return
      const step = { ArrowLeft: -direction, ArrowRight: direction, Home: -index, End: count - 1 - index }[event.key]
      if (step === undefined) return
      event.preventDefault()
      if (event.repeat) return
      select(step)
      if ((event.target as HTMLElement).closest('.steps')) {
        const root = event.currentTarget
        requestAnimationFrame(() => root.querySelector<HTMLButtonElement>('[aria-current]')?.focus({ preventScroll: true }))
      }
    }}>
    <div className="trend-heading">
      <RowTitle title={title}/>
      <button type="button" className="arrow previous" aria-label={intl.formatMessage({ id: 'Previous', defaultMessage: 'Previous' })}
        onClick={() => select(-1)}><ChevronLeft size={20} aria-hidden="true"/></button>
      <button type="button" className="arrow next" aria-label={intl.formatMessage({ id: 'Next', defaultMessage: 'Next' })}
        onClick={() => select(1)}><ChevronRight size={20} aria-hidden="true"/></button>
    </div>
    <div className="band" ref={band}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return
        dragged.current = false
        if ((event.target as HTMLElement).closest('.trend-actions, .steps')) return
        gesture.current = { x: event.clientX, y: event.clientY, id: event.pointerId, time: event.timeStamp, dragging: false }
      }}
      onPointerMove={event => {
        const held = gesture.current
        if (!held || held.id !== event.pointerId) return
        // Before capture the mouse may have been released outside the shelf.
        if (event.pointerType === 'mouse' && !(event.buttons & 1)) return release(event, true)
        const dx = held.x - event.clientX, dy = held.y - event.clientY
        if (!held.dragging && Math.abs(dy) > Math.max(8, Math.abs(dx))) { gesture.current = undefined; return }
        if (!held.dragging && Math.abs(dx) < 8) return
        if (!held.dragging) {
          held.dragging = dragged.current = true
          event.currentTarget.setPointerCapture(event.pointerId)
          event.currentTarget.dataset.dragging = ''
          hover.current = 0
        }
        if (calm) return
        const drag = Math.max(-.96, Math.min(.96, dx / (width * .51)))
        draw(position, 0, drag)
        copy.current!.style.opacity = String(Math.max(0, 1 - 2 * Math.abs(drag)))
      }}
      onPointerUp={event => release(event)}
      onPointerLeave={event => {
        if (event.pointerType === 'mouse' && !gesture.current?.dragging) gesture.current = undefined
      }}
      onPointerCancel={event => release(event, true)}
      onLostPointerCapture={event => release(event, true)}
      onClickCapture={event => {
        if (dragged.current && event.detail) { event.preventDefault(); event.stopPropagation(); dragged.current = false }
      }}>
      <div className="track" ref={track} aria-hidden="true">
        {[...planes].map(at => <Plane key={at} position={at} media={at === position ? featured : item(at - position)} reject={reject}/>)}
      </div>
      {slots.filter(Boolean).map(slot => <Wing key={slot} media={item(slot * direction)} slot={slot}
        select={() => select(slot * direction)} peek={peek}/>)}
      <div className="feature-copy" ref={copy} aria-live="polite" aria-atomic="true">
        <h3 className={`feature-name${titleText.length > 24 ? ' long' : ''}`} aria-label={titleText}>
          <Name media={featured}/>
        </h3>
        {facts.length > 0 && <div className="facts">{joinFacts(facts)}</div>}
        {description && <p className="synopsis">{description}</p>}
        <div className="trend-actions">
          <Link className="more-info" draggable={false} to={getRoutePath(Route.MEDIA, { uri: media.uri, name: media.titles[0]?.title })}>
            <Info size={18} aria-hidden="true"/>{intl.formatMessage({ id: 'More details', defaultMessage: 'More details' })}
          </Link>
          <TrendingListAction media={media}/>
        </div>
      </div>
      <div className="steps">
        {cards.slice(stepStart, stepStart + 7).map((card, i) => {
          const step = stepStart + i - index
          return <button type="button" key={i} aria-label={preferredTitle(card.titles, language)?.title} aria-current={step === 0 ? 'true' : undefined}
            onClick={() => select(Math.abs(step) > count / 2 ? step - Math.sign(step) * count : step)}/>
        })}
      </div>
    </div>
  </section>
}
