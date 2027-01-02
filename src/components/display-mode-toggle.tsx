import type { DisplayMode } from '../router/search/display'

import { css } from '@emotion/react'
import { Grid2x2, Grid3x2, LayoutList } from 'lucide-react'
import { defineMessages, useIntl } from 'react-intl'

import { DISPLAY_MODES } from '../router/search/display'

const ICONS = { grid: Grid3x2, card: Grid2x2, list: LayoutList } as const

// here rather than in search/display.ts, which a Playwright spec imports in Node, where react-intl finds no React
const LABELS = defineMessages({
  grid: { id: 'Covers#result layout', defaultMessage: 'Covers', description: 'result layout' },
  card: { id: 'Cards#result layout', defaultMessage: 'Cards', description: 'result layout' },
  list: { id: 'List#result layout', defaultMessage: 'List', description: 'result layout' },
})

/** The look of a row of buttons of which one is pressed, as this control draws it. */
export const segmented = css`
  display: inline-flex;
  gap: 0.4rem;
  padding: 0.4rem;
  border-radius: 0.6rem;
  background: var(--stub-control, rgba(255, 255, 255, 0.05));

  button {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 3.4rem;
    height: 3.4rem;
    border: none;
    border-radius: 0.4rem;
    background: transparent;
    color: var(--stub-muted, rgba(255, 255, 255, 0.45));
    cursor: pointer;
    transition: background 0.15s, color 0.15s;
  }

  button:hover { color: var(--stub-text, #fff); }

  button[aria-pressed="true"] {
    background: var(--stub-hover, rgba(255, 255, 255, 0.12));
    color: var(--stub-text, #fff);
  }
`

/** The layouts, all three unless `modes` names fewer, as the segmented control that picks between them. */
const DisplayModeToggle = ({ mode, modes = DISPLAY_MODES, onChange }: { mode: DisplayMode, modes?: readonly DisplayMode[], onChange: (mode: DisplayMode) => void }) => {
  const intl = useIntl()
  return (
    <div css={segmented} role="group" aria-label={intl.formatMessage({ id: 'Result layout', defaultMessage: 'Result layout' })}>
      {modes.map(value => {
        const Icon = ICONS[value]
        const label = intl.formatMessage(LABELS[value])
        return (
          <button
            key={value}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={mode === value}
            onClick={() => onChange(value)}
          >
            <Icon size={18}/>
          </button>
        )
      })}
    </div>
  )
}

export default DisplayModeToggle
