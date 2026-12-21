import { css } from '@emotion/react'

export const style = css`
  max-width: 112rem;
  margin-inline: auto;
  container-type: inline-size;
  font-size: 1.5rem;
  font-variant-numeric: tabular-nums;
  color: #fafafa;
  overflow-wrap: anywhere;
  --accent: #ff805c;
  --secondary: #ceccca;
  --rule: 1px solid #ffffff30;
  --gutter: clamp(1rem, 4cqi, 4.4rem);

  button, select, a {
    cursor: pointer;
    color: inherit;
    font: inherit;
  }
  button { padding: 0; border: none; background: none; text-align: start; overflow-wrap: anywhere; }
  button:disabled { cursor: default; }
  :is(button, select, a):focus-visible { outline: 2px solid white; outline-offset: 2px; }
  h2 { font-size: 2.1rem; letter-spacing: -.035em; line-height: 1.2; font-weight: 730; }
  .line, .private, .hero h2, .empty button, .dialog-body a { display: flex; align-items: center; gap: .8rem; }
  .line { justify-content: space-between; flex-wrap: wrap; }
  .line > span, .titles span, .records time { color: var(--secondary); font-size: 1.4rem; }
  .hero {
    position: relative;
    isolation: isolate;
    padding: 2rem var(--gutter) 3.6rem;
    background: linear-gradient(110deg, #101010, #292321 58%, #653421);
    border-radius: 1.2rem 1.2rem 0 0;
    overflow: hidden;
  }
  .art, .hero::before { position: absolute; inset: 0; z-index: -1; }
  .hero::before {
    content: '';
    z-index: 0;
    pointer-events: none;
    background: linear-gradient(to var(--inline-end, right), #0f0f0ff2, #0f0f0f80 50%, #16161622),
      linear-gradient(#0f0f0f4d 35%, #0f0f0f);
  }
  .hero > :not(.art) { position: relative; }
  .art .cover { width: 100%; height: 100%; object-fit: cover; object-position: center 32%; }
  .art span.cover { display: none; }
  .hero h2 {
    font-size: clamp(4.4rem, 8.5cqi, 8.4rem);
    line-height: 1;
    letter-spacing: -.07em;
    font-weight: 810;
    gap: .2em;
    margin-block: 2rem 1.4rem;
  }
  .hero h2 svg, .empty > svg { width: 1em; height: 1em; color: var(--accent); flex: none; }
  .hero p { font-weight: 500; line-height: 1.5; text-wrap: balance; }
  .hero .private { font-weight: 600; color: white; }
  .picker { text-align: end; }
  select, .empty button {
    background: #1e1e1ef5;
    border: var(--rule);
    padding: .9rem 1.2rem;
    border-radius: .7rem;
    font-weight: 650;
    min-height: 4.4rem;
    max-width: 100%;
  }
  select:hover, .empty button:hover, .close:hover { background: #333; }
  .empty { text-align: center; display: grid; justify-items: center; gap: 2.4rem; padding: 8rem var(--gutter); }
  .empty > svg { font-size: 6rem; }
  .empty h2 { font-size: 3rem; }
  .body { padding-inline: var(--gutter); }
  .body > .line { margin-block: 2.4rem 1.8rem; }
  .filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(14rem, 45%), 1fr));
    gap: 1.5rem .8rem;
    border-bottom: var(--rule);
  }
  .filters[data-extra=true] { grid-template-columns: repeat(auto-fit, minmax(min(12rem, 45%), 1fr)); }
  .filters button { display: flex; flex-direction: column; gap: .7rem; padding: .8rem 0 1.8rem; border-bottom: .3rem solid transparent; }
  .filters strong { font-size: clamp(2.7rem, 4.7cqi, 4.4rem); font-weight: 730; letter-spacing: -.045em; }
  .filters span { font-size: 1.5rem; font-weight: 570; }
  .filters svg { margin-inline-end: .6rem; vertical-align: -.25rem; }
  .filters button:hover, .months button:hover:enabled, .titles button:hover { color: var(--accent); }
  .filters button[aria-pressed=true] { color: var(--accent); border-color: currentColor; }
  .months {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 1.6rem .4rem;
    text-align: center;
  }
  .months button {
    border-radius: .6rem;
    padding-block: 2.8rem .8rem;
    color: #e6dfd4;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: .9rem;
    font-size: 1.3rem;
    min-width: 0;
  }
  .months button:disabled { color: #aaa; }
  .months button[aria-pressed=true] { box-shadow: inset 0 0 0 2px currentColor; background: #ffffff0a; }
  .months button.peak { color: var(--accent); font-weight: 700; }
  .axis { width: 100%; height: clamp(8rem, 12cqi, 15rem); border-bottom: var(--rule); display: flex; align-items: flex-end; justify-content: center; }
  .bar { position: relative; width: 72%; border-radius: .45rem .45rem 0 0; background: currentColor; }
  .bar b { position: absolute; inset-inline: -20%; bottom: calc(100% + .4rem); line-height: 1.1; }
  .unknown .bar { height: 100% !important; background: repeating-linear-gradient(-58deg, #ffffff2b 0 1px, transparent 1px 6px); }
  .month { max-width: 100%; }
  .all { text-decoration: underline; text-underline-offset: .3rem; min-height: 4.4rem; }
  .titles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2.4rem clamp(1rem, 2cqi, 2.4rem); }
  .titles button { display: block; min-width: 0; align-self: start; }
  .titles .cover {
    display: grid;
    place-items: center;
    width: 100%;
    aspect-ratio: 5 / 6;
    object-fit: cover;
    border-radius: .6rem;
    background: #262627;
    color: #fff;
    font-size: clamp(3.2rem, 8cqi, 8rem);
    font-weight: 760;
  }
  .titles span.cover { background: #45312c; color: #f9c5ad; }
  .titles button:nth-of-type(4n+2) span.cover { background: #23343c; color: #b7dbe9; }
  .titles button:nth-of-type(4n+3) span.cover { background: #34382a; color: #d7e6b7; }
  .titles button:nth-of-type(4n+4) span.cover { background: #39303c; color: #e2c7e3; }
  .titles strong { display: block; font-size: 1.6rem; margin-block: 1rem .4rem; }
  .titles button:hover .cover, .close:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
  dialog {
    max-height: 85dvh;
    max-width: 94vw;
    margin: auto;
    padding: 0;
    width: min(58rem, 94vw);
    background: #19191a;
    color: inherit;
    border: var(--rule);
    border-radius: 1.2rem;
    overscroll-behavior: contain;
  }
  dialog::backdrop { background: #000a; }
  .dialog-body { padding: clamp(1.2rem, 4cqi, 2.6rem); }
  .dialog-body .line:first-of-type { flex-wrap: nowrap; margin-bottom: 1rem; }
  .close { display: grid; place-items: center; flex: 0 0 clamp(44px, 4.4rem, 56px); height: clamp(44px, 4.4rem, 56px); border-radius: .8rem; }
  .dialog-body a, .records a { font-weight: 650; min-height: 4rem; display: inline-flex; align-items: center; color: #fff; }
  .dialog-body a:hover, .records a:hover { text-decoration: underline; }
  .records { list-style: none; margin-top: 1.4rem; }
  .records li { display: flex; gap: .8rem 1.6rem; justify-content: space-between; align-items: baseline; border-top: var(--rule); padding-block: 1.5rem; flex-wrap: wrap; }
  .records span { display: block; }
  .records strong { display: block; margin-bottom: .4rem; }

  @container (max-width: 65rem) {
    .filters { grid-template-columns: repeat(4, minmax(0, auto)); }
    .filters[data-extra=true] { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .filters svg { display: none; }
    .titles { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }
  @container (max-width: 51rem) {
    .months { grid-template-columns: repeat(6, minmax(0, 1fr)); }
    .titles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .filters span { font-size: 1.3rem; }
    .axis { height: 6.4rem; }
    .hero { padding-block: 1rem 2.4rem; }
  }
  @container (min-width: 34rem) and (max-width: 51rem) {
    .months[data-compact=true] { grid-template-columns: repeat(12, minmax(0, 1fr)); column-gap: 0; }
    .months[data-compact=true] button { font-size: 1.1rem; }
    .months[data-compact=true] .axis { height: 8rem; }
  }
  @container (max-width: 40rem) {
    .filters { column-gap: .6rem; }
    .filters span { font-size: 1.2rem; }
    .filters[data-extra=true] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .filters[data-extra=true] span { font-size: 1.4rem; }
  }
  @container (max-width: 29rem) {
    .months { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .titles { grid-template-columns: 100%; }
    .hero h2 { font-size: min(3.6rem, 19cqi); }
    .filters span { font-size: 1.4rem; }
    .dialog-body h2 { font-size: 1.7rem; }
  }
  @container (max-width: 22rem) {
    .filters, .filters[data-extra=true] { grid-template-columns: 1fr; row-gap: .1rem; }
    .filters button { flex-direction: row; align-items: center; padding-block: .6rem; }
    .filters strong { font-size: 1.9rem; min-width: 2ch; }
    .months { grid-template-columns: repeat(3, minmax(0, 1fr)); row-gap: .8rem; }
    .axis { height: 4rem; }
    .dialog-body { padding: .8rem; }
  }
`
