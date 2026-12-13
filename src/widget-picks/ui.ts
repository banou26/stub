import { css } from '@emotion/react'

/** The heights Social keeps a widget's frame between; a taller widget is cut. */
export const MIN_HEIGHT = 120
export const MAX_HEIGHT = 640

/** The tallest the widget's document gets: 640 px less what Social's frame takes of it, which `useFit` learns. */
export const FULL_HEIGHT = `calc(${MAX_HEIGHT}px - var(--frame-extra, 0px))`

// Sizes are in rem, so a viewer's own larger text (a browser's text size, not its zoom) reaches every word; the root's
// is the browser's, 16 px unless the viewer changed it, and 0.8125rem is Social's 13 px
export const globalStyle = css`
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; background: var(--bg); color: var(--text); }
  body { font: 0.8125rem/1.45 system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  /* a title in its own direction (dir=auto) lines up with the page's start, so a Latin title stays beside its cover in a
     right to left page. Physical on purpose: start and end follow the title's own direction, and match-parent does not
     reach the text of a line clamp in Chromium (measured 2026-12-13, 9.6 px off its edge) */
  html[dir='rtl'] [dir='auto'] { text-align: right; }
  button, input { font: inherit; color: inherit; }
`

/** A button of at least 44 by 44 px: plain, `primary` in the page's accent, or `quiet` with no frame. */
export const buttonStyle = css`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-block-size: 44px;
  min-inline-size: 44px;
  padding-block: 0;
  padding-inline: 14px;
  border-radius: 8px;
  border: 1px solid var(--control);
  background: var(--raised);
  color: var(--text);
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  @media (hover: hover) { &:hover { border-color: var(--text); } }
  &[aria-disabled='true'] { color: var(--muted); border-color: var(--line); cursor: default; }
  &.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
  &.quiet { background: transparent; border-color: transparent; color: var(--muted); }
  @media (hover: hover) { &.quiet:hover { color: var(--text); border-color: transparent; } }
  &.primary[aria-disabled='true'] { background: var(--raised); border-color: var(--line); color: var(--muted); }
  svg { inline-size: 18px; block-size: 18px; flex: none; }
`
