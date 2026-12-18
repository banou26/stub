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

  /* the last of the fields, a row of its own that leads to the trackers, its chevron pointing on in either direction */
  .to-page {
    justify-content: space-between;
    width: calc(100% - 0.8rem);
    margin: 0.4rem 0.4rem 0.8rem;
    padding-inline: 1.3rem 0.9rem;
    border-color: var(--cal-line);
    border-radius: 1.2rem;
    font-size: 1.4rem;
    text-align: start;
  }

  .to-page svg, .back svg { flex: none; width: 1.8rem; height: 1.8rem; }
  .to-page svg { color: var(--cal-dim); }
  .to-page svg:dir(rtl), .back svg:dir(rtl) { transform: scaleX(-1); }

  /* the trackers' page: the way back and the page's name over its rows, as Month's head is over the month */
  .page-head {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.2rem;
    padding-block: 0.4rem 0.8rem;
    border-block-end: 1px solid var(--cal-line);
  }

  .back { padding-inline: 0.4rem 1.2rem; gap: 0.2rem; color: var(--cal-dim); }

  .page-head h2 {
    margin: 0;
    padding-inline: 0.4rem;
    font-size: clamp(1.6rem, 6cqi, 2.4rem);
    font-weight: 700;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }

  /* the rows flow in columns of at least 26 rem, as the release list's do */
  .trackers {
    margin: 0;
    padding: 0.4rem 0.4rem 0;
    list-style: none;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 26rem), 1fr));
    column-gap: 2.4rem;
  }

  .tracker { container: tracker / inline-size; min-width: 0; }

  .tracker .row {
    display: flex;
    align-items: center;
    gap: 1.2rem;
    min-height: 4.4rem;
    padding-block: 0.8rem;
  }

  /* the control at the row's end, or under the name where both do not fit on one line: in English where the row is
     narrower than about 26 rem, in each language by its own words */
  .rest {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 1.2rem;
  }

  .mark { flex: none; display: flex; width: 2.8rem; height: 2.8rem; }

  .mark img, .mark .letter {
    width: 100%;
    height: 100%;
    border-radius: 0.7rem;
    object-fit: cover;
  }

  .mark .letter {
    display: grid;
    place-items: center;
    background: var(--cal-well);
    border: 1px solid var(--cal-line);
    box-sizing: border-box;
    font-size: 1.3rem;
    font-weight: 700;
  }

  /* each line at the start, a name right to left too, which its own bdi sets left to right */
  .who { flex: 1 1 auto; display: grid; justify-items: start; gap: 0.1rem; min-width: 0; }
  .name { font-size: 1.4rem; font-weight: 700; line-height: 1.3; overflow-wrap: anywhere; }
  .state { font-size: 1.2rem; font-weight: 500; line-height: 1.4; color: var(--cal-dim); overflow-wrap: anywhere; }

  .open {
    flex: none;
    max-width: 100%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
    min-width: 4.4rem;
    min-height: 4.4rem;
    box-sizing: border-box;
    padding-inline: 1.2rem;
    border: 1px solid var(--cal-line);
    border-radius: 0.8rem;
    color: var(--cal-ink);
    font-size: 1.3rem;
    font-weight: 600;
    text-decoration: none;
    overflow-wrap: break-word;

    &:hover { background: var(--cal-hover); }
  }

  .open svg { flex: none; width: 1.4rem; height: 1.4rem; color: var(--cal-dim); }

  /* the smallest rows, at the largest text, leave the mark out so the control keeps its words whole */
  @container tracker (max-width: 16rem) {
    .mark { display: none; }
  }
`
