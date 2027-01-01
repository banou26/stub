import { css } from '@emotion/react'

export const mosaicStyle = css`
  --ink: #22211f;
  --stock: #f5f2e9;
  --press: #b73419;
  --rule: #c7c3b9;
  --edge: max(clamp(1.6rem, 4vw, 6.4rem), 50vw - 78rem);
  --gap: clamp(1.6rem, 1.8vw, 3rem);
  --serif: "Iowan Old Style", Georgia, "Times New Roman", serif;
  --mono: "Fira Code", ui-monospace, monospace;
  color: var(--ink);
  background: var(--stock);
  padding-block: var(--stub-header-height) 5rem;

  & :is(button, a) { scroll-margin-block-start: calc(var(--stub-header-height) + 1rem); }
  .edition { margin-inline: var(--edge); padding-block-start: var(--gap); }
  .edition:has(.masthead) { padding-block-start: 0; }
  .masthead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--gap);
    margin-block-end: var(--gap);
    border-block-end: 1px solid var(--ink);
  }

  .masthead .category-bar { padding: 0; }
  .category-bar > div { gap: 0 clamp(1.4rem, 2.8vw, 4.2rem); }
  .category-bar .tab, .turn button, .companions button {
    font: inherit;
    color: inherit;
    background: none;
    border: 0;
    border-radius: 0;
    padding: 0;
    cursor: pointer;
  }
  .category-bar .tab {
    min-height: 5.8rem;
    font-size: 1.4rem;
    font-weight: 600;
    letter-spacing: -.02em;
  }
  .category-bar .tab.active {
    background: none;
    color: var(--press);
    box-shadow: inset 0 -.3rem;
  }
  .issue-date {
    display: inline-flex;
    align-items: center;
    gap: 1rem;
    align-self: stretch;
    flex-shrink: 0;
    color: var(--ink);
    text-transform: uppercase;
    font: 500 1.2rem/1.3 var(--mono);
    letter-spacing: .04em;
  }
  .category-bar .tab:hover, .issue-date:hover, .turn button:hover, .companions button:hover { color: var(--press); }
  .edition :is(button, a):focus-visible, .home-row :is(button, a):focus-visible {
    outline: 2px solid var(--press);
    outline-offset: 3px;
  }

  .spread {
    display: grid;
    grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr);
    gap: var(--gap);
  }
  .spread:not(:has(.companions)) { grid-template-columns: minmax(0, 1fr); }
  .spread:not(:has(.theater)), .spread:has(.theater h1:empty) { display: none; }
  .lead {
    display: grid;
    grid-template-columns: minmax(0, 1fr) fit-content(40%);
    grid-template-areas: 'art art' 'byline byline' 'title title' 'story action';
    align-content: start;
  }
  .lead .theater, .lead .theater .information { display: contents; text-shadow: none; }
  .lead .theater .shadow, .lead .theater .information::before, .lead .theater .player-wrapper.still::before { display: none; }
  .lead .underlay, .lead .theater .player-wrapper {
    position: relative;
    grid-area: art;
    aspect-ratio: 2 / 1;
    width: 100%;
    height: auto;
    background-position: center 30%;
    background-size: cover;
    overflow: hidden;
  }
  .lead .underlay { background: #dedad0; }
  .lead:only-child :is(.underlay, .player-wrapper) { aspect-ratio: 2.8 / 1; }
  .lead .theater .information .player-controls {
    grid-area: art;
    place-self: end start;
    position: relative;
    margin: 1.2rem;
    background: rgb(15 15 15 / 80%);
    color: white;
    border-radius: .3rem;
    max-width: calc(100% - 2.4rem);
    padding: .4rem .8rem;
    gap: .4rem;
  }
  .lead .theater .information .player-controls .playback.start-trailer {
    color: inherit;
    padding: .6rem;
    height: auto;
    min-height: 3.6rem;
    font-size: 1.35rem;
    background: transparent;
    border: 0;
  }
  .lead .theater .player-controls button:focus-visible { outline-color: white; }
  .lead .details-link {
    grid-area: art;
    place-self: start end;
    position: relative;
    display: grid;
    place-items: center;
    width: 4.4rem;
    height: 4.4rem;
    background: var(--stock);
    color: var(--ink);
  }
  .lead .details-link:hover, .lead .details-link:focus-visible { background: var(--press); color: white; }
  .lead .details-link:dir(rtl) svg, .turn button:dir(rtl) svg, .caption:dir(rtl) svg { scale: -1 1; }
  .byline {
    grid-area: byline;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1.2rem;
    min-height: 4.6rem;
    font: 500 1.2rem/1.4 var(--mono);
  }
  .byline .facts {
    color: var(--press);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: .065em;
    overflow-wrap: anywhere;
  }
  .turn { display: flex; align-items: center; flex-shrink: 0; margin-inline-end: -.9rem; }
  .turn button { display: grid; place-items: center; width: 4.2rem; height: 4.2rem; }
  .turn span { color: #625f59; white-space: nowrap; }
  .turn b { color: var(--ink); }
  .turn b + span::before { content: ' / '; }
  .announcement { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .lead .theater .information h1.title {
    grid-area: title;
    font: 500 clamp(4rem, 4.55vw, 7.5rem)/1.02 var(--serif);
    text-wrap: balance;
    letter-spacing: -.048em;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    margin: 0 0 1.25rem;
  }
  .lead .theater .information h1.title:has(.pending) { font-size: 3rem; }
  .lead .theater .information .short-description {
    grid-area: story;
    margin: 0;
    color: #504d47;
    font: 400 clamp(1.4rem, 1.17vw, 1.8rem)/1.5 "Fira Sans", system-ui, sans-serif;
    max-inline-size: min(100%, 68ch);
    max-height: 4.5em;
    align-self: start;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .lead .theater .information .actions { grid-area: action; justify-self: end; height: auto; }
  .lead .theater .information .actions:not(:empty) { padding-inline-start: 1.6rem; }
  .lead .theater .information .play {
    background: var(--press);
    color: white;
    font-size: 1.45rem;
    border-radius: .25rem;
    box-shadow: none;
    padding-inline: 1.6rem;
    min-height: 4.5rem;
    height: auto;
    text-align: center;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .lead .theater .information .play svg { flex: none; }
  .lead .theater .information .play:hover { background: var(--ink); }
  .lead .theater .information .play:focus-visible { outline-color: var(--press); }

  .companions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1.5rem clamp(1rem, 1.2vw, 2.2rem);
    grid-template-rows: 1.25fr 1fr;
  }
  .companions[data-count='2'] { grid-template-columns: 1fr; grid-template-rows: 1fr 1fr; }
  .companions[data-count='1'] { grid-template-columns: 1fr; grid-template-rows: 1fr; }
  .companions button {
    display: grid;
    grid-template-rows: 1fr auto;
    min-width: 0;
    text-align: start;
  }
  .companions button:nth-child(3) { grid-column: 1 / -1; }
  .print {
    display: block;
    position: relative;
    overflow: hidden;
    background: #dad6cc;
  }
  .edition .imprint {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: #ada89e;
    font: italic clamp(4rem, 6vw, 9rem)/1 var(--serif);
    letter-spacing: -.06em;
  }
  .edition .image { position: absolute; inset: 0; background-size: cover; background-position: center 30%; }
  .caption {
    display: flex;
    align-items: center;
    gap: .8rem;
    padding-block: .9rem .2rem;
    min-width: 0;
    font-size: 1.35rem;
    font-weight: 650;
  }
  .caption .folio { color: var(--press); font: 600 1.15rem/1.4 var(--mono); }
  .caption bdi { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .caption svg { flex: none; margin-inline-start: auto; }
  @media (hover: hover) and (prefers-reduced-motion: no-preference) {
    .companions .image { transition: transform 180ms ease-out; }
    .companions button:is(:hover, :focus-visible) .image { transform: scale(1.045); }
  }

  & > .home-row {
    --card-gutter: var(--edge);
    margin-block-start: clamp(2.6rem, 3vw, 4.8rem);
  }
  .home-row::before {
    content: '';
    display: block;
    margin-inline: var(--edge);
    border-block-start: 1px solid var(--ink);
    margin-block-end: 1.4rem;
  }
  .home-row h2.title {
    font: 500 clamp(2.8rem, 2.75vw, 4.4rem)/1.1 var(--serif);
    letter-spacing: -.036em;
    text-shadow: none;
    color: var(--ink);
    margin-block-end: 1rem;
  }
  .home-row > h2.title { margin-inline-start: var(--edge); }
  .home-row h2.title a { color: inherit; }
  .home-row h2.title a:hover { color: var(--press); }
  .home-row h2.title .more { color: var(--ink); border-color: var(--rule); background: transparent; }
  .home-row h2.title a:is(:hover, :focus-visible) .more { color: var(--press); border-color: currentColor; }
  .home-row .discovery-tabs { color: #605c56; border-color: var(--rule); }
  .home-row .discovery-tabs :is(a, button):hover,
  .home-row .discovery-tabs button[aria-pressed='true'] { color: var(--press); }
  .home-row .status, .home-row .empty { color: #56534d; }
  .home-row .status :is(button, a), .home-row [role=alert] { color: var(--press); }
  .home-row .list-container .virtual-list { scrollbar-color: #979389 transparent; }
  .home-row .list-container .card { border-radius: .25rem; }
  .home-row .list-container .card:focus-within { outline: 3px solid var(--press); outline-offset: -3px; }
  .home-row .list-container .kind-tag { border-radius: 0; background: var(--ink); font-size: 1.1rem; }
  .home-row .list-container .card.category-item .information {
    background: var(--stock);
    color: var(--ink);
    padding: .7rem 0 .3rem;
    align-items: start;
    text-align: start;
    text-shadow: none;
  }
  .home-row .list-container .card .information .title {
    margin: 0;
    font-size: 1.6rem;
    max-height: 2.4em;
    overflow: hidden;
  }
  .home-row .list-container .title-text { color: var(--ink); }
  .home-row .list-container .category-item:hover .title-text,
  .home-row .list-container .information .new { color: var(--press); }
  .home-row .list-container .kind-line { margin: .3rem 0 .6rem; }
  .home-row .list-container .scroll-button {
    background: var(--stock);
    color: var(--ink);
    width: 4.4rem;
    height: 4.4rem;
    border: 1px solid var(--rule);
  }
  .home-row .list-container .scroll-button:hover { background: var(--ink); color: white; }
  .home-row .list-container .scroll-button.previous { inset-inline-start: calc(var(--edge) - 2.2rem); }
  .home-row .list-container .scroll-button.next { inset-inline-end: calc(var(--edge) - 2.2rem); }

  @media (max-width: 800px) {
    .spread { grid-template-columns: minmax(0, 1fr); }
    .lead:only-child :is(.underlay, .player-wrapper) { aspect-ratio: 2 / 1; }
    .companions[data-count] {
      grid-template-columns: none;
      grid-template-rows: auto;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
    }
    .companions button:nth-child(3) { grid-column: auto; }
    .print { aspect-ratio: 4 / 5; width: 100%; max-height: 27rem; }
    .companions[data-count='1'] .print { aspect-ratio: 2 / 1; }
    .caption { font-size: 1.2rem; gap: .5rem; }
    .caption svg { display: none; }
    .issue-date { display: none; }
    .masthead .category-bar { width: 100%; }
    .category-bar > div { justify-content: space-between; gap: 0 1rem; }
    .category-bar .tab { font-size: 1.3rem; min-height: 4.6rem; }
  }
  @media (max-width: 560px) {
    .lead { grid-template-areas: 'art' 'byline' 'title' 'story' 'action'; grid-template-columns: minmax(0, 1fr); }
    .lead .theater .information h1.title { font-size: clamp(3.1rem, 9.3vw, 4.4rem); margin-block-end: .8rem; }
    .lead .theater .information .short-description { max-height: 3em; }
    .lead .theater .information .actions { justify-self: start; }
    .lead .theater .information .actions:not(:empty) { padding-inline-start: 0; margin-block-start: 1.4rem; }
    .lead .theater .information .player-controls { margin: .8rem; }
    .byline { font-size: 1.05rem; }
    .byline .facts { letter-spacing: .04em; }
    .caption .folio { display: none; }
    .home-row .list-container .card .information .title { font-size: 1.4rem; }
  }
`
