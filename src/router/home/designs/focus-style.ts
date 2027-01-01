import { css, keyframes } from '@emotion/react'

const appear = keyframes`
  from { opacity: 0; }
`

// The hero and the rows keep their own styles, which land after these, so each rule here outranks theirs by its classes.
export const focusStyle = css`
  --gutter: clamp(1.6rem, 3.9vw, 8.8rem);
  --radius: 0.6rem;
  --quiet: rgb(255 255 255 / 0.66);
  padding-block: calc(var(--stub-header-height) + 1rem) 4rem;

  .category-bar {
    padding-inline: var(--gutter);
    margin-block-end: 1.2rem;
  }

  .category-bar > div { gap: 0 clamp(1.8rem, 2vw, 3rem); }

  .category-bar .tab {
    min-height: 4.4rem;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    color: var(--quiet);
    font: inherit;
    font-size: 1.5rem;
    font-weight: 600;

    &:hover { color: #fff; }
    &:focus-visible { outline: 2px solid #fff; outline-offset: 0.3rem; }
    &.active { background: none; color: #fff; box-shadow: inset 0 -2px 0 #fff; }
  }

  /* the row runs off both sides of the screen */
  .stage { overflow-x: clip; }

  /* Every size follows the row's height, so the covers, the feature and its words keep one proportion on any screen. */
  .set {
    --height: clamp(28rem, min(50svh, 36vw), 64rem);
    --poster: calc(var(--height) * 0.69);
    --gap: clamp(0.8rem, 0.9vw, 1.6rem);
    --step: calc(var(--poster) + var(--gap));
    --caption: 5rem;
    /* how many covers stand between the gutter and the feature, and where that puts the feature */
    --before: 1;
    --start: calc(var(--gutter) + min(var(--before), var(--lead)) * var(--step));
    --feature: min(calc(var(--height) * 2.2), calc(100vw - var(--start) - var(--gap) - var(--poster) * 0.5));
    --copy: clamp(28rem, calc(var(--feature) * 0.46), 56rem);
    --inset: calc(var(--height) * 0.075);
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    touch-action: pan-y pinch-zoom;
  }

  .set > * { grid-area: 1 / 1; }

  .row {
    display: flex;
    gap: var(--gap);
    width: max-content;
    margin-inline-start: calc(var(--start) - var(--lead) * var(--step));
  }

  .slot {
    flex: none;
    display: grid;
    grid-template: var(--height) var(--caption) / minmax(0, 1fr);
    width: var(--poster);
    padding: 0;
    border: 0;
    background: none;
    color: var(--quiet);
    font: inherit;
    text-align: start;
    cursor: pointer;
    user-select: none;
    -webkit-touch-callout: none;
  }

  .slot .print {
    position: relative;
    display: block;
    overflow: hidden;
    border-radius: var(--radius);
  }

  .slot .print:not([aria-hidden]) { background: #171717; }

  /* the further from the feature, the further out of the light */
  .print img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 20%;
    opacity: max(0.4, 0.88 - 0.12 * var(--away));
    pointer-events: none;
  }

  .print:not([aria-hidden])::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.1);
  }

  .name {
    align-self: center;
    overflow: hidden;
    font-size: 1.3rem;
    font-weight: 600;
    line-height: 1.4;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* The open slot is the feature's own frame: the feature lies over it, and its ring shows around the feature. */
  .slot:is(.wide, [aria-selected='true']) {
    width: var(--feature);
    cursor: default;
    .print img, .name { opacity: 0; }
  }

  .slot:focus-visible { outline: none; }
  .slot:focus-visible .print { outline: 2px solid #fff; outline-offset: 0.3rem; }

  @media (hover: hover) {
    .slot[aria-selected='false']:hover {
      color: #fff;
      .print img { opacity: 1; }
    }
  }

  .feature {
    position: relative;
    width: var(--feature);
    height: var(--height);
    margin-inline-start: var(--start);
    pointer-events: none;
  }

  .art {
    position: absolute;
    inset: 0;
    background: #171717;
    clip-path: inset(0 round var(--radius));
  }

  .art img {
    position: absolute;
    inset-block-start: 0;
    height: 100%;
    object-fit: cover;
    object-position: center 20%;
  }

  /* the title's own colours, until its picture has loaded and around artwork that does not fill the slot */
  .art .ground {
    inset: -12%;
    width: 124%;
    height: 124%;
    filter: blur(2.8rem) brightness(0.4);
  }

  /* At its own proportions, a 16:9 picture is never cropped. Only its start dissolves, under the words. */
  .art .still {
    inset-inline-end: 0;
    width: auto;
    max-width: 100%;
    opacity: 0;
    mask-image: linear-gradient(to var(--inline-end, right), transparent, #000 30%);
  }

  .art .still[data-shape] { opacity: 1; }

  /* artwork that is only a cover stands whole beside the words */
  .art .still[data-shape='upright'] {
    inset-block-start: var(--inset);
    inset-inline-end: 9%;
    height: calc(100% - 2 * var(--inset));
    border-radius: var(--radius);
    mask-image: none;
  }

  /* the cover as its slot drew it, which opening dissolves into the picture */
  .art .front {
    inset-inline-start: 0;
    width: var(--poster);
    opacity: 0;
  }

  .feature .theater {
    position: absolute;
    inset: 0;
    height: auto;
    overflow: visible;

    .player-wrapper {
      inset: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      border-radius: var(--radius);
      /* .art draws it */
      background-image: none !important;
    }

    .player-wrapper.still::before, .player-wrapper + .information::before { content: none; }

    .player-wrapper .player {
      inset-inline: auto 0;
      width: min(100%, calc(var(--height) * 16 / 9));
      mask-image: linear-gradient(to var(--inline-end, right), transparent, #000 30%);
    }

    /* white words keep 4.5 to 1 over a white picture, and the title 3 to 1, as far as the copy reaches */
    .player-wrapper .shadow {
      inset: 0;
      height: 100%;
      background:
        linear-gradient(to var(--inline-end, right), rgb(15 15 15 / 0.88), rgb(15 15 15 / 0.76) 34%, rgb(15 15 15 / 0.5) 54%, rgb(15 15 15 / 0) 78%),
        linear-gradient(to top, rgb(15 15 15 / 0.72), rgb(15 15 15 / 0) 56%);
      border-radius: inherit;
      box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.1);
    }

    .information {
      position: absolute;
      inset: 0;
      display: flex;
      flex-flow: row wrap;
      align-content: flex-end;
      align-items: center;
      justify-content: flex-start;
      gap: 0 1rem;
      width: auto;
      max-width: none;
      height: auto;
      max-height: none;
      margin: 0;
      padding: var(--inset);
      text-shadow: none;
      /* Tab goes as the eye does, where the browser can: the title, Play, then the trailer */
      reading-flow: flex-visual;
    }

    .information > * { pointer-events: auto; }

    .title, .information .short-description {
      flex: 0 0 100%;
      padding-inline-end: max(0px, calc(100% - var(--copy)));
    }

    .title {
      order: 1;
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      overflow: hidden;
      margin: 0 0 0.8rem;
      padding-block: 0.06em;
      font-size: clamp(
        2.2rem,
        min(calc(var(--copy) * 3.2 / var(--length)), calc(var(--copy) * 1.45 / var(--word)), calc(var(--height) * 0.115)),
        7.2rem
      );
      font-weight: 800;
      line-height: 1.1;
      letter-spacing: -0.03em;
      text-wrap: balance;
    }

    .title > .pending { width: 100%; height: 1em; }

    .information .short-description {
      order: 2;
      max-height: 4.5em;
      margin: 0 0 1.6rem;
      font-size: clamp(1.4rem, calc(var(--height) * 0.032), 1.8rem);
      line-height: 1.5;
      color: rgb(255 255 255 / 0.86);
    }

    .information .short-description:empty { display: none; }

    /* the picture is what moves now, and the words over it make room */
    @media (min-width: 769px) {
      .player-wrapper:has(.player) + .information .short-description { display: none; }
    }

    .actions {
      order: 3;
      min-width: 12rem;
      height: 4.4rem;
      border-radius: var(--radius);
    }

    .actions:empty { background: rgb(255 255 255 / 0.12); }

    .actions > .play {
      min-width: 100%;
      font-size: 1.5rem;
      white-space: nowrap;
    }

    .information .player-controls {
      order: 4;
      gap: 0.4rem;
      padding: 0;
    }

    .player-controls .icon-outline { display: none; }

    .player-controls > .playback, .player-controls .volume-icon {
      width: 4.4rem;
      height: 4.4rem;
      border-radius: 50%;

      &:hover { background: rgb(255 255 255 / 0.16); }
      .icon-body { width: 2.2rem; height: 2.2rem; }
    }

    .player-controls > .playback.start-trailer {
      width: auto;
      padding-inline: 1.6rem 1.8rem;
      border-color: rgb(255 255 255 / 0.4);
      border-radius: var(--radius);
      background: rgb(15 15 15 / 0.56);
      font-size: 1.5rem;
      white-space: nowrap;

      &:hover { border-color: #fff; background: rgb(15 15 15 / 0.84); }
    }
  }

  /* one line under the whole row: each cover's name, and here the feature's facts and the two steps */
  .bar {
    display: flex;
    align-items: center;
    width: var(--feature);
    height: var(--caption);
    margin-block-start: var(--height);
    margin-inline-start: var(--start);
    pointer-events: none;

    button {
      flex: none;
      display: grid;
      place-items: center;
      width: 4.4rem;
      height: 4.4rem;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: none;
      color: rgb(255 255 255 / 0.8);
      cursor: pointer;
      pointer-events: auto;

      &:hover { background: rgb(255 255 255 / 0.12); color: #fff; }
      &:focus-visible { outline: 2px solid #fff; outline-offset: -2px; }
    }
  }

  .facts {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 1.35rem;
    font-weight: 500;
    line-height: 1.4;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: rgb(255 255 255 / 0.84);
  }

  .said {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  .rows {
    display: flex;
    flex-direction: column;
    gap: clamp(2.8rem, 3vw, 4.4rem);
    padding-block-start: clamp(1.6rem, 1.8vw, 2.8rem);
  }

  .rows .home-row {
    --card-gutter: var(--gutter);

    h2.title {
      padding: 0;
      font-size: clamp(1.9rem, 1.5vw, 2.4rem);
      line-height: 1.3;
      letter-spacing: -0.015em;
      text-shadow: none;
    }

    & > h2.title {
      margin-block-end: 1.2rem;
      margin-inline-start: var(--gutter);
    }

    & > div:has(> h2.title) { margin-block-end: 1.2rem; }

    h2.title a { gap: 0.4rem; padding: 0; }
    h2.title .more { width: 2.4rem; height: 2.4rem; border: 0; background: none; color: var(--quiet); }
    h2.title a:hover .more { color: #fff; }

    .discovery-tabs { font-size: 1.6rem; }

    .virtual-list { scrollbar-width: none; }
    .virtual-list .card, .list-container > .pending > * { border-radius: var(--radius); }

    .virtual-list .card:not(.link)::after {
      content: '';
      position: absolute;
      inset: 0;
      border-radius: inherit;
      box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.1);
      pointer-events: none;
    }

    .virtual-list .card > :is(.information, .about) {
      max-height: none;
      padding: 4rem 1.4rem 1.2rem;
      background: linear-gradient(to top, rgb(15 15 15 / 0.94), rgb(15 15 15 / 0.72) 50%, rgb(15 15 15 / 0));
      text-align: start;
      text-shadow: none;
    }

    .virtual-list .card > .information { align-items: flex-start; }

    .virtual-list .card > :is(.information, .about) .title {
      max-height: none;
      margin: 0;
      font-size: 1.6rem;
      font-weight: 600;
    }

    /* two whole lines, which the clamp reads off this box */
    .virtual-list .title-text > div { max-height: 2.5em; line-height: 1.25; }
    .virtual-list .kind-line { margin: 0.4rem 0 0; font-weight: 500; }

    .virtual-list .kind-tag {
      padding: 0.3rem 0.7rem;
      border-radius: 0.3rem;
      background: rgb(15 15 15 / 0.8);
      font-size: 1.1rem;
    }

    .list-container > .scroll-button {
      width: 4.4rem;
      height: 4.4rem;
      border: 1px solid rgb(255 255 255 / 0.25);
      border-radius: 50%;
      background: rgb(15 15 15 / 0.86);

      &.previous { inset-inline-start: 1rem; }
      &.next { inset-inline-end: 1rem; }
      &:hover { border-color: #fff; background: #0f0f0f; }
    }

    @media (hover: hover) {
      .list-container:not(:hover) > .scroll-button:not(:focus-visible) { opacity: 0; }
    }
  }

  @media (min-width: 3000px) {
    .set { --before: 2; }
  }

  /* the cover before the feature stands half off the screen, which leaves the feature its width */
  @media (max-width: 1023px) {
    .set { --before: 0.45; }
  }

  @media (max-height: 640px) {
    .feature .theater .information .short-description { max-height: 3em; }
  }

  /* A landscape slot has no room beside its neighbours here, so the row stands as three covers with the open one in the
     middle and its words under it. Playing the trailer is what opens it wide. */
  @media (max-width: 768px) {
    padding-block-start: calc(var(--stub-header-height) + 0.4rem);

    .category-bar { margin-block-end: 0.8rem; }
    .category-bar > div { gap: 0 1.6rem; }
    .category-bar .tab { font-size: 1.4rem; }

    .set {
      --height: clamp(24rem, min(48svh, 92vw), 46rem);
      --feature: calc(var(--height) * 0.74);
      --gap: 1rem;
      --caption: 4.8rem;
      --start: calc((100vw - var(--feature)) / 2);
      --copy: calc(100vw - 2 * var(--gutter));
    }

    .set:has(.player) {
      --height: calc((100vw - 2 * var(--gutter)) * 9 / 16);
      --feature: calc(100vw - 2 * var(--gutter));
    }

    .name { opacity: 0; }

    .feature { width: 100%; height: auto; margin: 0; }

    .art {
      inset: 0 auto auto;
      inset-inline-start: var(--start);
      width: var(--feature);
      height: var(--height);
    }

    .art :is(.ground, .still) { display: none; }
    .art .front { width: 100%; opacity: 1; }

    .feature .theater {
      position: relative;
      inset: auto;
      padding-block-start: calc(var(--height) + var(--caption));

      .player-wrapper {
        inset: 0 auto auto;
        inset-inline-start: var(--start);
        width: var(--feature);
        height: var(--height);
      }

      .player-wrapper .player { width: 100%; mask-image: none; }
      .player-wrapper .shadow { background: none; }

      .information {
        position: static;
        justify-content: center;
        gap: 1rem;
        padding: 0 var(--gutter);
        text-align: center;
      }

      .title, .information .short-description { padding-inline-end: 0; }

      .title {
        margin: 0;
        font-size: clamp(2.2rem, min(calc(var(--copy) * 3.2 / var(--length)), calc(var(--copy) * 1.45 / var(--word))), 3.4rem);
      }

      .information .short-description { max-height: 3em; margin: 0 0 0.6rem; font-size: 1.4rem; }

      .actions, .information .player-controls { flex: 1 1 auto; justify-content: center; }
      .player-controls > .playback.start-trailer { flex: 1; }
    }

    .bar {
      width: auto;
      margin-inline: var(--gutter);
      button:first-of-type { order: -1; }
    }

    .facts { text-align: center; }

    .rows .home-row {
      h2.title { font-size: 1.9rem; }
      .virtual-list .card > :is(.information, .about) { padding: 3rem 1rem 0.9rem; }
      .virtual-list .card > :is(.information, .about) .title { font-size: 1.35rem; }
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .category-bar .tab, .slot, .bar button { transition: color 0.2s, background-color 0.2s; }
    .print img { transition: opacity 0.3s; }
    .art .still[data-shape] { animation: ${appear} 0.4s ease-out; }
    .rows .list-container > .scroll-button { transition: opacity 0.2s, background-color 0.2s, border-color 0.2s; }
  }
`
