import { css } from '@emotion/react'

/**
 * The widget's document. It paints no ground and sets no `color-scheme`, so the Home tile shows through and every
 * light-dark() here resolves to FKN's theme, which the frame takes from its iframe element in Home. A root with a scheme
 * of its own gets an opaque canvas behind it wherever that scheme differs from the element's (Chromium 151, Firefox
 * 153, WebKit 26.5, measured 2026-12-18). Ink, dim ink and the focus ring are the properties FKN's sandbox page gives a
 * Home widget frame, with the values of fkn-client's ui/src/tokens.ts where it gives none. FKN's `--fkn-border` is the
 * tile's own edge, 1.1 to 1 on the tile, so lines, selection and the strong border stay the widget's own. Only the list
 * of releases scrolls, and only up and down.
 */
export const surface = css`
  html, body { background: transparent; }

  html {
    font-size: 62.5%;
    --cal-ink: var(--fkn-ink, light-dark(#15181c, #eceef1));
    --cal-dim: var(--fkn-ink-dim, light-dark(#4c5461, #a8afb9));
    /* FKN's --f-track: chips, the switch and the scrollbar edged where FKN's border would vanish on the tile */
    --cal-line: light-dark(#c8ced6, #343a42);
    /* raised from the tile in both themes: FKN's --f-bg on the light tile, --f-sel on the dark one */
    --cal-well: light-dark(#f3f4f6, #2b3037);
    --cal-strong: light-dark(#737b87, #6d7682);
    --cal-sel: light-dark(#d9dee5, #2b3037);
    --cal-hover: light-dark(#d0d5dc, #343a42);
    --cal-button: light-dark(#15181c, #eceef1);
    --cal-button-ink: light-dark(#f3f4f6, #141619);
    --cal-focus: var(--fkn-focus, light-dark(#2a5cab, #7fb0f0));
    /* stub's own orange-red, darkened on light and lightened on dark to read 4.5 to 1 on the tile and on --cal-well */
    --cal-today: light-dark(#a93216, #ff7a5c);
    --cal-cover: light-dark(#c8ced6, #343a42);
    --cal-alert: light-dark(#7c580b, #f2c45a);
    /* the tile under the widget, which a chosen day's number is drawn in, and the month's hairlines, faint on purpose */
    --cal-ground: var(--fkn-surface, light-dark(#e4e7eb, #23272c));
    --cal-hair: var(--fkn-border, light-dark(#dcdfe4, #2a2e34));
  }

  body {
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
