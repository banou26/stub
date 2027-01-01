import { css } from '@emotion/react'

export const surfaceStyle = css`
  display: contents;

  .draggable { cursor: grab; }
  .draggable [data-dragging], .draggable [data-dragging] * { cursor: grabbing !important; }
  .draggable .card, .draggable .card * {
    -webkit-user-drag: none;
    user-select: none;
  }
  .motion-spine, .motion-face { display: none; }

  /* Grid cells have inline coordinates, sizes and a translation. Replace those only while
     the very same element is in the top layer, leaving the scroller's measure untouched. */
  .virtual-list .card.category-item[data-expanded] {
    position: fixed !important;
    inset: var(--mc-top) auto auto var(--mc-left) !important;
    width: var(--mc-width) !important;
    height: var(--mc-height) !important;
    transform: none !important;
    translate: none;
    max-width: none;
    max-height: none;
    min-width: 0;
    min-height: 0;
    margin: 0 !important;
    padding: 0;
    display: block;
    border: none;
    box-sizing: border-box;
    background-color: #1b1b1c;
    color: #fff;
    overflow: hidden;
    box-shadow: 0 14px 60px rgb(0 0 0 / calc(.5 * var(--mc-front))), 0 0 0 1px rgb(255 255 255 / calc(.13 * var(--mc-front)));
    cursor: grab;
    transition: none;

    &::backdrop { background: transparent; pointer-events: none; }
    &[data-folding], &[data-folding] * { pointer-events: none; }
    & > .card.link { width: 100%; height: 100%; border-radius: inherit; cursor: grab; }
    & > :is(.information, .kind-tag, .bar, [data-friends]) { opacity: calc(1 - var(--mc-front)); }
    .motion-spine, .motion-face {
      display: block;
      position: absolute;
      pointer-events: none;
      inset: 0;
      background-size: cover;
      background-position: center;
    }
    .motion-spine { display: none; }
    .motion-face { opacity: var(--mc-front); }
    .motion-art {
      position: absolute;
      inset: 0 0 11.4rem;
      background-size: cover;
      background-position: center 32%;
      overflow: hidden;
    }
    .motion-art > div { pointer-events: none; }
    .motion-copy {
      position: absolute;
      bottom: 0;
      left: 50%;
      width: var(--mc-panel);
      height: 11.4rem;
      padding: 1.5rem 2rem;
      text-align: start;
      background: #1e1e20;
      opacity: var(--mc-copy);
      transform: translate(-50%, calc(1.1rem * (1 - var(--mc-copy))));
    }
    .motion-copy bdi, .motion-copy .synopsis {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .motion-copy bdi {
      -webkit-line-clamp: 1;
      font-size: 1.95rem;
      font-weight: 650;
      letter-spacing: -.025em;
      line-height: 1.25;
      overflow-wrap: anywhere;
    }
    .motion-copy .meta {
      font-size: 1.25rem;
      line-height: 1.6;
      color: #dbdbdf;
      margin: .3rem 0 .5rem;
      font-weight: 550;
      white-space: nowrap;
      text-overflow: ellipsis;
      overflow: hidden;
    }
    .motion-copy .synopsis {
      -webkit-line-clamp: 2;
      color: #c8c8cd;
      font-size: 1.27rem;
      line-height: 1.42;
    }
    .motion-face .share {
      position: absolute;
      top: 1.2rem;
      inset-inline-end: 1.2rem;
      background: rgb(15 15 16 / 70%);
      border-color: rgb(255 255 255 / 25%);
      border-radius: 50%;
      opacity: var(--mc-copy);
    }
    &:not([data-folding]) .motion-face .share { pointer-events: auto; }
    .motion-face .share:hover { background: #29292c; }

    &[data-expanded='split'] {
      .motion-spine { display: block; width: var(--mc-spine); inset-inline-end: auto; background-color: #18181a; }
      .motion-face {
        width: var(--mc-panel);
        inset-inline: var(--mc-spine) auto;
        background-color: #1e1e20;
        opacity: 1;
      }
      .motion-copy { padding-block: 1.2rem; }
      .motion-copy bdi { -webkit-line-clamp: 2; font-size: 1.7rem; line-height: 1.15; }
      .motion-copy .synopsis { -webkit-line-clamp: 1; }
      &[data-edge='start'] .motion-spine { inset-inline: auto 0; }
      &[data-edge='start'] .motion-face { inset-inline: auto var(--mc-spine); }
    }

    &[data-expanded='lift'] {
      .motion-art { inset: 0; }
      .motion-copy {
        height: auto;
        padding: 9rem 2.3rem 2rem;
        background: linear-gradient(transparent, rgb(8 8 10 / 84%) 49%, rgb(8 8 10 / 96%));
      }
      .motion-copy bdi { -webkit-line-clamp: 2; font-size: 2.55rem; line-height: 1.08; }
      .motion-copy .meta { margin-top: .65rem; color: #fff; }
      .motion-copy .synopsis { color: #e5e5e8; }
    }

    @media (max-width: 500px) {
      .motion-copy { padding: 1.3rem 1.45rem; }
      .motion-copy bdi, &[data-expanded='lift'] .motion-copy bdi { font-size: 1.65rem; }
    }
  }
`

export const toolbarStyle = css`
  --edge: var(--card-gutter, 10rem);
  padding-top: calc(var(--stub-header-height) + 2.4rem);
  padding-bottom: 5rem;

  .playground {
    margin-inline: var(--edge);
    padding-bottom: 1.8rem;
    border-bottom: 1px solid #ffffff1f;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 1.6rem;
  }
  .playground h1 {
    margin: 0;
    margin-inline-end: auto;
    font-size: 2.4rem;
    letter-spacing: -.035em;
  }
  .variants, .timing { display: flex; align-items: center; gap: .35rem; }
  .variants {
    padding: .35rem;
    background: #212123;
    border-radius: 1rem;
  }
  .playground :is(button, select) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: .8rem;
    height: 3.6rem;
    padding-inline: 1.4rem;
    font: 600 1.35rem/1.2 Montserrat, sans-serif;
    color: #bbbcc2;
    border: 0;
    background: transparent;
    cursor: pointer;
    border-radius: .75rem;
  }
  .playground :is(button, select):focus-visible { outline: 2px solid #ff9451; outline-offset: 2px; }
  .variants button[aria-pressed=true] { color: #121214; background: #fff; }
  .variants button:not([aria-pressed=true]):hover, .timing button:hover { background: #303034; color: #fff; }
  .timing label, .timing button {
    display: flex;
    align-items: center;
    gap: .4rem;
    padding-inline: 1.1rem;
    color: #eee;
    background: #19191a;
    border-radius: .8rem;
    border: 1px solid #ffffff22;
    height: 4.3rem;
  }
  .timing { gap: .7rem; }
  .timing select { padding-inline: .25rem; color: #fff; background: #19191a; }
  .timing .preview { background: #ff733d; color: #15100d; border: none; }
  .timing .preview:hover { background: #ff9067; color: #15100d; }
  @media (max-width: 560px) {
    .timing button[data-drag-motion] { flex: none; width: 3.8rem; }
    .timing [data-drag-motion] span { display: none; }
  }
  .category-bar { padding: 1.6rem var(--edge) 0; }
  .home-row { margin-block-start: 3rem; }

  @media (max-width: 1160px) {
    .playground h1 { flex: 1 1 100%; }
    .playground { gap: 1.2rem; }
  }
  @media (max-width: 768px) {
    --edge: 1.5rem;
    padding-top: calc(var(--stub-header-height) + 1.2rem);
    .variants, .timing { flex: 1 1 auto; }
    .playground h1 { font-size: 2rem; }
    .variants button, .timing label, .timing button { flex: 1; padding-inline: .65rem; }
    .playground { gap: .8rem; padding-bottom: 1.2rem; }
    .category-bar { padding-top: 1.2rem; }
    .category-bar .tab { padding-inline: .75rem; }
    .home-row { margin-block-start: 2rem; }
  }
  @media (max-width: 430px) {
    .playground :is(button, select) { font-size: 1.24rem; }
    .timing button { gap: .4rem; }
    .timing { gap: .4rem; }
    .timing svg { width: 1.4rem; }
    .variants button { padding-inline: .3rem; }
    .timing label, .timing button { padding-inline: .4rem; }
  }
`
