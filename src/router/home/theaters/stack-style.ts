import { css } from '@emotion/react'

export const stackStyle = css`
  --wing: max(7.5vw, 50vw - 69rem);
  --radius: clamp(1.4rem, 1.6vw, 2.4rem);
  padding-block-start: calc(var(--stub-header-height) + clamp(1.2rem, 1.5vw, 2.4rem));
  overflow: clip;
  color: white;

  .stack-stage {
    display: grid;
    grid-template-columns: var(--wing) minmax(0, 1fr) var(--wing);
    gap: clamp(.8rem, 1.2vw, 2rem);
  }
  .stack-main {
    grid-area: 1 / 2;
    touch-action: pan-y pinch-zoom;
    user-select: none;
  }
  .stack-main:only-child { grid-column: 1 / -1; margin-inline: clamp(1.5rem, 4vw, 7rem); }
  .stack-main:only-child > :not(.theater), .stack-main:only-child .theater:has(h1:empty) { display: none; }
  .stack-main .theater {
    overflow: hidden;
    border-radius: var(--radius);
    display: flex;
    align-items: end;
    height: auto;
    min-height: clamp(34rem, 29vw, 49rem);
    background: #222327;
  }
  .stack-main .theater .player-wrapper {
    inset: 0;
    height: 100%;
    background-position: center 32%;
  }
  .stack-main .theater .player-wrapper.still::before,
  .stack-main .theater .shadow,
  .stack-main .theater .player-wrapper + .information::before { display: none; }

  .stack-main .theater .information {
    --fade: clamp(6rem, 8vw, 13rem);
    position: relative;
    inset: auto;
    margin: 0;
    width: 100%;
    max-width: none;
    height: auto;
    max-height: none;
    padding: var(--fade) 3rem clamp(2.2rem, 2.3vw, 3.6rem);
    background: linear-gradient(to top, #08090cf5, #08090ca8 calc(100% - var(--fade)), transparent);
    text-align: center;
    text-shadow: none;
    flex-flow: row wrap;
    gap: 1.2rem;
    align-items: center;
    justify-content: center;
  }
  .stack-main .theater .information .title {
    flex: 0 0 100%;
    min-width: 0;
    order: -2;
    margin: 0;
    font-size: clamp(3.2rem, 3.65vw, 5.8rem);
    line-height: 1.07;
    font-weight: 790;
    letter-spacing: -.045em;
    text-wrap: balance;
    text-align: center;
    overflow-wrap: anywhere;
    text-shadow: 0 .2rem 1.2rem #0005;
  }
  .stack-main .theater .title a {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    max-width: 25ch;
    margin-inline: auto;
    color: inherit;
  }
  .stack-main .theater .title a:hover { text-decoration: underline; text-decoration-thickness: .04em; text-underline-offset: .1em; }
  .stack-main .theater .title .pending { margin-inline: auto; }
  .stack-main .theater .information .short-description {
    order: -1;
    flex: 0 0 100%;
    min-width: 0;
    white-space: normal;
    text-wrap: pretty;
    text-align: center;
    padding-inline: max(0px, 50% - 33rem);
    margin-block: 0 .5rem;
    max-height: 2.8em;
    line-height: 1.4;
    font-size: clamp(1.35rem, 1.12vw, 1.7rem);
    color: #f0f0f0;
    overflow-wrap: anywhere;
  }
  .stack-main .short-description:empty, .stack-main .actions:empty { display: none; }
  .stack-main .theater .information .player-controls,
  .stack-main .theater .information .actions { padding: 0; height: auto; max-width: 100%; }
  .stack-main .theater .information .player-controls .start-trailer,
  .stack-main .theater .information .actions .play {
    padding: .75rem 1.9rem;
    border-radius: 3rem;
    font-size: 1.45rem;
    font-weight: 650;
    height: auto;
    min-height: 4.4rem;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .stack-main .theater .information .player-controls .start-trailer { background: #1b1b1da8; border-color: #ffffff80; }
  .stack-main .theater .information .player-controls .start-trailer:hover { background: #37373b; }
  .stack-main .theater .information .play:hover { background: #ffad72; }
  .stack-main .theater .information :is(.play, .start-trailer) svg { flex-shrink: 0; }
  .stack-main .theater .information :is(a, button):focus-visible { outline: 2px solid white; outline-offset: .3rem; }

  .stack-main .theater:has(.player) .information {
    --fade: 4rem;
    gap: .8rem 1.6rem;
    padding-block-end: 1.4rem;
  }
  .stack-main .theater:has(.player) .information .title { font-size: 2rem; }
  .stack-main .theater:has(.player) .title a { -webkit-line-clamp: 1; max-width: 100%; }
  .stack-main .theater:has(.player) .short-description { display: none; }

  .wing, .stack-pages button {
    display: grid;
    place-items: center;
    position: relative;
    cursor: pointer;
    background: transparent;
    border: 0;
    color: #fff;
    padding: 0;
  }
  .wing { order: 1; margin-block: clamp(1rem, 1.8vw, 3rem); min-width: 0; }
  .wing.previous { grid-area: 1 / 1; }
  .wing.next { grid-area: 1 / 3; }
  .peek {
    position: absolute;
    inset: 0;
    background: #38393f center 32% / cover;
    opacity: .55;
  }
  .previous .peek { border-start-end-radius: var(--radius); border-end-end-radius: var(--radius); }
  .next .peek { border-start-start-radius: var(--radius); border-end-start-radius: var(--radius); }
  .turn {
    position: absolute;
    inset-block-start: 50%;
    translate: 0 -50%;
    display: grid;
    place-items: center;
    width: 4.8rem;
    height: 4.8rem;
    border-radius: 50%;
    background: #090a0da8;
    border: 1px solid #ffffff6b;
  }
  .previous .turn { inset-inline-end: min(4rem, (100% - 4.8rem) / 2); }
  .next .turn { inset-inline-start: min(4rem, (100% - 4.8rem) / 2); }
  .wing:is(:hover, :focus-visible) .peek { opacity: .9; }
  .wing:is(:hover, :focus-visible) .turn { color: #171719; background: white; }
  .wing:focus-visible { outline: none; }
  .wing:focus-visible .turn, .stack-pages button:focus-visible { outline: 2px solid white; outline-offset: .3rem; }

  .stack-pages {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: .2rem;
    margin-block-start: .7rem;
    padding-inline: 1.2rem;
  }
  .stack-pages button { flex: 0 1 2.5rem; height: 2.8rem; min-width: 0; border-radius: .5rem; }
  .stack-pages button::before {
    content: '';
    height: .6rem;
    width: .6rem;
    border-radius: 1rem;
    background: #777;
  }
  .stack-pages button:hover::before { background: #fff; }
  .stack-pages button[aria-current]::before { width: min(2rem, 90%); background: #ff9554; }
  .stack-pages > span { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; }
  @media (max-width: 720px) {
    --wing: clamp(2rem, 6vw, 4rem);
    .stack-main .theater { min-height: clamp(28rem, 77vw, 34rem); }
    .stack-main .theater .information {
      --fade: 5.5rem;
      padding-inline: 1.8rem;
      padding-block-end: 1.7rem;
      gap: .9rem;
    }
    .stack-main .theater .information .title { font-size: clamp(2.4rem, 6.6vw, 3.2rem); }
    .stack-main .theater .information .short-description { font-size: 1.3rem; margin-block-end: .3rem; }
    .stack-main .theater .information .player-controls .start-trailer,
    .stack-main .theater .information .actions .play {
      font-size: 1.3rem;
      min-height: 4rem;
      padding-inline: 1.15rem;
      gap: .55rem;
    }
    .wing .turn { width: 3.8rem; height: 3.8rem; inset-block-start: 28%; }
    .previous .turn { inset-inline-start: .5rem; inset-inline-end: auto; }
    .next .turn { inset-inline-start: auto; inset-inline-end: .5rem; }
    .stack-pages { gap: 0; margin-block-start: .4rem; }
  }
  @media (prefers-reduced-motion: no-preference) {
    .peek, .stack-pages button::before { transition: opacity .18s ease-out, width .18s ease-out; }
  }
`
