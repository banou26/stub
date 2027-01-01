import type { TheaterProps } from './types'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { kindLabel } from '../../../components/kind-tag'
import { airsIn } from '../../../components/listed-media'
import { isRightToLeft, joinFacts } from '../../../i18n'
import { formatCountdown } from '../../../utils/countdown'
import { isSameShow, theaterKey } from '../../../utils/theater'
import { headerImages, useCoverUrl } from '../../../utils/use-cover-url'
import { useMediaQuery } from '../../../utils/use-media-query'
import { useNow } from '../../../utils/use-now'
import { bookCount, episodesLabel } from '../../title/facts'
import { marqueeStyle } from './marquee-style'

type HomeItem = TheaterProps['picks'][number]
type Edge = 'left' | 'right'
/** The neighbour a pointer or a finger reaches for, and how far its picture is drawn in. */
type Beside = { way: 1 | -1, width: string, held?: boolean }

const CALM = '(prefers-reduced-motion: reduce)'
const SWIPE_PX = 56

// letters that fill a whole square, between any two of which a line breaks
const SQUARE = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}]/gu

/** A title's length and its longest word, which its size is set from. A square letter takes the room of 1.6 capitals. */
const room = (title?: string) => title ? {
  '--length': title.length + 0.6 * (title.match(SQUARE)?.length ?? 0),
  '--word': Math.max(1, ...title.replace(SQUARE, ' ').split(/[\s-]+/).map(word => word.length)),
} : { '--length': 24, '--word': 8 }

/** The clip that leaves `width` of a picture in sight, from one edge of the screen. */
const curtain = (edge: Edge, width: string) =>
  edge === 'left' ? `inset(0 calc(100% - ${width}) 0 0)` : `inset(0 0 0 calc(100% - ${width}))`

/** Whether each picture that has loaded is upright, as only a cover is. */
const upright = new Map<string, boolean>()

/** The picture `media` stands before once it has loaded, and until then the last one. */
const useStill = (media: HomeItem | undefined) => {
  // picked as the hero picks its own, so the two share one download
  const url = useCoverUrl(headerImages(media), media, { box: { width: globalThis.innerWidth, height: globalThis.innerHeight } })
  const [shown, show] = useState<string>()
  useEffect(() => {
    if (!url || upright.has(url)) return show(url)
    const image = new Image()
    image.onload = () => {
      upright.set(url, image.naturalHeight > image.naturalWidth)
      show(url)
    }
    image.onerror = () => show(undefined)
    image.src = url
    return () => { image.onload = image.onerror = null }
  }, [url])
  return url && upright.has(url) ? url : shown
}

const Picture = ({ url }: { url: string }) => (
  <>
    {upright.get(url) && <img className="ground" src={url} alt=""/>}
    <img className={upright.get(url) ? 'upright' : undefined} src={url} alt="" decoding="sync"/>
  </>
)

const Frame = ({ url, from }: { url: string, from?: string }) => {
  const box = useRef<HTMLDivElement>(null)
  const calm = useMediaQuery(CALM)
  useLayoutEffect(() => {
    if (calm) return
    box.current!.animate(from ? { clipPath: [from, 'inset(0px)'] } : { opacity: [0, 1] },
      { duration: from ? 720 : 400, easing: 'cubic-bezier(0.3, 0.1, 0.1, 1)' })
  }, [])
  return <div ref={box} className="picture"><Picture url={url}/></div>
}

/** The title's picture, drawn over the last one from the clip `from` holds. With none there, it fades in. */
const Screen = ({ media, from }: { media: HomeItem | undefined, from: { current: string | undefined } }) => {
  const still = useStill(media)
  const frames = useRef<{ id: number, url: string, from?: string }[]>([])
  const last = frames.current.at(-1)
  if (still !== last?.url) {
    frames.current = still ? [...frames.current, { id: (last?.id ?? 0) + 1, url: still, from: from.current }].slice(-2) : []
    from.current = undefined
  }
  return <>{frames.current.map(({ id, ...frame }) => <Frame key={id} {...frame}/>)}</>
}

/** The neighbour's picture at the edge it would come from. It loads only once somebody reaches for it. */
const Wing = ({ media, edge, width, held, box }: {
  media: HomeItem
  edge: Edge
  width: string
  held?: boolean
  box: { current: HTMLDivElement | null }
}) => {
  const still = useStill(media)
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(Boolean(still)), [still])
  return (
    <div ref={box} className="picture wing" style={{ clipPath: curtain(edge, ready ? width : '0px'), transition: held ? 'none' : undefined }}>
      {still && <Picture url={still}/>}
    </div>
  )
}

const Facts = ({ media }: { media: HomeItem }) => {
  const intl = useIntl()
  const countdown = formatCountdown(airsIn(media, useNow()) ?? 0, 1)
  const episode = media.nextAiringEpisode?.episodeNumber
  return (
    <p className="facts">
      {joinFacts([
        kindLabel(media),
        bookCount(media) ?? episodesLabel(media),
        countdown && episode != null
          ? intl.formatMessage({ id: 'Ep {episode} airing in {countdown}', defaultMessage: 'Ep {episode} airing in {countdown}' }, { episode, countdown })
          : undefined,
      ])}
    </p>
  )
}

/**
 * The title in the largest type its length allows, standing on a rail across the foot of its picture. The next picture
 * is drawn over it like a curtain, from wherever the pointer or a finger has already pulled it.
 */
const Marquee = ({ hero, current, picks, select }: TheaterProps) => {
  const intl = useIntl()
  const rtl = isRightToLeft(intl.locale)
  const calm = useMediaQuery(CALM)
  const panel = useId()
  const stage = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  const wing = useRef<HTMLDivElement>(null)
  const from = useRef<string>(undefined)
  const touch = useRef<number>(undefined)
  const [beside, setBeside] = useState<Beside>()
  const [said, say] = useState<string>()

  const count = picks.length
  const choice = count > 1
  const title = current?.titles[0]?.title
  const key = current && theaterKey(current)
  const at = Math.max(0, picks.findIndex(pick => current && isSameShow(pick, current)))
  const step = (way: number) => (at + way + count) % count
  const edgeOf = (way: number): Edge => (way > 0) === rtl ? 'left' : 'right'
  const neighbour = choice && beside ? picks[step(beside.way)] : undefined

  const turn = (to: number, way: number, spoken = false) => {
    const media = picks[to]
    if (!media || to === at) return
    from.current = wing.current && media === neighbour ? getComputedStyle(wing.current).clipPath : curtain(edgeOf(way), '0px')
    say(spoken ? media.titles[0]?.title : undefined)
    select(media)
  }
  const letGo = () => setBeside(beside => beside && { way: beside.way, width: '0px' })

  useLayoutEffect(() => {
    if (calm) return
    for (const words of stage.current!.querySelectorAll('.title, .facts, .short-description')) {
      words.animate({ opacity: [0, 1] }, { duration: 420, easing: 'ease-out' })
    }
  }, [key])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const forward = rtl ? -1 : 1
    const way = { ArrowRight: forward, ArrowLeft: -forward }[event.key]
    const to = way ? step(way) : { Home: 0, End: count - 1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    // a key held down would ask every source about each title it passes
    if (event.repeat) return
    const onRail = rail.current!.contains(document.activeElement)
    turn(to, way ?? to - at, !onRail)
    if (onRail) (rail.current!.children[to] as HTMLElement).focus({ preventScroll: true })
  }

  const side = (way: 1 | -1) => ({
    onClick: () => turn(step(way), way, true),
    onPointerEnter: (event: PointerEvent) => { if (event.pointerType === 'mouse') setBeside({ way, width: '12vw' }) },
    onPointerLeave: (event: PointerEvent) => { if (event.pointerType === 'mouse') letGo() },
  })
  const pulled = (x: number) => (x > 0) === rtl ? 1 : -1

  return (
    <div
      ref={stage}
      css={marqueeStyle}
      data-marquee
      style={room(title)}
      onPointerDown={event => {
        if (choice && event.pointerType === 'touch' && event.isPrimary && !(event.target as Element).closest('.player-controls')) touch.current = event.clientX
      }}
      onPointerMove={event => {
        if (touch.current === undefined || !event.isPrimary) return
        const x = event.clientX - touch.current
        if (beside?.held || Math.abs(x) > 8) setBeside({ way: pulled(x), width: `${Math.abs(x)}px`, held: true })
      }}
      onPointerUp={event => {
        if (touch.current === undefined || !event.isPrimary) return
        const x = event.clientX - touch.current
        touch.current = undefined
        if (Math.abs(x) >= SWIPE_PX) turn(step(pulled(x)), pulled(x), true)
        letGo()
      }}
      onPointerCancel={() => {
        touch.current = undefined
        letGo()
      }}
    >
      <div className="pictures" aria-hidden="true">
        <Screen media={current} from={from}/>
        {neighbour && beside && (
          <Wing key={`${beside.way} ${theaterKey(neighbour)}`} media={neighbour} edge={edgeOf(beside.way)}
            width={beside.width} held={beside.held} box={wing}/>
        )}
      </div>
      <div id={panel} className="panel" role={choice ? 'tabpanel' : undefined} aria-label={choice ? title : undefined}>
        {hero}
        {current && <Facts media={current}/>}
      </div>
      {choice && (
        <div className="controls" onKeyDown={onKeyDown}>
          <div ref={rail} className="rail" role="tablist" aria-label={intl.formatMessage({ id: 'Browse', defaultMessage: 'Browse' })}>
            {/* keyed by place, so that the lit length travels along the rail */}
            {picks.map((pick, index) => (
              <button key={index} type="button" role="tab" aria-selected={index === at} aria-controls={panel}
                aria-label={pick.titles[0]?.title} title={pick.titles[0]?.title} tabIndex={index === at ? 0 : -1}
                onClick={() => turn(index, index - at)}/>
            ))}
          </div>
          <button type="button" className="turn previous" title={picks[step(-1)]?.titles[0]?.title}
            aria-label={intl.formatMessage({ id: 'Previous', defaultMessage: 'Previous' })} {...side(-1)}>
            <span className="ring"><ChevronLeft size={22} aria-hidden="true"/></span>
          </button>
          <button type="button" className="turn next" {...side(1)}>
            <span className="cue">
              <span className="word">{intl.formatMessage({ id: 'Next', defaultMessage: 'Next' })}</span>
              <span className="name">{picks[step(1)]?.titles[0]?.title}</span>
            </span>
            <span className="ring"><ChevronRight size={22} aria-hidden="true"/></span>
          </button>
          <span className="said" role="status">{said}</span>
        </div>
      )}
    </div>
  )
}

export default Marquee
