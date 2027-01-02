import { css } from '@emotion/react'

// The invisible measuring box and the final artwork must agree before selection.
export const bandHeight = css`
  height: clamp(28rem, 26.5cqw, var(--trending-height, 72rem));
  @container (max-width: 1050px) { height: max(25rem, 30.7cqw); }
  @container (max-width: 650px) { height: max(23rem, 53cqw); }
`

export const trendingStyle = css`
  position: relative;
  container-type: inline-size;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  row-gap: 1.5rem;
  color: var(--stub-text, #fff);

  .trend-content { display: contents; }
  .trend-heading {
    margin-inline: 10rem 1rem;
    h2 { margin: 0; padding: 0; }
    h2 a { width: fit-content; max-width: 100%; overflow-wrap: anywhere; padding-bottom: 0; }
  }
  .trend-controls {
    display: flex;
    gap: 1rem;
    margin-inline-end: 10rem;
  }
  button, a {
    color: inherit;
    font: inherit;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    text-decoration: none;
    -webkit-tap-highlight-color: transparent;
  }
  button:focus-visible, a:focus-visible { outline: .2rem solid currentColor; outline-offset: .3rem; }
  .arrow, .trending-list {
    width: 4.4rem;
    height: 4.4rem;
    display: grid;
    place-items: center;
    border-radius: 50%;
    border: 1px solid var(--stub-edge, #fff5);
    flex: none;
  }
  .arrow:hover { background: var(--stub-hover, #ffffff25); }
  .arrow:dir(rtl) svg { transform: scaleX(-1); }
  .band, .pending-art {
    ${bandHeight}
    grid-column: 1 / -1;
  }
  .band {
    container-type: size;
    --slope: 2.75cqw;
    --wing: 23%;
    position: relative;
    isolation: isolate;
    overflow: hidden;
    background: var(--stub-background, #101010);
    color: white;
    touch-action: pan-y pinch-zoom;
    user-select: none;
    cursor: grab;
  }
  &[data-sides="1"] .band { --slope: 3.75cqw; --wing: 16.8%; }
  &[data-sides="0"] .band { --wing: 0%; }
  .band:not(:has(.steps)) { cursor: auto; touch-action: auto; }
  .band[data-dragging], .band[data-dragging] * { cursor: grabbing; }
  .track, [data-plane], .shade, .picture, .picture > img, .picture::after {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .track { overflow: hidden; }
  [data-plane] { background: #191919; }
  .picture {
    inset: 0 auto 0 0;
    width: 60%;
    overflow: hidden;
    isolation: isolate;
    background: #18181a;
  }
  .picture > img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 31%;
  }
  .picture::after {
    content: '';
    background: linear-gradient(to var(--inline-end, right), #070708eb 2%, #070709a8 33%, transparent 65%),
      linear-gradient(0deg, #070709ed, transparent 48%);
  }
  .shade { background: linear-gradient(#03030565, #03030543 45%, #03030685 70%, #020204df); }
  .mark {
    position: absolute;
    inset: auto auto 11% 0;
    display: grid;
    place-items: center;
    width: 10.5cqw;
    height: 15%;
    color: white;
    text-align: center;
    font: 750 clamp(1.15rem, 1.1cqw, 2.6rem)/1.09 Poppins, Montserrat, sans-serif;
    text-shadow: 0 1px 6px #000;
  }
  .brand {
    display: block;
    width: 100%;
    height: 100%;
    min-height: 0;
    max-height: 100%;
    object-fit: contain;
    filter: drop-shadow(0 1px 4px #0009);
  }
  .words, .synopsis {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .words { text-wrap: balance; }
  .angle {
    position: absolute;
    top: 0;
    height: 100%;
    transform: skewX(var(--lean));
    width: calc(var(--wing) - 10.4%);
    &.inner-left { inset: 0 auto 0 10.4%; }
    &.inner-right { inset: 0 10.4% 0 auto; }
    &.outer-left { inset: 0 auto 0 calc(-1 * var(--slope)); width: calc(10.4% + var(--slope)); }
    &.outer-right { inset: 0 calc(-1 * var(--slope)) 0 auto; width: calc(10.4% + var(--slope)); }
    &:focus-visible { outline-offset: -.5rem; }
  }
  &[data-sides="1"] .inner-left { inset: 0 auto 0 calc(-1 * var(--slope)); width: calc(var(--wing) + var(--slope)); }
  &[data-sides="1"] .inner-right { inset: 0 calc(-1 * var(--slope)) 0 auto; width: calc(var(--wing) + var(--slope)); }
  .feature-copy {
    position: absolute;
    bottom: 12.5%;
    inset-inline-start: calc(var(--wing) + 4cqw);
    width: 28%;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: clamp(.7rem, .8cqw, 2.5cqh);
    text-align: start;
    text-shadow: 0 1px 8px #000a;
  }
  .feature-name {
    display: flex;
    align-items: flex-end;
    margin: 0;
    width: 100%;
    font-size: clamp(2.5rem, 3.45cqw, min(13cqh, 8rem));
    font-weight: 800;
    line-height: 1.04;
    letter-spacing: -.035em;
  }
  .feature-name .words { -webkit-line-clamp: 2; }
  .feature-name.long { font-size: clamp(1.95rem, 2.35cqw, min(11cqh, 6rem)); }
  .feature-name .brand {
    width: 87%;
    height: clamp(4rem, 5.9cqw, 24cqh);
    object-position: left bottom;
    &:dir(rtl) { object-position: right bottom; }
  }
  .facts {
    max-width: 100%;
    font-size: clamp(1.2rem, .98cqw, min(4.3cqh, 2.4rem));
    font-weight: 620;
    white-space: nowrap;
    text-overflow: ellipsis;
    overflow: hidden;
  }
  .synopsis {
    margin: 0;
    color: #f5f5f7;
    font-size: clamp(1.35rem, 1.05cqw, min(4.6cqh, 2.4rem));
    font-weight: 480;
    line-height: 1.43;
    text-wrap: pretty;
  }
  .trend-actions { display: flex; align-items: center; gap: 1rem; max-width: 100%; }
  .more-info {
    display: inline-flex;
    align-items: center;
    gap: .65em;
    background: white;
    color: #101010;
    font-weight: 700;
    font-size: clamp(1.35rem, 1cqw, 2.2rem);
    min-height: 4.4rem;
    border-radius: 10rem;
    padding: .65em 1.3em;
    overflow-wrap: anywhere;
    text-shadow: none;
    svg { flex: none; }
    &:hover { background: #eee; }
    &:focus-visible { outline-color: white; }
  }
  .trending-list {
    background: #11111380;
    border-color: #fff9;
    &:hover { background: #333; }
    &:disabled { opacity: .6; cursor: default; }
  }
  .steps {
    display: flex;
    position: absolute;
    inset: auto 0 0;
    height: min(12%, 5rem);
    margin: auto;
    width: min(48%, 22rem);
    button {
      display: grid;
      place-items: center;
      flex: 1;
      height: 100%;
      &:focus-visible { outline-offset: -.3rem; }
      &::after { content: ''; height: .3rem; border-radius: .5rem; width: 76%; background: #ffffff72; }
      &:hover::after { background: white; }
      &[aria-current] { flex: 1.85; }
      &[aria-current]::after { background: #ff754c; }
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    .steps button { transition: flex-grow .52s cubic-bezier(.2, .7, .2, 1); }
  }
  @media (max-width: 768px) {
    row-gap: .8rem;
    .trend-heading { margin-inline-start: 1.5rem; }
    .trend-controls { margin-inline-end: 1.5rem; }
  }
  @container (max-width: 1050px) {
    .feature-copy { width: 33%; gap: .65rem; }
    .synopsis { -webkit-line-clamp: 2; font-size: 1.25rem; }
  }
  @container (max-width: 650px) {
    .feature-copy { inset-inline-start: 22.5%; width: 55%; gap: .65rem; bottom: 14%; }
    &[data-sides="0"] .feature-copy { inset-inline-start: 5%; width: 75%; }
    .feature-name { font-size: clamp(2rem, 6cqw, 3.3rem); }
    .feature-name .brand { width: 78%; height: clamp(3.6rem, 10cqw, 6rem); }
    .feature-name.long { font-size: 1.75rem; }
    .facts { font-size: clamp(1.1rem, 2.35cqw, 1.35rem); }
    .synopsis { display: none; }
    .more-info { padding-inline: 1em; font-size: 1.25rem; }
    .trend-actions { gap: .7rem; }
    .mark { font-size: clamp(.85rem, 2.25cqw, 1.1rem); }
    .picture::after { background: linear-gradient(0deg, #070708f7, #08080978 49%, transparent 80%); }
    .steps { width: min(53%, 18rem); }
  }
`
