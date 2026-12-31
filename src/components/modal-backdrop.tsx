import type { HTMLAttributes } from 'react'

import { fullscreenElement } from '@banou/ponyfill/fullscreen'
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'
import { FloatingFocusManager, FloatingOverlay, FloatingPortal, useClick, useFloating, useInteractions } from '@floating-ui/react'

/**
 * A modal over the page: a backdrop that locks the page's scroll and calls `onClose` on a press on
 * itself or on Escape, never on one inside the modal (its `.modal` box), with focus kept inside and
 * starting on that box rather than on its first control. It takes no Space/Enter keys, so Space
 * still reaches the controls inside, a check box among them.
 */
const ModalBackdrop = (
  { label, labelledBy, focusKey, onClose, children, ...rest }:
  HTMLAttributes<HTMLDivElement> & { label?: string, labelledBy?: string, focusKey?: string, onClose: () => void }
) => {
  // The backdrop is Floating UI's reference, but the link that opened the first preview
  // is where focus belongs after closing, even when a relation replaced that preview.
  const active = globalThis.document?.activeElement
  const opener = useRef(typeof HTMLElement !== 'undefined' && active instanceof HTMLElement && active !== document.body ? active : null)
  const { refs, context, elements } = useFloating({
    open: true,
    onOpenChange: (_, event) => {
      if (event?.target === refs.reference.current) onClose()
    },
  })
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  // A relation replaces its own link inside the same dialog. WebKit removes the focused
  // link without firing focusout, so restoreFocus alone cannot keep Escape in the dialog.
  useLayoutEffect(() => {
    const dialog = refs.floating.current
    if (!dialog || !focusKey) return
    const { activeElement, body } = dialog.ownerDocument
    if (activeElement === body || dialog.contains(activeElement)) dialog.focus({ preventScroll: true })
  }, [focusKey, refs.floating])
  useEffect(() => {
    const el = elements.floating
    if (!el) return
    const doc = el.ownerDocument
    let heldFullscreen = false
    const onFullscreenChange = () => {
      const current = fullscreenElement(doc)
      if (current && el.contains(current)) {
        heldFullscreen = true
      } else if (heldFullscreen && !current) {
        heldFullscreen = false
        if (doc.activeElement === doc.body) el.focus({ preventScroll: true })
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !fullscreenElement(doc)) {
        event.preventDefault()
        event.stopPropagation()
        onCloseRef.current()
      }
    }
    el.addEventListener('keydown', onKeyDown)
    doc.addEventListener('fullscreenchange', onFullscreenChange)
    doc.addEventListener('webkitfullscreenchange', onFullscreenChange)
    return () => {
      el.removeEventListener('keydown', onKeyDown)
      doc.removeEventListener('fullscreenchange', onFullscreenChange)
      doc.removeEventListener('webkitfullscreenchange', onFullscreenChange)
    }
  }, [elements.floating])
  // useClick's key handlers would take Space from every control inside that is not a button
  const { getReferenceProps, getFloatingProps } = useInteractions([useClick(context, { keyboardHandlers: false })])
  const { onKeyDown: _onKeyDown, onKeyUp: _onKeyUp, ...backdropProps } = getReferenceProps() as Record<string, unknown>
  return (
    <FloatingPortal>
      <FloatingOverlay lockScroll {...rest} ref={refs.setReference} {...backdropProps}>
        <FloatingFocusManager context={context} initialFocus={refs.floating} returnFocus={opener}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={label}
            aria-labelledby={labelledBy}
            tabIndex={-1}
            ref={refs.setFloating}
            {...getFloatingProps()}
          >
            {children}
          </div>
        </FloatingFocusManager>
      </FloatingOverlay>
    </FloatingPortal>
  )
}

export default ModalBackdrop
