import { css } from '@emotion/react'

/**
 * My list's row of status pills: `.tab` buttons, one `aria-pressed` and drawn white, each with an optional `.count`.
 * The release calendar's filter is the same control.
 */
export const statusTabs = css`
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;

  .tab {
    display: flex;
    gap: 0.6rem;
    padding: 0.5rem 1.3rem;
    border-radius: 2rem;
    border: 1px solid rgba(255, 255, 255, 0.15);
    background: transparent;
    color: rgba(255, 255, 255, 0.6);
    font-size: 1.4rem;
    font-family: inherit;
    cursor: pointer;
  }

  .tab:hover { color: rgba(255, 255, 255, 0.9); }
  .tab .count { font-variant-numeric: tabular-nums; opacity: 0.6; }

  .tab[aria-pressed='true'] {
    background: #fff;
    color: #000;
    border-color: #fff;
  }
`
