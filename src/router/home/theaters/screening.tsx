import type { IntlShape } from 'react-intl'
import type { TheaterProps } from './types'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useRef } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { kindLabel } from '../../../components/kind-tag'
import { MediaCategory } from '../../../generated/graphql'
import { isRightToLeft, joinFacts } from '../../../i18n'
import { site } from '../../../site'
import { formatCountdown } from '../../../utils/countdown'
import { isSameShow, standsInFor, theaterKey } from '../../../utils/theater'
import { useNow } from '../../../utils/use-now'
import { bookCategoryOf } from '../../../worker/graph/plugins/origins'
import { formatLabel } from '../../search/params'
import { bookCount, bookFormatLabel, episodesLabel } from '../../title/facts'
import { namesSameWork } from '../modal-media'
import { screeningStyle } from './screening-style'

type HomeItem = TheaterProps['picks'][number]

const SWIPE_MIN_PX = 44
const SWIPE_MAX_MS = 800
const SWIPE_AXIS_RATIO = 1.4

const samePick = (a: HomeItem, b: HomeItem): boolean =>
  isSameShow(a, b) || standsInFor(a, b) || standsInFor(b, a) || namesSameWork(a.uri, b.uri)

const titleLengthBucket = (title: string | undefined): 'short' | 'medium' | 'long' | 'xl' => {
  const length = title?.trim().length ?? 0
  if (length > 64) return 'xl'
  if (length > 38) return 'long'
  if (length > 18) return 'medium'
  return 'short'
}

const airingLabel = (intl: IntlShape, item: HomeItem, now: number): string | undefined => {
  const next = item.nextAiringEpisode
  if (!next) return undefined
  const at = Date.parse(next.airingAt)
  if (!Number.isFinite(at) || at <= now) return undefined
  const countdown = formatCountdown(at - now, 2)
  if (!countdown) return undefined
  return intl.formatMessage(
    { id: 'Ep {episode} airing in {countdown}', defaultMessage: 'Ep {episode} airing in {countdown}' },
    { episode: next.episodeNumber, countdown },
  )
}

const itemMeta = (intl: IntlShape, item: HomeItem, now: number): { kind?: string, facts?: string } => {
  const isBook = Boolean(bookCategoryOf(item.type))
  const format = isBook ? bookFormatLabel(item) : formatLabel(item.type) ?? kindLabel(item)
  const count = isBook ? bookCount(item) : episodesLabel(item)
  const airing = isBook ? undefined : airingLabel(intl, item, now)

  if (site === 'stub' && !isBook && item.categories.includes(MediaCategory.Anime)) {
    const anime = intl.formatMessage({ id: 'Anime#category', defaultMessage: 'Anime', description: 'category' })
    return {
      kind: anime,
      facts: joinFacts([format, count, airing]) || undefined,
    }
  }

  return {
    kind: format,
    facts: joinFacts([count, airing]) || undefined,
  }
}

const Screening = ({ hero, current, picks, select }: TheaterProps) => {
  const intl = useIntl()
  const now = useNow()
  const pipsRef = useRef<HTMLDivElement>(null)
  const swipeRef = useRef<{ id: number, x: number, y: number, at: number } | undefined>(undefined)

  const forward = isRightToLeft(intl.locale) ? -1 : 1
  const at = current ? picks.findIndex(item => samePick(item, current)) : -1
  const titleLength = titleLengthBucket(current?.titles[0]?.title)
  const meta = current ? itemMeta(intl, current, now) : undefined
  const currentKey = current ? theaterKey(current) : ''

  const selectIndex = (index: number) => {
    if (!picks.length) return
    const wrapped = (index + picks.length) % picks.length
    const target = picks[wrapped]
    if (target) select(target)
  }

  const step = (by: number) => {
    if (picks.length < 2) return
    const base = at >= 0 ? at : (by > 0 ? -1 : 0)
    selectIndex(base + by)
  }

  const onNavKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || picks.length < 2) return
    const base = at >= 0 ? at : 0
    const nextRaw = {
      ArrowRight: base + forward,
      ArrowLeft: base - forward,
      Home: 0,
      End: picks.length - 1,
    }[event.key]
    if (nextRaw === undefined) return
    event.preventDefault()
    const next = (nextRaw + picks.length) % picks.length
    const item = picks[next]
    if (!item) return
    select(item)
    if (event.target instanceof HTMLElement && event.target.classList.contains('sr-pip')) {
      const pip = pipsRef.current?.children[next]
      if (pip instanceof HTMLElement) pip.focus({ preventScroll: true })
    }
  }

  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType !== 'touch' || picks.length < 2) return
    if (event.target instanceof Element && event.target.closest('[role="slider"], input, textarea')) return
    swipeRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp }
  }

  const onPointerUp = (event: PointerEvent) => {
    const start = swipeRef.current
    swipeRef.current = undefined
    if (!start || start.id !== event.pointerId || picks.length < 2) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (event.timeStamp - start.at > SWIPE_MAX_MS) return
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) <= Math.abs(dy) * SWIPE_AXIS_RATIO) return
    step((dx < 0 ? 1 : -1) * forward)
  }

  const onPointerCancel = () => {
    swipeRef.current = undefined
  }

  const activeIndex = at >= 0 ? at : 0
  const meterPercent = picks.length > 0 ? ((activeIndex + 1) / picks.length) * 100 : 0

  return (
    <section
      css={screeningStyle}
      className="screening-room"
      data-title-length={titleLength}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <div className="sr-stage">
        {meta && (meta.kind || meta.facts) && (
          <div className="sr-meta" key={currentKey}>
            {meta.kind && <span className="sr-kind">{meta.kind}</span>}
            {meta.kind && meta.facts && <span className="sr-rule" aria-hidden="true"/>}
            {meta.facts && <span className="sr-facts">{meta.facts}</span>}
          </div>
        )}
        {hero}
        {picks.length > 1 && (
          <div className="sr-nav" onKeyDown={onNavKeyDown}>
            <div className="sr-steppers">
              <button
                type="button"
                className="sr-arrow"
                aria-label={intl.formatMessage({ id: 'Previous', defaultMessage: 'Previous' })}
                onClick={() => step(-1)}
              >
                <ChevronLeft size={18} aria-hidden="true"/>
              </button>
              <button
                type="button"
                className="sr-arrow"
                aria-label={intl.formatMessage({ id: 'Next', defaultMessage: 'Next' })}
                onClick={() => step(1)}
              >
                <ChevronRight size={18} aria-hidden="true"/>
              </button>
            </div>

            <div className="sr-track" data-many={picks.length > 10 || undefined}>
              <div className="sr-pips" ref={pipsRef}>
                {picks.map((item, index) => {
                  const selected = index === at
                  const label = item.titles[0]?.title || intl.formatMessage({ id: 'Unknown title', defaultMessage: 'Unknown title' })
                  return (
                    <button
                      key={theaterKey(item) || index}
                      type="button"
                      className="sr-pip"
                      aria-label={label}
                      aria-pressed={selected}
                      tabIndex={index === activeIndex ? 0 : -1}
                      title={label}
                      onClick={() => select(item)}
                    >
                      <span className="sr-pip-bar" aria-hidden="true"/>
                    </button>
                  )
                })}
              </div>
              {picks.length > 10 && (
                <div className="sr-meter" aria-hidden="true">
                  <span className="sr-meter-fill" style={{ width: `${meterPercent}%` }}/>
                </div>
              )}
            </div>

            <span className="sr-counter" aria-hidden="true">
              <bdi>{intl.formatNumber(activeIndex + 1)}</bdi>
              <span className="sr-slash">{intl.formatMessage(
                { id: '/ {total}', defaultMessage: '/ {total}' }, { total: intl.formatNumber(picks.length) },
              )}</span>
            </span>
          </div>
        )}
      </div>
    </section>
  )
}

export default Screening
