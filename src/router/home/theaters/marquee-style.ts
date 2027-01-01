import { css } from '@emotion/react'

// The hero and its controls keep their own styles, which land after these, so each rule on them outranks theirs by a class.
export const marqueeStyle = css`
  /* the shelves' own edge, so the title, its buttons and the posters under them stand on one line */
  --start: 10rem;
  --end: clamp(3rem, 4vw, 10rem);
  --between: clamp(2.4rem, 4vw, 6rem);
  --aside: clamp(22rem, 24vw, 42rem);
  --height: clamp(36rem, min(100vw / 1.8, 64svh), 96rem);
  --clear: 10rem;
  --dim: 0.5;
  --fade: 58%;
  --column: 3;
  --rows: 2;
  --lines: 3;

  /* The largest type at which the title fills one, two, three or four lines of the room it has. Measured on Montserrat's
     capitals, 0.84em a letter also pays for the uneven ends of the lines, and 0.82em keeps the longest word whole. */
  --measure: calc(100vw - var(--start) - var(--end) - var(--aside) - var(--between));
  --block: calc(var(--height) * 0.3);
  --across: calc(var(--measure) / var(--length) / 0.84);
  --type: max(
    min(var(--across), var(--block)),
    min(var(--across) * 2, var(--block) / 2),
    min(var(--across) * 3, var(--block) / 3),
    min(var(--across) * 4, var(--block) / 4)
  );

  position: relative;
  display: grid;
  grid-template:
    [art] minmax(var(--clear), 1fr)
    [title] auto
    [rail] 3.2rem
    [board facts] minmax(2.1rem, auto)
    [copy] minmax(calc(var(--lines) * 2.33rem), auto)
    / auto auto minmax(0, 1fr) [aside] var(--aside);
  min-height: calc(var(--stub-header-height) + var(--height));
  padding-block: var(--stub-header-height) 2.4rem;
  padding-inline: var(--start) var(--end);
  background: #0f0f0f;
  color: #fff;
  touch-action: pan-y pinch-zoom;
  /* Tab goes as the eye does, where the browser can */
  reading-flow: grid-rows;

  /* the trailer opens the screen towards its own 16:9, and the title makes room for it */
  &:has(.player) {
    --height: max(36rem, min(100vw * 9 / 16 + 11rem, 100svh - var(--stub-header-height) - 9rem));
    --block: 4.8rem;
    --dim: 0;
  }

  /* the hero once it has waited and found no title */
  &:is(:has(h1:empty), :not(:has(.theater))) {
    display: block;
    min-height: 0;
    padding-block-end: 0;
    > :is(.pictures, .panel, .controls) { display: none; }
  }

  /* One grid places the hero's own parts and the ones around them. Each is positioned, so they paint in document order:
     the pictures, the trailer, its shade, then the words. */
  .panel, .controls, .theater, .theater .player-wrapper, .theater .information { display: contents; }
  .theater .information > *, .facts, .rail { position: relative; }

  .pictures, .theater .player-wrapper .player, .theater .player-wrapper .shadow {
    position: absolute;
    grid-row: art / board;
    inset: 0;
    height: auto;
  }

  .pictures { overflow: hidden; }

  .picture, .picture img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .picture img {
    object-fit: cover;
    object-position: center 22%;
  }

  /* artwork that is only a cover stands at the end of the screen, over itself out of focus */
  .picture .ground {
    inset: -10%;
    width: 120%;
    height: 120%;
    filter: blur(3.2rem) brightness(0.45);
  }

  .picture .upright {
    inset-inline: auto 0;
    width: 46%;
    mask-image: linear-gradient(to var(--inline-end, right), transparent, #000 45%);
  }

  /* small white words keep 4.5 to 1 here over a white picture, and its last line is the page's own colour */
  .theater .player-wrapper .shadow {
    background: linear-gradient(
      to top,
      #0f0f0f,
      rgb(15 15 15 / 0.9) 3.2rem,
      rgb(15 15 15 / 0.66) 11rem,
      rgb(15 15 15 / 0.3) 18rem,
      rgb(15 15 15 / 0) 27rem
    );
  }

  .theater .player-wrapper.still::before { content: none; }

  /* The title's shade rises with its lines and leaves the far side of the picture in the light: 3 to 1 for its large
     letters over white, as far as they reach. */
  .theater .player-wrapper + .information.information::before {
    content: '';
    position: absolute;
    z-index: auto;
    grid-row: title / board;
    inset: -10rem 0 0;
    background: linear-gradient(to top, rgb(15 15 15 / var(--dim)) calc(100% - 10rem), rgb(15 15 15 / 0));
    mask-image: linear-gradient(to var(--inline-end, right), #000 var(--fade), transparent);
    pointer-events: none;
  }

  .theater .information { text-shadow: none; }

  .theater .information .title {
    grid-area: title / 1 / auto / aside;
    margin: 0;
    /* a capital's own side bearing, which at this size sets it off the line below */
    margin-inline: -0.05em var(--between);
    font-size: clamp(2.2rem, min(var(--type), var(--measure) / var(--word) / 0.82), 18rem);
    font-weight: 800;
    line-height: 0.94;
    letter-spacing: -0.035em;
    text-transform: uppercase;
    text-wrap: balance;
    text-shadow: 0 0.03em 0.5em rgb(15 15 15 / 0.4);
  }

  /* scripts that stack their marks, or whose letters fill their whole square */
  .theater .information .title:is(:lang(ar), :lang(he), :lang(hi), :lang(ja), :lang(ko), :lang(th), :lang(vi), :lang(zh)) {
    line-height: 1.14;
    letter-spacing: 0;
  }

  .theater .information .title > a {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 5;
    overflow: hidden;
    /* room for the accent of a capital and the foot of a comma */
    padding-block: 0.14em 0.06em;
    unicode-bidi: plaintext;
    text-align: -webkit-match-parent;
    text-align: match-parent;

    &:focus-visible { outline-offset: 0.4rem; }
  }

  .theater .information .title > .pending {
    width: min(100%, 6em);
    height: 0.74em;
    margin-block-end: 0.12em;
  }

  /* the title stands on it, and its lit length is the title's place among the others */
  .rail {
    grid-area: rail / 1 / auto / -1;
    display: flex;
    height: 2.4rem;

    button {
      flex: 1 1 0;
      display: flex;
      align-items: center;
      min-width: 0;
      padding: 0 0.2rem;
      border: 0;
      background: none;
      cursor: pointer;

      &:first-of-type { padding-inline-start: 0; }
      &:last-of-type { padding-inline-end: 0; }

      &::before {
        content: '';
        flex: 1;
        border-block-start: 1px solid rgb(255 255 255 / 0.42);
      }

      &:hover::before { border-color: #fff; }
      &:focus-visible { outline: 2px solid #fff; outline-offset: -1px; }

      &[aria-selected='true'] { flex-grow: 3.5; }
      &[aria-selected='true']::before { border-width: 3px; border-color: #fff; }
    }
  }

  .theater .information .actions {
    grid-area: board / 1 / span var(--rows);
    display: flex;
    min-width: 16.8rem;
    height: 4.8rem;
    border-radius: 0.6rem;

    &:empty { background: rgb(255 255 255 / 0.1); }

    > .play {
      flex: 1;
      height: 100%;
      font-size: 1.6rem;
      white-space: nowrap;
    }
  }

  .theater .information .player-controls {
    grid-area: board / 2 / span var(--rows);
    align-self: start;
    gap: 0.4rem;
    margin-inline-start: 1.2rem;
    padding: 0;

    /* the volume's slider opens into room already kept for it, rather than push the words along */
    &:has(.volume-icon) { min-width: 17rem; }

    .icon-outline { display: none; }
    .icon-body { width: 2.4rem; height: 2.4rem; }

    > .playback, .volume-icon {
      width: 4.8rem;
      height: 4.8rem;
      border-radius: 50%;

      &:hover { background: rgb(255 255 255 / 0.16); }
    }

    > .playback.start-trailer {
      width: auto;
      height: 4.8rem;
      padding-inline: 1.6rem 1.8rem;
      border-color: rgb(255 255 255 / 0.4);
      border-radius: 0.6rem;
      background: none;
      white-space: nowrap;

      &:hover { border-color: #fff; background: rgb(255 255 255 / 0.1); }
    }
  }

  .facts {
    grid-area: facts / var(--column) / auto / -1;
    margin-inline-start: var(--between);
    overflow: hidden;
    font-size: 1.35rem;
    font-weight: 600;
    line-height: 2.1rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .theater .information .short-description {
    grid-area: copy / var(--column) / auto / -1;
    width: auto;
    max-width: min(78ch, 100% - var(--between));
    max-height: calc(var(--lines) * 1.55em);
    margin: 0;
    margin-inline-start: var(--between);
    font-size: 1.5rem;
    line-height: 1.55;
    color: rgb(255 255 255 / 0.76);
  }

  /* Each button is a whole side of the picture, down to the rail: what lies outside the title's line before it, and
     everything beside the title after it. */
  .turn {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: flex-end;
    width: 100%;
    height: 100%;
    padding: 0 0 1.4rem;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
    user-select: none;
    -webkit-touch-callout: none;
    -webkit-tap-highlight-color: transparent;

    &:focus-visible { outline: none; }
    &:focus-visible .ring { outline: 2px solid #fff; outline-offset: 3px; }
  }

  .previous {
    grid-area: art / auto / rail / 1;
    justify-content: center;
  }

  .next {
    grid-area: art / aside / rail / auto;
    gap: 1.6rem;
    padding-inline-end: var(--end);
  }

  .ring {
    flex: none;
    display: grid;
    place-items: center;
    width: 4.4rem;
    height: 4.4rem;
    border: 1px solid rgb(255 255 255 / 0.45);
    border-radius: 50%;
    background: rgb(15 15 15 / 0.45);
  }

  @media (hover: hover) {
    .turn:hover .ring { border-color: #fff; background: #fff; color: #0f0f0f; }
  }

  .cue {
    flex: 1;
    min-width: 0;

    .word {
      display: block;
      margin-block-end: 0.2rem;
      font-size: 1.25rem;
      font-weight: 600;
      color: rgb(255 255 255 / 0.8);
    }

    .name {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      overflow: hidden;
      font-size: 1.6rem;
      font-weight: 700;
      line-height: 1.3;
      overflow-wrap: anywhere;
    }
  }

  .said {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  @media (max-height: 720px) { --lines: 2; }

  @media (max-width: 768px) {
    --start: 1.5rem;
    --end: 1.5rem;
    --between: 0rem;
    --aside: 0rem;
    --height: clamp(44rem, 60svh, 54rem);
    --block: 12rem;
    --clear: 12rem;
    --fade: 100%;
    --column: 1;
    --rows: 1;
    --lines: 2;
    grid-template:
      [art] minmax(var(--clear), 1fr)
      [title] auto
      [rail] 3rem
      [board] auto
      [facts] auto
      [copy] minmax(calc(var(--lines) * 2.33rem), auto)
      [cue] auto
      / minmax(0, 1fr) minmax(0, 1fr) [aside];
    padding-block-end: 0;

    /* 16:9 from the header to the foot of the rail */
    &:has(.player) {
      --height: 0rem;
      --clear: calc(100vw * 9 / 16 - 7rem);
    }

    .picture .ground { display: none; }
    .picture .upright { width: 100%; mask-image: none; }

    /* twelve equal lengths of 24 px at 320 */
    .rail { height: 3rem; }
    .rail button[aria-selected='true'] { flex-grow: 1; }

    .theater .information .actions {
      min-width: 0;

      > .play {
        padding-inline: 1.2rem;
        font-size: 1.5rem;
        line-height: 1.2;
        text-align: center;
        white-space: normal;
      }
    }

    .theater .information .player-controls {
      margin-inline-start: 1rem;

      &:has(.volume-icon) { min-width: 0; }

      > .playback.start-trailer {
        width: 100%;
        padding-inline: 1rem;
        font-size: 1.4rem;
        line-height: 1.2;
        white-space: normal;
      }
    }

    .facts { margin-block-start: 1.2rem; }

    /* a swipe and the rail go back */
    .previous { display: none; }

    .next {
      position: relative;
      grid-area: cue / 1 / auto / -1;
      align-items: center;
      height: auto;
      padding: 0.8rem 0 0.4rem;
    }

    .cue {
      display: flex;
      align-items: baseline;
      gap: 0.8rem;

      .word { flex: none; }
      .name { -webkit-line-clamp: 1; font-size: 1.5rem; }
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    --glide: 0.55s cubic-bezier(0.2, 0.7, 0.2, 1);
    transition: min-height var(--glide);
    .wing { transition: clip-path var(--glide); }
    .rail button { transition: flex-grow var(--glide); }
    .ring { transition: background-color 0.2s, border-color 0.2s, color 0.2s; }
  }
`
