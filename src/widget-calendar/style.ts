import { css } from '@emotion/react'

const buttons = css`
  button, input {
    font: inherit;
    color: inherit;
    background: transparent;
    border: 1px solid transparent;
    border-radius: 0.8rem;
    min-width: 4.4rem;
    min-height: 4.4rem;
    box-sizing: border-box;
  }

  button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
    cursor: pointer;
    overflow-wrap: anywhere;

    &:hover { background: var(--cal-hover); }
    &:disabled { opacity: 0.45; cursor: default; }
    &:disabled:hover { background: transparent; }
  }
`

/**
 * The bar over the list, on the tile's own surface: the settings button, named by the range and the filters, then the
 * Rows and Calendar switch. It folds as the frame narrows, measured in rem so larger text folds it sooner: the
 * switch's words first, then the filters under the range.
 */
export const barStyle = css`
  ${buttons}
  flex: none;
  display: flex;
  align-items: center;
  gap: 0.8rem;
  min-height: 5.2rem;
  min-width: 0;

  .settings {
    flex: 0 1 auto;
    justify-content: flex-start;
    min-width: 4.4rem;
    padding-inline: 1rem 1.2rem;
    text-align: start;
    gap: 1rem;
  }

  /* icons in rem, so they grow with a person's text as the words beside them do */
  .settings svg { flex: none; width: 1.8rem; height: 1.8rem; }
  .settings span { min-width: 0; }

  strong, small {
    display: block;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    line-height: 1.8rem;
  }

  strong { font-size: 1.4rem; font-weight: 700; }
  small { font-size: 1.2rem; font-weight: 500; color: var(--cal-dim); }

  .views {
    flex: none;
    margin-inline-start: auto;
    display: flex;
    gap: 0.2rem;
    padding: 0.2rem;
    border: 1px solid var(--cal-line);
    border-radius: 1rem;
  }

  .views button { font-size: 1.3rem; font-weight: 500; padding-inline: 1rem; color: var(--cal-dim); }
  .views svg { flex: none; width: 1.7rem; height: 1.7rem; }
  .views button[aria-pressed='true'] { background: var(--cal-sel); color: var(--cal-ink); font-weight: 600; }

  @container frame (max-width: 64rem) {
    .views span { display: none; }
    .views button { padding-inline: 0; }
  }

  @container frame (max-width: 26rem) {
    small { display: none; }
  }
`

/**
 * The settings in place of the list: Cancel, Reset and Save stay over the choices while these scroll, and in a frame
 * too short for both the whole panel scrolls, so the three are always in reach. A scrolling box clips at its padding
 * box, and focus scrolls a control only to its edge: the panel reaches into the frame's padding on both sides, and the
 * scroll padding of what scrolls keeps the focus rings whole.
 */
export const editorStyle = css`
  ${buttons}
  flex: 1;
  min-height: 0;
  margin-inline: -0.6rem;
  padding-inline: 0.6rem;
  scroll-padding-block: 0.6rem;
  display: flex;
  flex-direction: column;
  font-size: 1.3rem;
  font-weight: 600;

  .actions {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
    padding-block: 0.4rem 0.8rem;
    border-block-end: 1px solid var(--cal-line);
  }

  .actions button { padding-inline: 1.2rem; }
  .actions .cancel { padding: 0; }
  .cancel svg { width: 1.8rem; height: 1.8rem; }

  .save {
    margin-inline-start: auto;
    padding-inline: 1.6rem;
    background: var(--cal-button);
    color: var(--cal-button-ink);

    &:hover, &:disabled:hover { background: var(--cal-button); }
  }

  .fields {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scroll-padding-block: 0.6rem;
    padding-block-end: 0.8rem;
  }

  @container frame (max-height: 20rem) {
    & { overflow-y: auto; }
    .fields { flex: none; overflow: visible; }
  }

  fieldset {
    padding: 0;
    margin: 1.6rem 0.4rem;
    min-width: 0;
    border: none;
  }

  legend { padding: 0; margin-block-end: 0.8rem; font-size: 1.4rem; }

  .options, .dates { display: flex; flex-wrap: wrap; gap: 0.6rem; }

  /* as FKN's own segmented control: an unchosen choice in the dim ink and edged, a chosen one in the ink, heavier, on
     the selection ground with a 3 to 1 edge and a check mark, so the two never read alike by colour alone */
  .options button {
    padding-inline: 1.3rem;
    border-color: var(--cal-line);
    border-radius: 2.2rem;
    color: var(--cal-dim);
    font-weight: 500;
  }

  .options button[aria-pressed='true'] {
    color: var(--cal-ink);
    font-weight: 600;
    background: var(--cal-sel);
    border-color: var(--cal-strong);
  }

  .options button[aria-pressed='true']::before {
    content: '';
    flex: none;
    width: 0.5rem;
    height: 0.9rem;
    margin-inline: 0.1rem 0.3rem;
    border: solid currentColor;
    border-width: 0 0.2rem 0.2rem 0;
    transform: translateY(-0.1rem) rotate(45deg);
  }

  .dates { margin-block-start: 1.2rem; gap: 1rem; }
  .dates label { display: grid; gap: 0.5rem; min-width: 0; color: var(--cal-dim); }
  input { padding-inline: 1rem; background: var(--cal-well); color: var(--cal-ink); border-color: var(--cal-line); min-width: 0; max-width: 100%; }
  [role='alert'] { color: var(--cal-alert); }
`
