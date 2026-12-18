import { css } from '@emotion/react'
import { PanelRightOpen } from 'lucide-react'
import { useEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { CommentList, useReaderComments } from '../../components/comments'
import { ReadingPanel } from './panel'

const style = css`
  min-width: 0;
  overflow-wrap: anywhere;
  .heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1.2rem;
    padding-block: 1.6rem;
    margin-bottom: 0.8rem;
    h2 { font-size: 2rem; font-weight: 600; }
  }

  .location {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 4.4rem;
    height: 4.4rem;
    border: 1px solid rgba(255, 255, 255, 0.25);
    border-radius: 0.6rem;
    background: rgba(255, 255, 255, 0.06);
    color: #fff;
    cursor: pointer;

    &:hover { background: rgba(255, 255, 255, 0.14); }
    &:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    svg:dir(rtl) { scale: -1 1; }
  }
`

const below = css`
  width: min(var(--column, 80rem), 100%);
  margin-inline: auto;
  padding: 0 1.6rem 3.2rem;
  border-top: 1px solid rgba(255, 255, 255, 0.15);
  scroll-margin-top: calc(var(--top) + var(--fkn-inset-top, 0px));

  /* End can reach the bottom before the observer runs. Leave room for the loading or empty line. */
  .discussion-body { display: flow-root; min-block-size: 5.4rem; }
`

type Props = {
  uris: readonly string[]
  title: string
  open: boolean
  modal: boolean
  onOpen: () => void
  onClose: () => void
}

/**
 * One discussion per chapter. Request it when the heading at the end comes into view or the reader
 * explicitly opens the panel. Keep the inline section's height while its rows are in the panel so a
 * reader partway through the discussion never jumps back into the artwork.
 */
export const Discussion = ({ uris, title, open, modal, onOpen, onClose }: Props) => {
  const intl = useIntl()
  const section = useRef<HTMLElement>(null)
  const [reached, setReached] = useState(false)
  // its height as the panel opens, read in the draw that takes its rows away: a ResizeObserver told it a frame after the
  // rows came back, so a panel opened again before that frame kept the section's 171 px without them for its 678, and a
  // reader at the page's end was moved 243 px up (GitHub's runner, 2026-12-18)
  const height = useRef<number>(undefined)
  const wasOpen = useRef(open)
  if (open && !wasOpen.current) height.current = section.current?.getBoundingClientRect().height
  wasOpen.current = open
  const state = useReaderComments(uris, reached || open)
  useEffect(() => {
    if (open) setReached(true)
    if (!section.current || reached || open) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setReached(true)
    })
    observer.observe(section.current)
    return () => observer.disconnect()
  }, [open, reached, state.available])
  if (!state.available) return null

  const move = intl.formatMessage({ id: 'Show in side panel', defaultMessage: 'Show in side panel' })
  return (
    <>
      <section ref={section} data-discussion css={[style, below]} aria-label={title} style={open ? { minHeight: height.current } : undefined}>
        <div className="heading">
          <h2>{title}</h2>
          <button type="button" className="location" title={move} aria-label={move} aria-haspopup="dialog" aria-expanded={open} onClick={open ? onClose : onOpen}>
            <PanelRightOpen size={20} aria-hidden="true"/>
          </button>
        </div>
        <div className="discussion-body">{!open && <CommentList state={state}/>}</div>
      </section>
      {open && (
        <ReadingPanel heading={title} modal={modal} onClose={onClose}>
          {close => (
            <section css={style} data-discussion>
              <div className="heading"><h2>{title}</h2>{close}</div>
              <CommentList state={state}/>
            </section>
          )}
        </ReadingPanel>
      )}
    </>
  )
}
