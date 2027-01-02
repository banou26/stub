import { css } from '@emotion/react'

export const trendingStyle = css`
  position: relative;
  container-type: inline-size;
  color: var(--stub-text, #fff);

  .trend-heading {
    display: flex;
    gap: 1rem;
    align-items: center;
    margin: 0 10rem 1.5rem;
    h2 { margin: 0; padding: 0; flex: 1; min-width: 0; }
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
  .band {
    --slope: 2.75cqw;
    --wing: 23%;
    position: relative;
    isolation: isolate;
    overflow: hidden;
    background: var(--stub-background, #101010);
    color: white;
    height: clamp(28rem, 26.5cqw, 72rem);
    touch-action: pan-y pinch-zoom;
    user-select: none;
    cursor: grab;
  }
  &[data-sides="1"] .band { --slope: 3.75cqw; --wing: 16.8%; }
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
  .picture > .wash {
    filter: blur(24px) brightness(.65);
    transform: scale(1.14);
  }
  .picture > .art {
    inset-inline: auto 0;
    width: 81%;
    mask-image: linear-gradient(to var(--inline-end, right), transparent, black 26%);
  }
  .picture[data-portrait] > .art {
    width: 68%;
    object-fit: contain;
    mask-image: none;
  }
  .picture::after {
    content: '';
    background: linear-gradient(to var(--inline-end, right), #070708dc 2%, #07070991 33%, transparent 64%),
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
    gap: clamp(.7rem, .8cqw, 1.8rem);
    text-align: start;
    text-shadow: 0 1px 8px #000a;
  }
  .feature-name {
    display: flex;
    align-items: flex-end;
    margin: 0;
    width: 100%;
    font-size: clamp(2.5rem, 3.45cqw, 8rem);
    font-weight: 800;
    line-height: 1.04;
    letter-spacing: -.035em;
  }
  .feature-name .words { -webkit-line-clamp: 2; }
  .feature-name.long { font-size: clamp(1.95rem, 2.35cqw, 6rem); }
  .feature-name .brand {
    width: 87%;
    height: clamp(4rem, 5.9cqw, 14rem);
    object-position: left bottom;
    &:dir(rtl) { object-position: right bottom; }
  }
  .facts {
    max-width: 100%;
    font-size: clamp(1.2rem, .98cqw, 2.4rem);
    font-weight: 620;
    white-space: nowrap;
    text-overflow: ellipsis;
    overflow: hidden;
  }
  .synopsis {
    margin: 0;
    color: #f5f5f7;
    font-size: clamp(1.35rem, 1.05cqw, 2.4rem);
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
    .trend-heading { margin-inline: 1.5rem; margin-bottom: .8rem; }
  }
  @container (max-width: 1050px) {
    .band { height: max(25rem, 30.7cqw); }
    .feature-copy { width: 33%; gap: .65rem; }
    .synopsis { -webkit-line-clamp: 2; font-size: 1.25rem; }
  }
  @container (max-width: 650px) {
    .band { height: max(23rem, 53cqw); }
    .feature-copy { inset-inline-start: 22.5%; width: 55%; gap: .65rem; bottom: 14%; }
    .feature-name { font-size: clamp(2rem, 6cqw, 3.3rem); }
    .feature-name .brand { width: 78%; height: clamp(3.6rem, 10cqw, 6rem); }
    .feature-name.long { font-size: 1.75rem; }
    .facts { font-size: clamp(1.1rem, 2.35cqw, 1.35rem); }
    .synopsis { display: none; }
    .more-info { padding-inline: 1em; font-size: 1.25rem; }
    .trend-actions { gap: .7rem; }
    .picture > .art { width: 100%; mask-image: none; }
    .picture:not([data-portrait]) > .wash { display: none; }
    .picture[data-portrait] > .art { width: 78%; }
    .picture::after { background: linear-gradient(0deg, #070708f7, #08080978 49%, transparent 80%); }
    .steps { width: min(53%, 18rem); }
  }
`
