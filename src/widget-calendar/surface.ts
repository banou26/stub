import { css } from '@emotion/react'

/**
 * The widget's document. It paints nothing of its own, so the Home tile's surface shows through, and takes FKN's ink,
 * lines and focus ring from fkn-client's ui/src/tokens.ts through light-dark(), light first, so every colour follows
 * the `color-scheme` that scheme.ts sets on the root. Only the list of releases scrolls, and only up and down.
 *
 * The browser paints an opaque canvas behind a frame whose scheme differs from its iframe element's (white behind a
 * light frame in a dark Home, near black behind a dark one in a light Home: Chromium 148, WebKit 26), so every colour
 * here reads on that canvas as well as on the tile it hides.
 */
export const surface = css`
  html, body { background: transparent; }

  html {
    font-size: 62.5%;
    --cal-ink: light-dark(#15181c, #eceef1);
    --cal-dim: light-dark(#4c5461, #a8afb9);
    --cal-line: light-dark(#c8ced6, #343a42);
    /* raised from the tile in both themes: FKN's --f-bg on the light tile, --f-sel on the dark one */
    --cal-well: light-dark(#f3f4f6, #2b3037);
    --cal-strong: light-dark(#737b87, #6d7682);
    --cal-sel: light-dark(#d9dee5, #2b3037);
    --cal-hover: light-dark(#d0d5dc, #343a42);
    --cal-button: light-dark(#15181c, #eceef1);
    --cal-button-ink: light-dark(#f3f4f6, #141619);
    --cal-focus: light-dark(#2a5cab, #7fb0f0);
    /* stub's own orange-red, darkened on light and lightened on dark to read 4.5 to 1 on the tile and on --cal-well */
    --cal-today: light-dark(#a93216, #ff7a5c);
    --cal-cover: light-dark(#c8ced6, #343a42);
    --cal-alert: light-dark(#7c580b, #f2c45a);
  }

  /* the frame's own page sets the system's scheme on its body too */
  body {
    color-scheme: inherit;
    margin: 0;
    font-size: 1.6rem;
    color: var(--cal-ink);
  }

  main {
    box-sizing: border-box;
    height: 100vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding: 0.4rem 0.8rem 0;
    container: frame / size;
  }

  :focus-visible { outline: 2px solid var(--cal-focus); outline-offset: 2px; }

  .scroll {
    flex: 1;
    min-height: 0;
    min-width: 0;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    scrollbar-width: thin;
    scrollbar-color: var(--cal-line) transparent;

    &:focus-visible { outline-offset: -2px; }
  }

  .title:dir(rtl) {
    unicode-bidi: plaintext;
    text-align: -webkit-match-parent;
    text-align: match-parent;
  }

  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { scroll-behavior: auto !important; transition: none !important; }
  }
`
