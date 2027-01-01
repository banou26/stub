import { css } from '@emotion/react'

export const todayStyle = css`
  --page-edge: max(clamp(1.6rem, 3.5vw, 6rem), 50vw - 81rem);
  --accent: #ff985e;
  --muted: #b6b6bb;
  --hairline: #ffffff24;
  --spacing: clamp(1.2rem, 1.3vw, 2.4rem);
  --section-gap: clamp(2.4rem, 2.4vw, 3.8rem);
  padding-block: calc(var(--stub-header-height) + 2.4rem) 4rem;
  color: #fafafa;
  background: #101011;

  & :is(a, button) { scroll-margin-block-start: calc(var(--stub-header-height) + 1rem); }
  & :is(a, button):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .guide-head, .schedule-head, .dateline, .today-arrows, .schedule-head a, .airtimes time {
    display: flex;
    align-items: center;
  }
  .guide-head {
    flex-wrap: wrap;
    margin-inline: var(--page-edge);
    gap: 1rem 2.8rem;
    margin-block-end: 1.5rem;
  }
  .dateline {
    gap: .6rem 1.5rem;
    margin-inline-end: auto;
    flex-wrap: wrap;
    align-items: baseline;
  }
  .dateline h1 {
    font-size: clamp(2.8rem, 2.7vw, 4.4rem);
    font-weight: 730;
    line-height: 1.1;
    letter-spacing: -.05em;
  }
  .dateline time {
    color: var(--muted);
    font-size: clamp(1.3rem, 1.14vw, 1.65rem);
    font-weight: 500;
  }
  .category-bar > div { gap: 0 clamp(1.3rem, 2.2vw, 3.6rem); }
  .category-bar .tab, .days button, .today-step {
    cursor: pointer;
    border: 0;
    background: transparent;
    font: inherit;
    color: var(--muted);
    padding: 0;
  }
  .category-bar .tab {
    font-size: 1.45rem;
    font-weight: 600;
    border-radius: 0;
    min-height: 4.2rem;
  }
  .category-bar .tab.active { color: #fff; background: none; box-shadow: inset 0 -.25rem var(--accent); }
  .today-arrows { gap: .8rem; }
  .today-step {
    width: 4rem;
    height: 4rem;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: #242426;
    color: white;
  }
  .today-step[aria-disabled=true] { color: #86868d; cursor: default; background: #1c1c1e; }
  .today-step[aria-disabled=false]:hover { background: #3a3a40; }
  .category-bar .tab:hover, .days button:hover { color: #fff; }

  .highlights, .days, .airtimes {
    display: flex;
    overflow-x: auto;
    scroll-snap-type: x mandatory;
    scrollbar-width: none;
    overscroll-behavior-x: contain;
  }
  .highlights, .airtimes {
    padding-inline: var(--page-edge);
    scroll-padding-inline: var(--page-edge);
  }
  .highlights {
    gap: var(--spacing);
    padding-block: .4rem;
  }
  .highlights:empty { display: none; }
  .highlights .still {
    scroll-snap-align: start;
    position: relative;
    flex: 0 0 calc((100% - 2 * var(--spacing)) / 3);
    min-width: 0;
    aspect-ratio: 16 / 10;
    overflow: hidden;
    border-radius: 1.6rem;
    background: #26272b;
    color: #fff;
    display: flex;
    align-items: end;
    isolation: isolate;
  }
  .still .art {
    position: absolute;
    inset: 0;
    background-size: cover;
    background-position: 50% 30%;
  }
  .still .monogram {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: #37373c;
    font-size: clamp(9rem, 13vw, 19rem);
    font-weight: 800;
    line-height: 1;
  }
  .still .caption {
    display: flex;
    align-items: end;
    justify-content: space-between;
    width: 100%;
    gap: 1rem;
    position: relative;
    padding: 5rem clamp(1.6rem, 1.7vw, 3rem) clamp(1.6rem, 1.6vw, 2.8rem);
    background: linear-gradient(to top, rgb(7 7 10 / 95%), rgb(7 7 10 / 68%) calc(100% - 5rem), transparent);
  }
  .caption > div { min-width: 0; }
  .caption strong {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    font-size: clamp(2rem, 1.83vw, 3.2rem);
    font-weight: 700;
    line-height: 1.16;
    letter-spacing: -.035em;
    text-wrap: balance;
    overflow-wrap: anywhere;
    overflow: hidden;
  }
  .caption span {
    display: block;
    margin-block-start: .7rem;
    font-size: 1.3rem;
    font-weight: 500;
    color: #e1e1e5;
  }
  .caption svg { flex: none; color: #f0f0f2; }
  .still:is(:hover, :focus-visible) .caption svg { color: var(--accent); }

  .schedule { margin-block-start: var(--section-gap); }
  .schedule-head { margin-inline: var(--page-edge); gap: 2.2rem; }
  .schedule-head h2 { font-size: 1.9rem; letter-spacing: -.03em; }
  .schedule-head a { color: inherit; min-height: 4rem; gap: .8rem; }
  .schedule-head a svg { flex: none; }
  .schedule-head a:hover, .schedule-head a svg:first-child { color: var(--accent); }
  .days { gap: .6rem; padding: .4rem; }
  .days > time { color: var(--muted); font-size: 1.35rem; font-weight: 500; }
  .days button {
    scroll-snap-align: start;
    flex: none;
    min-height: 3.6rem;
    padding-inline: 1.25rem;
    font-size: 1.3rem;
    font-weight: 600;
    border-radius: 1.8rem;
  }
  .days button[aria-pressed=true] { color: #ffac7f; background: #43291f; }
  .airtimes {
    gap: var(--spacing);
    padding-block: .8rem .4rem;
    scrollbar-width: thin;
    scrollbar-color: #4d4d52 transparent;
  }
  .airtimes a {
    display: flex;
    flex-direction: column;
    scroll-snap-align: start;
    gap: .45rem;
    min-width: 0;
    flex: 0 0 calc((100% - 4 * var(--spacing)) / 5);
    padding-block: 1.1rem 1rem;
    color: white;
    border-block-start: 1px solid #ffffff45;
  }
  .airtimes time { gap: .5rem; color: var(--accent); font-size: 1.3rem; font-weight: 600; font-variant-numeric: tabular-nums; }
  .airtimes bdi { font-weight: 650; font-size: 1.5rem; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
  .airtimes a:hover { color: var(--accent); border-color: currentColor; }
  .airtimes a span { font-size: 1.25rem; color: var(--muted); }

  & > .home-row { --card-gutter: var(--page-edge); margin-block-start: var(--section-gap); }
  .home-row > h2.title { margin-inline-start: var(--card-gutter); }
  .home-row h2.title {
    font-size: clamp(2rem, 1.85vw, 2.8rem);
    font-weight: 690;
    letter-spacing: -.035em;
    text-shadow: none;
    margin-block-end: .9rem;
  }
  .home-row h2.title a { gap: .7rem; }
  .home-row h2.title a:hover { color: var(--accent); }
  .home-row h2.title a .more { color: var(--muted); background: none; border: 0; width: auto; height: auto; }
  .home-row .list-container .virtual-list { scrollbar-color: #454548 transparent; }
  .home-row .list-container .card { border-radius: 1.1rem; }
  .home-row .list-container .card:focus-within { outline: 3px solid var(--accent); outline-offset: -3px; }
  .home-row .list-container .card.category-item .information {
    text-shadow: none;
    padding: 3rem 1.3rem 1rem;
    background: linear-gradient(to top, #08080a, rgb(8 8 10 / 75%) calc(100% - 3rem), transparent);
    text-align: start;
    align-items: stretch;
    max-height: 12rem;
  }
  .home-row .list-container .card.category-item .title { font-size: 1.7rem; max-height: 2.4em; }
  .home-row .list-container .kind-tag { border-radius: .45rem; }
  .home-row .list-container .facts { justify-content: start; }
  .home-row .list-container .scroll-button { width: 4.6rem; height: 4.6rem; }
  .home-row .list-container .scroll-button.previous { inset-inline-start: calc(var(--page-edge) - 2.3rem); }
  .home-row .list-container .scroll-button.next { inset-inline-end: calc(var(--page-edge) - 2.3rem); }
  @media (max-width: 1080px) {
    .highlights .still { flex-basis: calc((100% - var(--spacing)) / 2); }
    .airtimes a { flex-basis: 26%; }
    .guide-head { column-gap: 1.8rem; }
  }
  @media (max-width: 840px) {
    .category-bar { flex-basis: 100%; }
    .category-bar > div { justify-content: space-between; }
    .schedule-head { flex-wrap: wrap; gap: 0 1rem; }
    .days { margin-inline-start: -.4rem; }
    .airtimes a { flex-basis: 34%; }
  }
  @media (max-width: 660px) {
    padding-block-start: calc(var(--stub-header-height) + 1.6rem);
    .guide-head { gap: .6rem; margin-block-end: 1rem; }
    .dateline { max-width: calc(100% - 9rem); gap: .3rem .9rem; }
    .dateline time { font-size: 1.2rem; }
    .today-arrows { gap: .5rem; }
    .today-step { width: 3.8rem; height: 3.8rem; }
    .category-bar .tab { font-size: 1.35rem; }
    .highlights .still { flex-basis: 87%; border-radius: 1.2rem; }
    .highlights .still:only-child { flex-basis: 100%; }
    .airtimes a { flex-basis: 45%; }
    .home-row .list-container .card.category-item .information { padding-inline: 1rem; }
    .home-row .list-container .card.category-item .title { font-size: 1.45rem; }
  }
  @media (prefers-reduced-motion: no-preference) {
    .highlights { scroll-behavior: smooth; }
    .still .art { transition: transform 200ms ease-out; }
    .still:is(:hover, :focus-visible) .art { transform: scale(1.04); }
  }
`
