import type { Franchise } from './franchise-graph'

import { css } from '@emotion/react'
import { FloatingFocusManager, FloatingOverlay, FloatingPortal, useClick, useDismiss, useFloating, useInteractions, useRole } from '@floating-ui/react'
import { Network, X } from 'lucide-react'
import { lazy, Suspense } from 'preact/compat'
import { useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { darkSurface } from './dark-surface'
import { layer } from '../layers'
import { Route } from '../router/path'
import ErrorBoundary from './error-boundary'
import Loading from './loading'

// Leave the button and the dialog here so an opening graph can always be dismissed.
const Graph = lazy(() => import('./franchise-graph'))

const triggerStyle = css`
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  min-width: 0;
  padding: 0.5rem 1.1rem;
  border: 1px solid var(--stub-line, rgba(255, 255, 255, 0.18));
  border-radius: 0.5rem;
  background: transparent;
  color: var(--stub-text, rgba(255, 255, 255, 0.75));
  font-family: inherit;
  font-size: 1.3rem;
  font-weight: 600;
  /* one line, at a set height: a fallback font's normal line height, or a second line, makes it taller than the 2.8rem
     the Relations heading holds for it, so a label with no room is cut rather than wrapped */
  line-height: 1.6rem;
  white-space: nowrap;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    color: var(--stub-text, #fff);
    border-color: var(--stub-edge, rgba(255, 255, 255, 0.4));
    background: var(--stub-control, rgba(255, 255, 255, 0.06));
  }

  svg { flex-shrink: 0; width: 1.5rem; height: 1.5rem; }

  span { overflow: hidden; text-overflow: ellipsis; }
`

const overlayStyle = css`
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4rem;
  background: rgba(0, 0, 0, 0.75);
  z-index: ${layer.franchiseDialog};

  .sheet {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    max-width: 170rem;
    ${darkSurface}
    background: rgb(18, 18, 20);
    border: 1px solid var(--stub-line, rgba(255, 255, 255, 0.1));
    border-radius: 0.8rem;
    overflow: hidden;
  }

  .pending { margin: auto; }

  .bar {
    display: flex;
    align-items: center;
    gap: 2rem;
    /* the end padding clears the close button, which is positioned rather than in the flow */
    padding-block: 1.5rem;
    padding-inline: 2rem 7rem;
    border-bottom: 1px solid var(--stub-edge, rgba(255, 255, 255, 0.08));

    & > .title {
      font-size: 1.8rem;
      font-weight: 700;
      color: var(--stub-text, #fff);
      flex-shrink: 0;
    }
  }

  .close {
    position: absolute;
    top: 1.4rem;
    inset-inline-end: 2rem;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 3.4rem;
    height: 3.4rem;
    border: 1px solid var(--stub-line, rgba(255, 255, 255, 0.15));
    border-radius: 50%;
    background: transparent;
    color: var(--stub-muted, rgba(255, 255, 255, 0.7));
    cursor: pointer;

    &:hover { color: var(--stub-text, #fff); border-color: var(--stub-edge, rgba(255, 255, 255, 0.4)); }
    svg { width: 1.7rem; height: 1.7rem; }
  }

  @media (max-width: 720px) {
    padding: 0;

    .sheet { border-radius: 0; border: 0; }
    .bar { padding-block: 1.2rem; padding-inline: 1.4rem 6rem; }
    .close { top: 1rem; inset-inline-end: 1.2rem; }
  }
`

/** `route` is where a work clicked out of the graph opens: the modal by default, the title page from a title page. */
const MediaFranchise = (
  { franchise, currentUris, route = Route.MEDIA }:
  { franchise: Franchise | null | undefined, currentUris: readonly string[], route?: Route.MEDIA | Route.TITLE }
) => {
  const intl = useIntl()
  const [open, setOpen] = useState(false)
  const { refs, context } = useFloating({ open, onOpenChange: setOpen })
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useClick(context),
    useDismiss(context, { outsidePress: true }),
    useRole(context, { role: 'dialog' }),
  ])

  // A graph of one work is the work itself, which the page already shows.
  if (!franchise || (franchise.nodes?.length ?? 0) < 2) return null

  return (
    <>
      <button type="button" css={triggerStyle} ref={refs.setReference} {...getReferenceProps()} data-franchise-open>
        <Network/>
        <span>{intl.formatMessage({ id: 'Relation graph', defaultMessage: 'Relation graph' })}</span>
      </button>
      {
        open
          ? (
            <FloatingPortal>
              <FloatingOverlay lockScroll css={overlayStyle} data-franchise>
                <FloatingFocusManager context={context}>
                  <div className="sheet" ref={refs.setFloating} {...getFloatingProps()}>
                    <div className="bar">
                      <div className="title">{intl.formatMessage({ id: 'Series#every work of a franchise', defaultMessage: 'Series', description: 'every work of a franchise' })}</div>
                    </div>
                    <ErrorBoundary>
                      <Suspense fallback={<div className="pending"><Loading/></div>}>
                        <Graph franchise={franchise} currentUris={currentUris} route={route}/>
                      </Suspense>
                    </ErrorBoundary>
                    <button type="button" className="close" aria-label={intl.formatMessage({ id: 'Close', defaultMessage: 'Close' })} onClick={() => setOpen(false)}>
                      <X/>
                    </button>
                  </div>
                </FloatingFocusManager>
              </FloatingOverlay>
            </FloatingPortal>
          )
          : undefined
      }
    </>
  )
}

export default MediaFranchise
