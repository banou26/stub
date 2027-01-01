import { css, keyframes } from '@emotion/react'

const appear = keyframes`
  from { opacity: 0; }
`

// The hero and the rows keep their own styles, which land after these, so each rule here outranks theirs by its classes.
export const cinemaStyle = css`
  --gutter: clamp(1.6rem, 4.4vw, 8rem);
  --copy: clamp(30rem, 29vw, 46rem);
  --between: clamp(3.2rem, 6vw, 12rem);
  --measure: calc(100vw - 2 * var(--gutter));
  --frame: clamp(10rem, 13.4svh, 15rem);
  --caption: 7rem;
  padding-block-start: var(--stub-header-height);

  .screen { position: relative; }
  /* the hero once it has waited and found no title */
  .screen:not(:has(.theater)), .screen:has(h1:empty) { display: none; }

  .picture {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: #141414;
  }

  .picture img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 20%;
  }

  .screen .theater {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    height: auto;
    /* CinemaScope's 2.39 to 1, or less where the strip and the tabs under it would not fit the window */
    min-height: clamp(38rem, 100svh - 32rem, max(100vw / 2.39, 56rem));

    .player-wrapper {
      inset: 0;
      height: 100%;
      /* .picture draws it */
      background-image: none !important;
    }

    .player-wrapper.still::before { content: none; }

    .player-wrapper .shadow {
      height: 12rem;
      background: linear-gradient(to top, #0f0f0f, rgba(15, 15, 15, 0));
    }

    .information {
      position: relative;
      inset: auto;
      display: flex;
      flex-flow: row wrap;
      align-items: center;
      justify-content: flex-start;
      gap: 1.6rem 1.2rem;
      width: 100%;
      max-width: none;
      height: auto;
      max-height: none;
      margin: 0;
      padding: 0 var(--gutter) 3.2rem;
      text-shadow: none;
      /* Tab goes as the eye does, where the browser can: Play, then the trailer's controls */
      reading-flow: flex-visual;
    }

    /* over the shade, which is positioned too */
    .information > * { position: relative; }

    /* It rises with the title, so white words keep 4.5 to 1 over a white picture however many lines they take. */
    .player-wrapper + .information::before {
      content: '';
      position: absolute;
      inset: -12rem 0 0;
      background: linear-gradient(to top, rgba(15, 15, 15, 0.94), rgba(15, 15, 15, 0.64) calc(100% - 13rem), rgba(15, 15, 15, 0));
      mask-image: none;
      pointer-events: none;
    }

    .title {
      order: 1;
      flex: 1 0 100%;
      margin: 0;
      font-size: clamp(
        2.8rem,
        min(var(--measure) * 0.54 * var(--title-fit), var(--measure) / (var(--title-word) * 0.7), 13svh),
        15rem
      );
      font-weight: 800;
      line-height: 1;
      letter-spacing: -0.035em;
      text-wrap: balance;
    }

    /* scripts that stack their marks */
    .title:is(:lang(ar), :lang(he), :lang(hi), :lang(th), :lang(vi)) {
      line-height: 1.25;
      letter-spacing: 0;
    }

    .title > .pending {
      width: min(100%, 4.6em);
      height: 0.8em;
    }

    .information .short-description {
      order: 2;
      flex: none;
      width: min(100%, 62rem);
      max-height: 6.2em;
      margin: 0;
      margin-inline-end: calc(100% - min(100%, 62rem));
      font-size: 1.6rem;
      line-height: 1.55;
      color: rgba(255, 255, 255, 0.9);
    }

    .actions {
      order: 3;
      display: flex;
      min-width: 16rem;
      height: 4.8rem;
      border-radius: 0.6rem;
    }

    .actions:empty { background: rgba(255, 255, 255, 0.12); }

    .actions > .play {
      flex: 1;
      height: 100%;
      white-space: nowrap;
    }

    .player-controls {
      order: 4;
      gap: 0.4rem;
      padding: 0;
    }

    .player-controls .icon-outline { display: none; }

    .player-controls > .playback, .player-controls .volume-icon {
      width: 4.8rem;
      height: 4.8rem;
      border-radius: 50%;

      &:hover { background: rgba(255, 255, 255, 0.16); }
      .icon-body { width: 2.4rem; height: 2.4rem; }
    }

    .player-controls > .playback.start-trailer {
      width: auto;
      height: 4.8rem;
      padding-inline: 1.8rem 2rem;
      border-color: rgba(255, 255, 255, 0.45);
      border-radius: 0.6rem;
      background: rgba(15, 15, 15, 0.5);

      &:hover { border-color: #fff; background: rgba(15, 15, 15, 0.8); }
    }
  }

  .reel {
    position: relative;
    display: flex;
    /* a button taller than its content centres it, so none is stretched to the longest title */
    align-items: flex-start;
    gap: 0.4rem;
    /* the block padding is room for a frame's focus ring, which a scroller cuts at its edge */
    padding: 0.6rem var(--gutter);
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scroll-padding-inline: var(--gutter);
    scrollbar-width: none;
  }

  .reel > * {
    flex: 1 1 0;
    min-width: 9.2rem;
    max-width: 20rem;
  }

  .reel > .blank {
    height: var(--frame);
    margin-block-end: 4.3rem;
    border-radius: 0;
  }

  .frame {
    display: block;
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    text-align: start;
    color: rgba(255, 255, 255, 0.68);
    cursor: pointer;

    .shot {
      display: block;
      height: var(--frame);
      overflow: hidden;
      border-block-start: 2px solid rgba(255, 255, 255, 0.24);
      background: #1c1c1c;
    }

    .shot img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center 22%;
      opacity: 0.5;
    }

    .frame-title {
      display: -webkit-box;
      margin-block-start: 0.9rem;
      overflow: hidden;
      font-size: 1.25rem;
      font-weight: 600;
      line-height: 1.35;
      overflow-wrap: anywhere;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }

    .facts {
      display: block;
      overflow: hidden;
      font-size: 1.25rem;
      font-weight: 500;
      line-height: 1.35;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: rgba(255, 255, 255, 0.7);
    }

    &:hover, &:focus-visible {
      color: #fff;
      .shot img { opacity: 0.85; }
    }

    &:focus-visible { outline: none; }
    &:focus-visible .shot { outline: 2px solid #fff; outline-offset: 2px; }
  }

  .reel > .frame[aria-selected='true'] {
    flex-grow: 2.4;
    min-width: 22rem;
    max-width: 42rem;
    color: #fff;

    .shot { border-color: #fff; }
    .shot img { opacity: 1; }
    .frame-title { -webkit-line-clamp: 1; }
  }

  .category-bar { padding: 1.2rem var(--gutter) 0; }
  .category-bar > div { gap: 0 clamp(1.6rem, 2.2vw, 3.2rem); }

  .category-bar .tab {
    min-height: 4.4rem;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    color: rgba(255, 255, 255, 0.66);
    font: inherit;
    font-size: 1.5rem;
    font-weight: 600;

    &:hover { color: #fff; }
    &:focus-visible { outline: 2px solid #fff; outline-offset: 3px; }
    &.active { background: none; color: #fff; box-shadow: inset 0 -2px 0 #fff; }
  }

  .programme {
    display: flex;
    flex-direction: column;
    gap: clamp(2.8rem, 3.6vw, 5rem);
    padding-block-start: clamp(2.4rem, 2.8vw, 4rem);
  }

  .shelf:empty { display: none; }
  /* a catalogue's poster has no line of facts under its title */
  .shelf { --caption: 5.2rem; }

  .home-row {
    --card-gutter: var(--gutter);

    h2.title {
      padding: 0;
      font-size: clamp(1.9rem, 1.7vw, 2.6rem);
      line-height: 1.3;
      letter-spacing: -0.015em;
      text-shadow: none;
    }

    & > h2.title {
      margin-block-end: 1.4rem;
      margin-inline-start: var(--gutter);
    }

    & > div:has(> h2.title) { margin-block-end: 1.4rem; }

    h2.title a { gap: 0.4rem; padding: 0; }
    h2.title .more { width: 2.4rem; height: 2.4rem; border: 0; background: none; color: rgba(255, 255, 255, 0.6); }
    h2.title a:hover .more { color: #fff; }

    /* The titles sit under their posters, in the room the scroller keeps below its cards. Draggable adds a box on a
       mouse's page alone. */
    .draggable > .virtual-list, .list-container > .virtual-list {
      padding-block-end: var(--caption);
      scrollbar-width: none;
    }

    .list-container > .pending { margin-block-end: calc(var(--caption) - 0.5rem); }
    .list-container > .pending > * { border-radius: 0.6rem; }

    .list-container > .scroll-button {
      top: calc(50% - var(--caption) / 2);
      width: 4.4rem;
      height: 4.4rem;
      border: 1px solid rgba(255, 255, 255, 0.25);
      border-radius: 50%;
      background: rgba(15, 15, 15, 0.86);

      &.previous { inset-inline-start: 1rem; }
      &.next { inset-inline-end: 1rem; }
      &:hover { background: #0f0f0f; border-color: #fff; }
    }

    @media (hover: hover) {
      .list-container:not(:hover) > .scroll-button:not(:focus-visible) { opacity: 0; }
    }

    .virtual-list .card { overflow: visible; border-radius: 0.6rem; }
    .virtual-list .card > img { border-radius: inherit; }

    .virtual-list .card:not(.link)::after {
      content: '';
      position: absolute;
      inset: 0;
      border-radius: inherit;
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.1);
      pointer-events: none;
    }

    .virtual-list .card:not(.link):hover::after { box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.9); }

    /* inside the poster, which the scroller cuts at its edge, and two tones, to show on any picture */
    .virtual-list .card:not(.link):is(:focus-visible, :has(.title-text:focus-visible))::after {
      box-shadow: inset 0 0 0 3px #fff, inset 0 0 0 5px #0f0f0f;
    }

    .virtual-list .card:focus-visible, .virtual-list .card .title-text:focus-visible { outline: none; }

    .virtual-list .card > :is(.information, .about) {
      position: absolute;
      inset: 100% 0 auto;
      display: block;
      max-height: var(--caption);
      padding: 1rem 0.2rem 0;
      overflow: hidden;
      background: none;
      font-size: 1.4rem;
      text-align: start;
      text-shadow: none;
      /* the card's own link ends at the poster */
      pointer-events: auto;

      .title {
        width: auto;
        max-height: none;
        margin: 0;
        font-size: 1.45rem;
        font-weight: 600;
        line-height: 1.3;
      }

      .title-text > div { max-height: 2.6em; line-height: 1.3; }

      .kind-line { margin: 0.3rem 0 0; font-weight: 500; }
      .facts {
        justify-content: flex-start;
        font-size: 1.25rem;
        line-height: 1.4;
        color: rgba(255, 255, 255, 0.66);
      }
      & > .facts { margin-block-start: 0.3rem; }
    }

    /* Draggable takes the pointer from what it drags, so that letting go of a row opens nothing */
    .draggable.active .card > :is(.information, .about) { pointer-events: none; }

    .virtual-list .card > .bar { border-radius: 0 0 0.6rem 0.6rem; }

    .virtual-list .kind-tag {
      padding: 0.3rem 0.7rem;
      border-radius: 0.4rem;
      background: rgba(15, 15, 15, 0.8);
      font-size: 1.1rem;
    }
  }

  /* these two headings say it for every poster */
  .shelf:is([data-shelf='movies'], [data-shelf='shows']) .virtual-list {
    .kind-tag { display: none; }
    .card > [data-friends] { top: 0.8rem; }
  }

  @media (min-width: 1100px) {
    --measure: calc(100vw - 2 * var(--gutter) - var(--copy) - var(--between));

    .screen .theater .information {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) calc(var(--copy) + var(--between));
      grid-template-areas: 'title title copy' 'play trailer copy';
      gap: 2.8rem 1.2rem;
      reading-flow: grid-rows;
    }

    .screen .theater .title { grid-area: title; }
    .screen .theater .actions { grid-area: play; }
    .screen .theater .player-controls { grid-area: trailer; }

    .screen .theater .information .short-description {
      grid-area: copy;
      align-self: end;
      width: 100%;
      margin: 0;
      padding-inline-start: var(--between);
    }
  }

  /* the picture on top, its foot under the title, and the rest on the page */
  @media (max-width: 768px) {
    --picture: clamp(22rem, 72vw, 44svh);
    --frame: 8rem;
    --caption: 6.6rem;

    .picture { inset: 0 0 auto; height: var(--picture); }

    .screen .theater {
      min-height: 0;
      padding-block-start: calc(var(--picture) - 8rem);

      .player-wrapper { inset: 0 0 auto; height: var(--picture); }
      .player-wrapper .shadow { height: 10rem; }
      .information { gap: 1.2rem 1rem; padding-block-end: 2rem; }
      .information .short-description { max-height: 4.5em; font-size: 1.5rem; line-height: 1.5; }
      .actions { flex: 1 1 auto; min-width: 12.8rem; min-height: 4.8rem; height: auto; }
      .actions > .play {
        flex-basis: auto;
        height: auto;
        padding-inline: 1.2rem;
        font-size: 1.4rem;
        white-space: normal;
        overflow-wrap: anywhere;
        text-align: center;
      }
      .player-controls { max-width: 100%; }
      .player-controls > .playback.start-trailer { padding-inline: 1.2rem 1.4rem; font-size: 1.4rem; }
    }

    .reel { scroll-snap-type: x proximity; }

    .reel > *, .reel > .frame[aria-selected='true'] {
      flex: 0 0 clamp(11.2rem, 31vw, 16rem);
      min-width: 0;
      max-width: none;
      scroll-snap-align: center;
    }

    .category-bar .tab { font-size: 1.4rem; }
    .shelf { --caption: 4.8rem; }

    .home-row .virtual-list .card > :is(.information, .about) .title { font-size: 1.3rem; }
    .home-row > h2.title, .home-row > div:has(> h2.title) { margin-block-end: 1.2rem; }
  }

  @media (prefers-reduced-motion: no-preference) {
    .picture img { animation: ${appear} 0.7s ease-out; }
    .reel { scroll-behavior: smooth; }

    .reel > .frame {
      --open: 0.5s cubic-bezier(0.2, 0.7, 0.2, 1);
      transition: flex-grow var(--open), min-width var(--open), max-width var(--open), color 0.2s;
      .shot { transition: border-color 0.3s; }
      .shot img { transition: opacity 0.3s; }
    }

    .home-row .virtual-list .card:not(.link)::after { transition: box-shadow 0.2s; }
    .home-row .list-container > .scroll-button { transition: opacity 0.2s, background 0.2s, border-color 0.2s; }
  }
`
