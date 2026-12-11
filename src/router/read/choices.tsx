import type { ComponentChildren } from 'preact'

import type { Placement } from '@floating-ui/react'

import { css } from '@emotion/react'
import {
  autoUpdate, flip, FloatingFocusManager, FloatingPortal, offset, shift,
  useClick, useDismiss, useFloating, useInteractions, useListNavigation, useRole
} from '@floating-ui/react'
import { Check } from 'lucide-react'
import { useRef, useState } from 'preact/hooks'

import { menuStyle } from '../../components/account-widget'
import { PHONE } from '../../components/reader/strip'

const style = css`
  .item[aria-checked='true'] {
    background: rgba(255, 255, 255, 0.08);
    color: #fff;
    font-weight: 600;
  }

  .item:focus-visible {
    outline: 2px solid rgba(255, 255, 255, 0.8);
    outline-offset: 2px;
  }

  .head {
    padding: 0.6rem 1.1rem 0.8rem;
    font-size: 1.2rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.6);
  }

  .item > .end {
    display: flex;
    margin-inline-start: auto;
    padding-inline-start: 1.6rem;
    font-size: 1.2rem;
    font-weight: 600;
    color: rgba(255, 255, 255, 0.6);
  }

  .item[aria-checked='true'] > .end {
    color: #fff;
  }

  @media (max-width: ${PHONE}px) {
    min-width: 22rem;

    .item {
      min-height: 4.4rem;
      font-size: 1.5rem;
    }
  }
`

/** One of a menu's choices: its `label`, and the `mark` ending it where it is not the one `checked`. */
export type Choice<K extends string = string> = { key: K, label: string, mark?: string, checked: boolean }

/**
 * A control of the reader's, `children` drawn in it and `label` its name and tooltip, opening a menu of `choices` under its
 * `heading` at `placement`, above it unless given, the one checked marked and focused. Picking another calls `onPick` with
 * its key; the menu closes and the focus comes back to the control. With fewer than two choices it opens nothing and is
 * disabled for a screen reader.
 */
export const Choices = <K extends string,>({ label, heading, choices, onPick, placement = 'top', className, children }: {
  label: string
  heading?: string
  choices: readonly Choice<K>[]
  onPick: (key: K) => void
  placement?: Placement
  className: string
  children: ComponentChildren
}) => {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState<number | null>(null)
  const items = useRef<(HTMLElement | null)[]>([])
  const shut = choices.length < 2
  const checked = choices.findIndex(choice => choice.checked)
  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: next => setOpen(next && !shut),
    placement,
    middleware: [offset(12), flip(), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  })
  const { getReferenceProps, getFloatingProps, getItemProps } = useInteractions([
    useClick(context),
    useDismiss(context, { ancestorScroll: true }),
    useRole(context, { role: 'menu', enabled: !shut }),
    useListNavigation(context, { listRef: items, activeIndex: active, selectedIndex: checked, onNavigate: setActive, loop: true }),
  ])
  return (
    <>
      <button ref={refs.setReference} type="button" className={`button ${className}`} aria-label={label} title={label} aria-disabled={shut || undefined} {...getReferenceProps()}>
        {children}
      </button>
      {
        open
          ? (
            <FloatingPortal>
              <FloatingFocusManager context={context} modal={false} initialFocus={Math.max(0, checked)}>
                <div ref={refs.setFloating} style={floatingStyles} css={[menuStyle, style]} {...getFloatingProps()}>
                  {heading ? <div className="head" aria-hidden="true">{heading}</div> : undefined}
                  {choices.map((choice, index) => (
                    <button
                      key={choice.key}
                      ref={element => { items.current[index] = element }}
                      type="button"
                      className="item"
                      {...getItemProps({
                        onClick: () => {
                          setOpen(false)
                          if (!choice.checked) onPick(choice.key)
                        },
                      })}
                      role="menuitemradio"
                      aria-checked={choice.checked}
                    >
                      {choice.label}
                      <span className="end" aria-hidden="true">{choice.checked ? <Check size={16}/> : choice.mark}</span>
                    </button>
                  ))}
                </div>
              </FloatingFocusManager>
            </FloatingPortal>
          )
          : undefined
      }
    </>
  )
}
