import { css } from '@emotion/react'
import { Expand, GripHorizontal, PictureInPicture2, X } from 'lucide-react'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { layer } from '../../layers'

export type WatchViewport = {
  docked: boolean
  path: string
  minimize: () => void
  expand: () => void
  close: () => void
}

export const miniplayerStyle = css`
  &[data-miniplayer] {
    position: fixed;
    z-index: ${layer.miniplayer};
    inset-inline-end: 12px;
    bottom: max(12px, env(safe-area-inset-bottom));
    width: min(432px, calc(100vw - 24px), max(192px, calc((100dvh - var(--stub-header-height, 6rem) - 78px) * 16 / 9)));
    padding: 0;
    border-radius: 1rem;
    background: var(--stub-surface, #17171a);
    box-shadow: 0 0 0 1px var(--stub-edge, #ffffff30), 0 8px 32px #0009;
    overflow: hidden;

    .watch-body, .watch-container > .watch-info { display: none; }
    .watch-container { max-height: none; }
    .stage:not(:fullscreen) > .player-container {
      min-height: 0;
      max-height: calc(100dvh - var(--stub-header-height, 6rem) - var(--fkn-inset-top, 0px) - 60px);
    }
  }

  .mini-bar {
    display: flex;
    align-items: center;
    padding-inline: 4px;
    order: -1;
  }
  .mini-bar button, .minimize {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border: none;
    border-radius: .6rem;
    padding: 0;
    font: inherit;
    font-size: 1.35rem;
    background: transparent;
    color: var(--stub-text, #fff);
    cursor: pointer;
    &:hover { background: var(--stub-hover, #ffffff1f); }
    &:focus-visible { outline: 2px solid currentColor; outline-offset: -3px; }
  }
  .minimize {
    height: 4rem;
    width: 4rem;
    border: 1px solid var(--stub-edge, #ffffff30);
    background: var(--stub-control, #ffffff0d);
  }
  .minimize:disabled { visibility: hidden; }
  .mini-bar .move {
    flex: 1;
    min-width: 0;
    justify-content: flex-start;
    gap: 8px;
    padding-inline: 8px;
    touch-action: none;
    cursor: grab;
    &:active { cursor: grabbing; }
    svg { flex: none; opacity: .75; }
    bdi { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  }
`

const place = (dock: HTMLElement, x: number, y: number) => {
  const top = Math.max(0, document.querySelector('header')?.getBoundingClientRect().bottom ?? 0)
  const edge = (size: number, at: number, start = 0) => Math.min(size - 8, Math.max(start + 8, at))
  dock.style.inset = `${edge(innerHeight - dock.offsetHeight, y, top)}px auto auto ${edge(innerWidth - dock.offsetWidth, x)}px`
}

const arrows: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}

export const MiniplayerBar = ({ title, viewport }: { title: string, viewport: WatchViewport }) => {
  const intl = useIntl()
  const drag = useRef<{ x: number, y: number, left: number, top: number } | undefined>(undefined)
  const grip = useRef<HTMLButtonElement>(null)
  const previous = useRef<HTMLElement | undefined>(undefined)
  const move = intl.formatMessage({ id: 'Move miniplayer', defaultMessage: 'Move miniplayer' })
  const expand = intl.formatMessage({ id: 'Expand miniplayer', defaultMessage: 'Expand miniplayer' })
  const close = intl.formatMessage({ id: 'Close', defaultMessage: 'Close' })

  useLayoutEffect(() => {
    const dock = grip.current!.closest<HTMLElement>('[data-miniplayer]')!
    const remember = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement && !dock.contains(event.target)) previous.current = event.target
    }
    const keepVisible = () => place(dock, dock.offsetLeft, dock.offsetTop)
    const observer = new ResizeObserver(keepVisible)
    observer.observe(dock)
    const header = document.querySelector('header')
    if (header) observer.observe(header)
    window.addEventListener('resize', keepVisible)
    document.addEventListener('focusin', remember)
    grip.current?.focus({ preventScroll: true })
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', keepVisible)
      document.removeEventListener('focusin', remember)
      dock.style.removeProperty('inset')
    }
  }, [])

  return (
    <div className="mini-bar">
      <button
        ref={grip} type="button" className="move" aria-label={move} title={move}
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
        onKeyDown={event => {
          const direction = arrows[event.key]
          if (!direction || event.ctrlKey || event.altKey || event.metaKey) return
          event.preventDefault()
          const dock = event.currentTarget.closest<HTMLElement>('[data-miniplayer]')!
          const step = event.shiftKey ? 64 : 16
          place(dock, dock.offsetLeft + direction[0] * step, dock.offsetTop + direction[1] * step)
        }}
        onPointerDown={event => {
          if (event.button !== 0 || !event.isPrimary) return
          const dock = event.currentTarget.closest<HTMLElement>('[data-miniplayer]')!
          drag.current = { x: event.clientX, y: event.clientY, left: dock.offsetLeft, top: dock.offsetTop }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={event => {
          const start = drag.current
          if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return
          const dock = event.currentTarget.closest<HTMLElement>('[data-miniplayer]')!
          place(dock, start.left + event.clientX - start.x, start.top + event.clientY - start.y)
        }}
        onLostPointerCapture={() => { drag.current = undefined }}
      >
        <GripHorizontal size={17} aria-hidden="true"/><bdi>{title}</bdi>
      </button>
      <button type="button" aria-label={expand} title={expand} onClick={viewport.expand}><Expand size={18} aria-hidden="true"/></button>
      <button type="button" aria-label={close} title={close} onClick={() => {
        viewport.close()
        const target = previous.current?.isConnected ? previous.current : document.querySelector<HTMLElement>('header a[href]')
        target?.focus({ preventScroll: true })
      }}><X size={20} aria-hidden="true"/></button>
    </div>
  )
}

export const Minimize = ({ label, onClick, disabled }: { label: string, onClick: () => void, disabled: boolean }) => (
  <button type="button" className="minimize" aria-label={label} title={label} onClick={onClick} disabled={disabled}>
    <PictureInPicture2 size={20} aria-hidden="true"/>
  </button>
)
