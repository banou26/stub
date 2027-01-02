import { css } from '@emotion/react'
import { autoUpdate, flip, offset, useFloating, useMergeRefs } from '@floating-ui/react'
import { Frown, Meh, Smile, Star } from 'lucide-react'
import { useEffect, useRef, useState } from 'preact/hooks'
import { useIntl, type IntlShape } from 'react-intl'

import { PICKS, written } from '../tracking/compact'
import { isScored, nativeScore } from '../tracking/score-scale'

const FACES = [Frown, Meh, Smile]
const OUT_OF: Record<string, number> = { POINT_3: 3, POINT_5: 5, POINT_10: 10, POINT_10_DECIMAL: 10, POINT_100: 100 }

const style = css`
  position: relative;
  display: flex;

  .menu {
    /* over the description below, inside the row; not a page layer */
    z-index: 1;
    width: max-content;
    max-width: 24rem;
    padding: 0.8rem;
    border-radius: 0.8rem;
    border: 1px solid var(--stub-line, rgba(255, 255, 255, 0.15));
    background: var(--stub-surface, #17171a);
    box-shadow: 0 1.2rem 3rem rgba(0, 0, 0, 0.6);
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
  }
  .grid { display: grid; grid-template-columns: repeat(5, 3.4rem); gap: 0.4rem; }
  .grid.faces { grid-template-columns: repeat(3, 3.4rem); }
  .grid button { justify-content: center; padding: 0; }
  .grid button[aria-pressed='true'] { background: #facc15; border-color: #facc15; color: #000; }
  .caption { font-size: 1.2rem; color: var(--stub-muted, rgba(255, 255, 255, 0.6)); }
  .exact { display: flex; align-items: center; gap: 0.6rem; font-size: 1.2rem; color: var(--stub-muted, rgba(255, 255, 255, 0.6)); }
  .exact input { width: 7rem; }
`

/** A 0 to 100 score as the star shows it on `scale`: a number, or a face on three points. */
export const ScoreFace = ({ score, scale, size = 16 }: { score: number, scale: string, size?: number }) => {
  const intl = useIntl()
  const value = nativeScore(score, scale)
  if (scale === 'POINT_3') {
    const Face = FACES[value - 1] ?? Meh
    return <Face size={size} aria-hidden="true"/>
  }
  return <span className="value">{intl.formatNumber(value)}</span>
}

const nameOf = (intl: IntlShape, score: number, scale: string) => {
  const value = nativeScore(score, scale)
  return scale === 'POINT_3'
    ? intl.formatMessage({
      id: '{face, select, 1 {{value, number} out of 3 (bad)} 2 {{value, number} out of 3 (neutral)} other {{value, number} out of 3 (good)}}',
      defaultMessage: '{face, select, 1 {{value, number} out of 3 (bad)} 2 {{value, number} out of 3 (neutral)} other {{value, number} out of 3 (good)}}',
    }, { face: String(value), value })
    : intl.formatMessage({ id: '{value, number} out of {max, number}', defaultMessage: '{value, number} out of {max, number}' }, { value, max: OUT_OF[scale] ?? 100 })
}

/**
 * The star that scores a media, and its menu of the scores `scale` can hold. A pick is written at once,
 * as the 0 to 100 value that lands on its face on that scale; "No score" clears it everywhere, and is
 * left out when `clearable` is false.
 */
const ScorePicker = (
  { score, scale, mixed, disabled, clearable = true, onPick }:
  { score: number | null, scale: string, mixed: boolean, disabled: boolean, clearable?: boolean, onPick: (score: number | null) => void }
) => {
  const intl = useIntl()
  const [open, setOpen] = useState(false)
  const [exact, setExact] = useState('')
  const root = useRef<HTMLSpanElement>(null)
  const star = useRef<HTMLButtonElement>(null)
  // over the star when there is no room under it: a tracker's card is fixed, so nothing would scroll
  // a menu running off its bottom into view
  const { refs, floatingStyles } = useFloating({
    open,
    placement: 'bottom-start',
    whileElementsMounted: autoUpdate,
    middleware: [offset(6), flip({ padding: 8 })],
  })
  const starRef = useMergeRefs([star, refs.setReference])
  const scored = isScored(score)
  const current = scored ? nativeScore(score, scale) : undefined

  const close = () => {
    setOpen(false)
    star.current?.focus()
  }
  const pick = (value: number | null) => {
    onPick(value)
    close()
  }

  useEffect(() => {
    if (!open) return
    root.current?.querySelector<HTMLButtonElement>('.menu button[aria-pressed="true"], .menu button')?.focus()
    const outside = (event: Event) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
      return
    }
    const forward = getComputedStyle(root.current!).direction === 'rtl' ? -1 : 1
    const step = { ArrowRight: forward, ArrowDown: 1, ArrowLeft: -forward, ArrowUp: -1 }[event.key]
    if (!step || (event.target as HTMLElement).tagName === 'INPUT') return
    const options = [...root.current!.querySelectorAll<HTMLElement>('.menu button, .menu input')]
    const at = options.indexOf(document.activeElement as HTMLElement)
    options[(at + step + options.length) % options.length]?.focus()
    event.preventDefault()
  }

  const decimal = scale === 'POINT_10_DECIMAL'
  const commitExact = () => {
    const value = Number(exact)
    if (exact === '' || !Number.isFinite(value)) return
    pick(written(Math.min(100, Math.max(1, decimal ? Math.round(value * 10) : Math.round(value))), scale))
  }

  return (
    <span css={style} ref={root}>
      <button
        ref={starRef}
        type="button"
        className="star"
        aria-label={scored
          ? intl.formatMessage({ id: 'Score, {score}', defaultMessage: 'Score, {score}' }, { score: nameOf(intl, score, scale) })
          : intl.formatMessage({ id: 'Score, none', defaultMessage: 'Score, none' })}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(value => !value)}
      >
        <Star size={18} aria-hidden="true" fill={scored ? '#facc15' : 'none'} stroke={scored ? '#facc15' : 'rgba(255, 255, 255, 0.45)'}/>
        {scored ? <ScoreFace score={score} scale={scale}/> : undefined}
      </button>
      {open
        ? (
          <div ref={refs.setFloating} style={floatingStyles} className="menu" role="dialog" aria-label={intl.formatMessage({ id: 'Score', defaultMessage: 'Score' })} onKeyDown={onKeyDown}>
            <div className={`grid${scale === 'POINT_3' ? ' faces' : ''}`}>
              {PICKS[scale]!.map((value, index) => {
                const native = nativeScore(value, scale)
                const Face = FACES[index]
                return (
                  <button key={value} type="button" aria-label={nameOf(intl, value, scale)} aria-pressed={current === native} onClick={() => pick(written(value, scale))}>
                    {scale === 'POINT_3' && Face ? <Face size={16} aria-hidden="true"/> : intl.formatNumber(scale === 'POINT_100' ? value / 10 : native)}
                  </button>
                )
              })}
            </div>
            {scale === 'POINT_100' || decimal
              ? (
                <label className="exact">
                  {intl.formatMessage({ id: 'Exact#score', defaultMessage: 'Exact', description: 'score' })}
                  <input
                    type="number"
                    name="score-exact"
                    min={decimal ? 0.1 : 1}
                    max={decimal ? 10 : 100}
                    step={decimal ? 0.1 : 1}
                    value={exact}
                    onInput={event => setExact(event.currentTarget.value)}
                    onKeyDown={event => { if (event.key === 'Enter') commitExact() }}
                  />
                </label>
              )
              : undefined}
            {mixed ? <span className="caption">{intl.formatMessage({ id: 'Out of {max, number}', defaultMessage: 'Out of {max, number}' }, { max: OUT_OF[scale] })}</span> : undefined}
            {scored && clearable ? <button type="button" onClick={() => pick(null)}>{intl.formatMessage({ id: 'No score', defaultMessage: 'No score' })}</button> : undefined}
          </div>
        )
        : undefined}
    </span>
  )
}

export default ScorePicker
