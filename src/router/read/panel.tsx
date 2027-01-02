import type { ComponentChildren } from 'preact'
import type { ChapterRow } from '../home/units'

import { css } from '@emotion/react'
import { FloatingFocusManager, useFloating } from '@floating-ui/react'
import { X } from 'lucide-react'
import { useEffect, useRef } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { PHONE } from '../../components/reader/strip'
import { layer } from '../../layers'
import { Chapters } from '../home/chapters'

const style = css`
  display: contents;

  & > .scrim {
    display: none;
  }

  & > [role='dialog'] {
    position: fixed;
    z-index: ${layer.header};
    top: calc(var(--fkn-inset-top, 0px) + var(--top));
    bottom: calc(var(--bottom) + env(safe-area-inset-bottom, 0px));
    inset-inline-end: 0;
    width: min(50rem, 100%);
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0 1.6rem 2rem;
    border-inline-start: 1px solid rgba(255, 255, 255, 0.12);
    background: #161618;

    /* kept at the panel's top, over the rows' icons, as the list scrolls under it */
    & > section > .heading {
      position: sticky;
      top: 0;
      z-index: 2;
      margin-inline: -1.6rem;
      padding: 1.6rem;
      background: #161618;
    }
  }

  .close {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 3.4rem;
    height: 3.4rem;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 0.6rem;
    background: rgba(255, 255, 255, 0.05);
    color: rgba(255, 255, 255, 0.85);
    cursor: pointer;

    &:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }
    &:focus-visible {
      outline: 2px solid rgba(255, 255, 255, 0.8);
      outline-offset: 2px;
    }
  }

  @media (max-width: ${PHONE}px) {
    & > .scrim {
      display: block;
      position: fixed;
      inset: 0;
      z-index: ${layer.headerPopup};
      background: rgba(0, 0, 0, 0.6);
      touch-action: none;
    }

    & > [role='dialog'] {
      z-index: ${layer.headerPopup};
      top: auto;
      bottom: 0;
      inset-inline: 0;
      width: auto;
      height: 66vh;
      padding: 0 1.2rem calc(2rem + env(safe-area-inset-bottom, 0px));
      border-inline-start: none;
      border-top: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 1.2rem 1.2rem 0 0;

      & > section > .heading {
        margin-inline: -1.2rem;
        padding: 1.2rem;
      }
    }
  }
`

/**
 * The chapter list of the book at `book` (`Chapters`) inside stub's reader, the reader's `--top` and `--bottom` bars
 * around it: on a wide screen a panel at the end side between them, on a phone a sheet over two thirds of the screen
 * above a scrim, `modal` there: the page behind it inert and the focus kept inside. The chapter read, `current`, is
 * marked, scrolled into sight and given the focus when it opens. A link it opens in this tab calls `onClose`, as Escape,
 * its close button and the scrim do; a link to the chapter read only closes it.
 */
export const ChapterPanel = ({ book, rows, current, modal, onClose }: {
  book: string
  rows: readonly ChapterRow[]
  current: string
  modal: boolean
  onClose: () => void
}) => {
  const intl = useIntl()
  const heading = intl.formatMessage({ id: 'Chapters#list heading', defaultMessage: 'Chapters', description: 'list heading' })
  return (
    <ReadingPanel heading={heading} modal={modal} onClose={onClose}>
      {close => <Chapters uri={book} rows={rows} current={current} className="narrow">{close}</Chapters>}
    </ReadingPanel>
  )
}

/** Both reading panels use the same focus, Escape, phone sheet and desktop edge. */
export const ReadingPanel = ({ heading, modal, onClose, children }: {
  heading: string
  modal: boolean
  onClose: () => void
  children: (close: ComponentChildren) => ComponentChildren
}) => {
  const intl = useIntl()
  const { refs, context } = useFloating({ open: true })
  const scrim = useRef<HTMLDivElement>(null)
  const opening = useRef(true)
  useEffect(() => {
    if (!opening.current) return
    const dialog = refs.floating.current!
    const row = dialog.querySelector<HTMLElement>('.open[aria-current]')
    // Another edition can arrive first. Keep Close focused until this one
    // arrives, unless the reader has already moved to another control.
    if (!row) {
      dialog.querySelector<HTMLElement>('.close')?.focus({ preventScroll: true })
      return
    }
    opening.current = false
    row.scrollIntoView({ block: 'center', behavior: 'instant' })
    row.focus({ preventScroll: true })
  }, [children])
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    addEventListener('keydown', escape)
    return () => removeEventListener('keydown', escape)
  }, [])
  // a link to the chapter read goes nowhere, as wouter's Link leaves a click already taken. The panel closes after a
  // link's own handler: closed before it, the link left the page and the browser loaded its address afresh
  const stay = (event: MouseEvent) => {
    if ((event.target as Element).closest('a')?.pathname === location.pathname) event.preventDefault()
  }
  const opened = (event: MouseEvent) => {
    if (event.defaultPrevented && (event.target as Element).closest('a')) onClose()
  }
  const close = (
    <button type="button" className="close" aria-label={intl.formatMessage({ id: 'Close', defaultMessage: 'Close' })}
      onBlur={() => { opening.current = false }} onClick={onClose}>
      <X size={18} aria-hidden="true"/>
    </button>
  )
  return (
    <div css={style}>
      <div ref={scrim} className="scrim" aria-hidden="true" onClick={onClose}/>
      <FloatingFocusManager context={context} disabled={!modal} initialFocus={-1} returnFocus={false} outsideElementsInert getInsideElements={() => [scrim.current!]}>
        <div ref={refs.setFloating} role="dialog" aria-modal={modal || undefined} aria-label={heading} onClickCapture={stay} onClick={opened}>
          {children(close)}
        </div>
      </FloatingFocusManager>
    </div>
  )
}
