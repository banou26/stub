import type { ComponentChildren } from 'preact'
import type { HomeLayoutProps } from './layout'
import type { Face, Timing } from './card-motion'

import { Gauge, MoveHorizontal, Play, Timer } from 'lucide-react'
import { useRef, useLayoutEffect, useMemo } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { attachMotion, motions } from './card-motion'
import { MotionCards } from './motion-context'
import { surfaceStyle, toolbarStyle } from './card-study-style'

export function MotionStudy({ timing, children, covered }: { timing: Timing, children: ComponentChildren, covered: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  const cards = useMemo(() => new WeakMap<HTMLElement, (face: Face | null) => void>(), [])
  useLayoutEffect(() => {
    if (!root.current || covered) return
    return attachMotion(root.current, timing, (card, face) => cards.get(card)?.(face))
  }, [cards, timing.motion, timing.delay, timing.slow, covered])
  return (
    <MotionCards.Provider value={cards}>
      <div ref={root} css={surfaceStyle}>{children}</div>
    </MotionCards.Provider>
  )
}

const update = (key: keyof Timing, value: string) => {
  const url = new URL(location.href)
  if (value) url.searchParams.set(key, value)
  else url.searchParams.delete(key)
  history.replaceState(history.state, '', url)
}

type StudyProps = Pick<HomeLayoutProps, 'personal' | 'reading' | 'tabs' | 'shelves'> & { timing: Timing }

export function Cards({ timing, personal, reading, tabs, shelves }: StudyProps) {
  const intl = useIntl()
  const preview = intl.formatMessage({ id: 'Preview', defaultMessage: 'Preview' })
  const speed = intl.formatMessage({ id: 'Speed', defaultMessage: 'Speed' })
  const scroll = intl.formatMessage({ id: 'Scroll', defaultMessage: 'Scroll' })
  const rate = timing.slow ? '⅓×' : '1×'
  return (
    <div css={toolbarStyle}>
      <div className="playground">
        <h1>{intl.formatMessage({ id: 'Cards', defaultMessage: 'Cards' })}</h1>
        <div className="variants" role="group" aria-label={preview}>
          {Object.entries(motions).map(([id, name]) =>
            <button type="button" key={id} aria-pressed={id === timing.motion} onClick={() => update('motion', id)}>{name}</button>)}
        </div>
        <div className="timing">
          <label>
            <Timer size={17} aria-hidden="true"/>
            <select aria-label={preview} value={String(timing.delay)} onChange={e => update('delay', e.currentTarget.value)}>
              {[0, 80, 160].map(delay => <option key={delay} value={delay}>
                {intl.formatNumber(delay, { style: 'unit', unit: 'millisecond' })}
              </option>)}
            </select>
          </label>
          <button type="button" aria-label={speed} aria-pressed={timing.slow} title={speed} onClick={() => update('slow', timing.slow ? '' : '1')}>
            <Gauge size={17} aria-hidden="true"/>{rate}
          </button>
          <button className="preview" type="button" data-show-motion>
            <Play size={15} fill="currentColor" aria-hidden="true"/>{preview}
          </button>
          <button type="button" data-drag-motion aria-label={scroll} title={scroll}>
            <MoveHorizontal size={18} aria-hidden="true"/><span>{scroll}</span>
          </button>
        </div>
      </div>
      {tabs && <div className="category-bar">{tabs}</div>}
      {personal}
      {shelves.find(s => s.id === 'season')?.content}
      {reading}
      {shelves.map(s => s.id !== 'season' && s.content)}
    </div>
  )
}
