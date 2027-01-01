import type { HomeItem, HomeLayoutProps } from './layout'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { kindLabel } from '../../../components/kind-tag'
import { airsIn } from '../../../components/listed-media'
import Placeholder from '../../../components/placeholder'
import { isRightToLeft, joinFacts } from '../../../i18n'
import { formatCountdown } from '../../../utils/countdown'
import { isSameShow, THEATER_WAIT_MS, theaterKey } from '../../../utils/theater'
import { headerImages, useCoverUrl } from '../../../utils/use-cover-url'
import { useMediaQuery } from '../../../utils/use-media-query'
import { useNow } from '../../../utils/use-now'
import { bookCount, episodesLabel } from '../../title/facts'
import { focusStyle } from './focus-style'

const COVER_BOX = { width: 330, height: 480 }
/** How many slots the row has at least while its catalogues arrive, so that the feature does not move as they do. */
const ARRIVING = 6
const TRAVEL = { duration: 560, easing: 'cubic-bezier(0.22, 0.8, 0.2, 1)' }

const useCover = (media: HomeItem) =>
  useCoverUrl([...media.covers, ...media.banners], media, { standIn: true, box: COVER_BOX })

/** A title's length and longest word, from which its size is set: most take two lines, and no word is broken. */
const titleSize = (title = '') => ({
  '--length': title.length || 20,
  '--word': Math.max(...title.split(/[\s-]/).map(word => word.length)) || 8,
})

/** What a slot opens into: the title's picture, or its cover standing whole where it has no other. */
const Art = ({ media }: { media: HomeItem }) => {
  const cover = useCover(media)
  // picked as the hero picks its own, so the two share one download
  const picture = useCoverUrl(headerImages(media), media, { box: { width: globalThis.innerWidth, height: globalThis.innerHeight } })
  const [shape, setShape] = useState<'wide' | 'upright'>()
  return (
    <div className="art" aria-hidden="true">
      {cover && <img className="ground" src={cover} alt=""/>}
      {picture && <img className="still" src={picture} alt="" data-shape={shape}
        onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => setShape(naturalWidth < naturalHeight ? 'upright' : 'wide')}/>}
      {cover && <img className="front" src={cover} alt=""/>}
    </div>
  )
}

const Slot = ({ media, open, panel, order, away, pick }: {
  media: HomeItem
  open: boolean
  panel: string
  order: number
  away: number
  pick: () => void
}) => {
  const cover = useCover(media)
  const title = media.titles[0]?.title
  return (
    <button type="button" role="tab" className="slot" title={open ? undefined : title} aria-selected={open} aria-controls={panel}
      tabIndex={open ? 0 : -1} style={{ order, '--away': away }} onClick={pick}>
      <span className="print">{cover && <img src={cover} alt=""/>}</span>
      <span className="name">{title}</span>
    </button>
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

/** How far a slot moved, by its nearer edge: a slot that closes comes out from that side of the feature. */
const moved = (from: DOMRect, to: DOMRect) => {
  const left = from.left - to.left
  const right = from.right - to.right
  return Math.abs(left) < Math.abs(right) ? left : right
}

/**
 * Plays the step the row has just taken, from where each slot `stood`: the covers move along, and the one picked opens
 * from its own place into the feature.
 */
const travel = (set: HTMLElement, stood: Map<Element, DOMRect>, rtl: boolean) => {
  const open = set.querySelector('[aria-selected="true"]')
  const art = [...set.querySelectorAll('.art')].at(-1)
  const from = open && stood.get(open)
  if (!from || !art) return []

  const to = art.getBoundingClientRect()
  const way = Math.sign(moved(from, to))
  const covers = [...stood].filter(([slot]) => slot !== open)
    .map(([slot, old]) => ({ slot, by: moved(old, slot.getBoundingClientRect()) }))
  const still = art.querySelector('.still')
  const picture = still?.getBoundingClientRect()
  const hidden = Math.max(0, to.width - from.width)
  const middle = rtl ? to.right - from.width / 2 : to.left + from.width / 2

  // each plays from `frame` to where the styles already have it
  const play = (element: Element | null | undefined, frame: Keyframe, timing: KeyframeAnimationOptions = TRAVEL) =>
    element?.animate([{ ...frame, offset: 0 }], timing)
  return [
    // a cover that went around the end of the row appears there, rather than crossing the feature
    ...covers.map(({ slot, by }) => play(slot, Math.sign(by) === -way ? { opacity: 0 } : { translate: `${by}px` })),
    play(art, {
      translate: `${rtl ? from.right - to.right : from.left - to.left}px`,
      clipPath: `inset(0px ${rtl ? 0 : hidden}px 0px ${rtl ? hidden : 0}px round var(--radius))`,
    }),
    // the narrow slot shows the picture's middle
    picture && play(still, { translate: `${middle - picture.left - picture.width / 2}px` }),
    play(art.querySelector('.front'), { opacity: 1 }, { duration: 320, easing: 'ease-in' }),
    play(set.querySelector('.information'), { opacity: 0 }, { duration: TRAVEL.duration, easing: 'ease-in' }),
  ].filter(animation => animation !== undefined)
}

/**
 * The picks as one endless row of standing covers, and the open one as a landscape feature in it. The feature keeps its
 * place on the screen and the row moves, so there is a cover on either side of it whichever title is open.
 */
const Stage = ({ hero, picks, current, select, waiting }: Pick<HomeLayoutProps, 'hero' | 'picks' | 'current' | 'select'> & { waiting: boolean }) => {
  const intl = useIntl()
  const rtl = isRightToLeft(intl.locale)
  const calm = useMediaQuery('(prefers-reduced-motion: reduce)')
  const panel = useId()
  const set = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLDivElement>(null)
  const stood = useRef<Map<Element, DOMRect>>(undefined)
  const moving = useRef<Animation[]>([])
  const touch = useRef<number>(undefined)
  const wheel = useRef({ at: 0, x: 0 })
  const [said, say] = useState<string>()

  // the last two titles opened, since a picture stays under the one that opens over it
  const opened = useRef<{ turn: number, media: HomeItem }[]>([])
  const last = opened.current.at(-1)
  opened.current = !current ? []
    : last && isSameShow(last.media, current) ? [...opened.current.slice(0, -1), { turn: last.turn, media: current }]
    : [...opened.current, { turn: (last?.turn ?? 0) + 1, media: current }].slice(-2)
  const turn = opened.current.at(-1)?.turn

  const count = picks.length
  const choice = count > 1
  const title = current?.titles[0]?.title
  const filled = Math.max(count, 1)
  const slots = waiting ? Math.max(filled, ARRIVING) : filled
  const at = Math.max(0, current ? picks.indexOf(current) : 0)
  const lead = Math.min(3, Math.floor((slots - 1) / 2))
  const place = (index: number) => (index - at + lead + slots) % slots

  const open = (index: number, spoken?: boolean) => {
    const media = picks[index]
    if (!media || index === at) return
    stood.current = new Map([...row.current!.children].map(slot => [slot, slot.getBoundingClientRect()]))
    say(spoken ? media.titles[0]?.title : undefined)
    select(media)
  }
  const step = (by: number) => open((at + by + count) % count, true)

  useLayoutEffect(() => {
    const from = stood.current
    stood.current = undefined
    moving.current.forEach(animation => animation.cancel())
    set.current!.style.translate = ''
    moving.current = from && !calm ? travel(set.current!, from, rtl) : []
  }, [turn])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const forward = rtl ? -1 : 1
    const to = { ArrowRight: at + forward, ArrowLeft: at - forward, Home: 0, End: count - 1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    // a key held down would ask every source about each title it passes
    if (event.repeat) return
    const index = (to + count) % count
    const slot = row.current!.children[index] as HTMLElement
    open(index)
    slot.focus({ preventScroll: true })
  }

  const release = () => {
    const { style } = set.current!
    const { translate } = style
    touch.current = undefined
    style.translate = ''
    if (translate && !calm) set.current!.animate([{ translate, offset: 0 }], { duration: 240, easing: 'ease-out' })
  }

  return (
    <div className="stage">
      <div ref={set} className="set" style={{ '--lead': lead, ...titleSize(title) }}
        onPointerDown={event => {
          if (choice && event.pointerType === 'touch' && event.isPrimary && !(event.target as Element).closest('.player-controls')) touch.current = event.clientX
        }}
        onPointerMove={event => {
          if (touch.current !== undefined && event.isPrimary) set.current!.style.translate = `${(event.clientX - touch.current) * 0.4}px`
        }}
        onPointerUp={event => {
          if (touch.current === undefined || !event.isPrimary) return
          const x = event.clientX - touch.current
          if (Math.abs(x) < 48) return release()
          touch.current = undefined
          step(x > 0 === rtl ? 1 : -1)
        }}
        onPointerCancel={release}
        onWheel={event => {
          if (!choice || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return
          event.preventDefault()
          // one sideways gesture is one step, its momentum included
          const before = event.timeStamp - wheel.current.at > 180 ? 0 : wheel.current.x
          const x = before + event.deltaX
          wheel.current = { at: event.timeStamp, x }
          if (Math.abs(before) < 40 && Math.abs(x) >= 40) step(x > 0 === rtl ? -1 : 1)
        }}
      >
        <div ref={row} className="row" role={choice ? 'tablist' : undefined} onKeyDown={choice ? onKeyDown : undefined}
          aria-label={choice ? intl.formatMessage({ id: 'Browse', defaultMessage: 'Browse' }) : undefined}>
          {choice
            ? picks.map((media, index) => (
              <Slot key={theaterKey(media)} media={media} open={index === at} panel={panel} order={place(index)}
                away={Math.abs(place(index) - lead)} pick={() => open(index)}/>
            ))
            : <span className="slot wide" style={{ order: lead }}><span className="print"/></span>}
          {Array.from({ length: slots - filled }, (_, index) => (
            <span key={index} className="slot" style={{ order: place(filled + index) }}><Placeholder className="print"/></span>
          ))}
        </div>
        <div id={panel} className="feature" role={choice ? 'tabpanel' : undefined} aria-label={choice ? title : undefined}>
          {opened.current.map(({ turn, media }) => <Art key={turn} media={media}/>)}
          {hero}
        </div>
        {current && (
          <div className="bar">
            <Facts media={current}/>
            {choice && (
              <>
                <button type="button" aria-label={intl.formatMessage({ id: 'Previous', defaultMessage: 'Previous' })} onClick={() => step(-1)}>
                  <ChevronLeft size={22} aria-hidden="true"/>
                </button>
                <button type="button" aria-label={intl.formatMessage({ id: 'Next', defaultMessage: 'Next' })} onClick={() => step(1)}>
                  <ChevronRight size={22} aria-hidden="true"/>
                </button>
              </>
            )}
            <span className="said" role="status">{said}</span>
          </div>
        )}
      </div>
    </div>
  )
}

const Focus = ({ hero, tabs, personal, reading, shelves, picks, current, select }: HomeLayoutProps) => {
  const tab = shelves.map(({ id }) => id).join()
  // the hero's own wait, for each tab: after it, a catalogue with few titles or none is drawn as it is
  const [waited, setWaited] = useState<string>()
  useEffect(() => {
    const timer = setTimeout(() => setWaited(tab), THEATER_WAIT_MS)
    return () => clearTimeout(timer)
  }, [tab])
  const waiting = waited !== tab
  const season = shelves.find(({ id }) => id === 'season')

  return (
    <div css={focusStyle} data-home-focus>
      {tabs && <div className="category-bar">{tabs}</div>}
      {(current || waiting) && <Stage hero={hero} picks={picks} current={current} select={select} waiting={waiting}/>}
      <div className="rows">
        {personal}
        {season?.content}
        {reading}
        {shelves.map(shelf => shelf !== season && shelf.content)}
      </div>
    </div>
  )
}

export default Focus
