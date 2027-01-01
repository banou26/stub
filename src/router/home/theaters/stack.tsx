import type { TheaterProps } from './types'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useRef } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { isRightToLeft } from '../../../i18n'
import { isSameShow } from '../../../utils/theater'
import { headerImages, useCoverUrl } from '../../../utils/use-cover-url'
import { useMediaQuery } from '../../../utils/use-media-query'
import { stackStyle } from './stack-style'

type Pick = TheaterProps['picks'][number]

const Wing = ({ media, previous, turn }: { media: Pick, previous?: boolean, turn: () => void }) => {
  const intl = useIntl()
  const art = useCoverUrl(headerImages(media), media, { standIn: true })
  const label = previous
    ? intl.formatMessage({ id: 'Previous', defaultMessage: 'Previous' })
    : intl.formatMessage({ id: 'Next', defaultMessage: 'Next' })
  const Icon = previous ? ChevronLeft : ChevronRight
  return (
    <button type="button" className={previous ? 'wing previous' : 'wing next'} aria-label={label}
      title={media.titles[0]?.title} onClick={turn}>
      <span className="peek" style={{ backgroundImage: art && `url("${art}")` }}/>
      <span className="turn"><Icon size={28} aria-hidden="true"/></span>
    </button>
  )
}

const Stack = ({ hero, current, picks, select }: TheaterProps) => {
  const intl = useIntl()
  const forward = isRightToLeft(intl.locale) ? -1 : 1
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const stage = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number, x: number, y: number } | undefined>(undefined)
  const index = current ? picks.findIndex(item => isSameShow(item, current)) : -1
  const browse = index >= 0 && picks.length > 1
  const at = (by: number) => picks[(index + by + picks.length) % picks.length]!
  const turn = (by: number) => {
    if (!browse || !by) return
    select(at(by))
    if (!reduced) stage.current?.animate([
      { transform: `translateX(${Math.sign(by) * forward * 4}%)`, opacity: .55 },
      { transform: 'translateX(0)', opacity: 1 },
    ], { duration: 250, easing: 'cubic-bezier(.2,.75,.25,1)' })
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (!browse || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
    if ((event.target as Element).closest('input, textarea, select, [role=slider], [contenteditable]')) return
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    turn(event.key === 'ArrowRight' ? forward : -forward)
  }

  return (
    <div css={stackStyle} data-stack-theater onKeyDown={onKeyDown}>
      <div className="stack-stage">
        {browse && <Wing media={at(-1)} previous turn={() => turn(-1)}/>}
        <div className="stack-main" ref={stage}
          onPointerDown={event => {
            drag.current = undefined
            if (!browse || !event.isPrimary || event.button !== 0 || (event.target as Element).closest('a, button, .player-controls')) return
            drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerCancel={() => { drag.current = undefined }}
          onPointerUp={event => {
            const start = drag.current
            drag.current = undefined
            if (start?.id !== event.pointerId) return
            const dx = start.x - event.clientX
            if (Math.abs(dx) > Math.max(40, Math.abs(start.y - event.clientY) * 1.5)) turn(Math.sign(dx) * forward)
          }}>
          {hero}
        </div>
        {browse && <Wing media={at(1)} turn={() => turn(1)}/>}
      </div>
      {browse && <div className="stack-pages">
        {picks.map((item, i) => (
          <button key={item._id} type="button" data-stack-pick aria-current={i === index ? 'true' : undefined}
            aria-label={item.titles[0]?.title} title={item.titles[0]?.title} onClick={() => turn(i - index)}/>
        ))}
        <span aria-live="polite" aria-atomic="true">{current?.titles[0]?.title}</span>
      </div>}
    </div>
  )
}

export default Stack
