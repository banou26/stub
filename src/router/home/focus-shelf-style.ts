import { css, keyframes } from '@emotion/react'

import { PHONE_ROW_CARD, ROW_CARD } from './card-row'

const appear = keyframes`
  from { opacity: 0; }
`

export const focusShelfStyle = css`
  --height: calc(${ROW_CARD.height}px * var(--stub-size, 1));
  --poster: calc(${ROW_CARD.width}px * var(--stub-size, 1));
  position: relative;

  .virtual-list {
    display: flex;
    gap: 1rem;
    padding-inline: var(--card-gutter);
    padding-bottom: .5rem;
    overflow-x: auto;
    scrollbar-width: none;
    overscroll-behavior-inline: contain;
    user-select: none;
  }

  .category-item {
    flex: none;
    width: var(--poster);
    height: var(--height);
  }

  .backdrop { position: absolute; inset: 0; background: center 25% / cover no-repeat; }

  /* The link's hit area is the whole poster even when the title only takes one line. */
  .category-item > .information { position: static; }
  .link {
    display: block;
    color: #fff;
    pointer-events: auto;
    text-decoration: none;
    &::after { content: ''; position: absolute; inset: 0; border-radius: 1.2rem; }
    &:focus-visible { outline: none; }
    &:focus-visible::after { outline: 2px solid #fff; outline-offset: -3px; }
  }

  .category-item[data-featured] {
    width: min(100%, calc(var(--height) * 2));
    background-size: auto 100%;
    background-position: var(--inline-end, right) center;
    background-repeat: no-repeat;

    > .information {
      position: relative;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      align-items: start;
      padding: 2.6rem;
      padding-inline-end: 42%;
      background:
        linear-gradient(to var(--inline-end, right), #0c0c0cef, #0c0c0ca8 57%, transparent 90%),
        linear-gradient(to top, #0c0c0c80, transparent 56%);
      .title { font-size: 3rem; line-height: 1.14; font-weight: 800; }
      .count { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: #eee; }
    }
  }

  .short-description {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    overflow: hidden;
    overflow-wrap: anywhere;
    margin-top: .8rem;
    font-size: 1.4rem;
    line-height: 1.45;
    color: #eee;
  }

  .scroll-button {
    position: absolute;
    inset-block-start: 50%;
    translate: 0 -50%;
    display: grid;
    place-items: center;
    width: 4.4rem;
    height: 4.4rem;
    color: white;
    border-radius: 50%;
    border: 1px solid #ffffff40;
    background: #0f0f0fd9;
    cursor: pointer;

    &.previous { inset-inline-start: 1rem; }
    &.next { inset-inline-end: 1rem; }
    &:hover { background: #0f0f0f; border-color: #fff; }
    &:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
  }

  @media (max-width: 768px) {
    --height: calc(${PHONE_ROW_CARD.height}px * var(--stub-size, 1));
    --poster: calc(${PHONE_ROW_CARD.width}px * var(--stub-size, 1));
    .category-item[data-featured] {
      width: min(calc(100% - 2.4rem), calc(var(--height) * 2));
      &:only-child { width: min(100%, calc(var(--height) * 2)); }
      > .information {
        padding: 1.4rem 2.8rem;
        background: linear-gradient(to top, #090909f2, #090909ab 60%, transparent 95%);
        .title { font-size: 2rem; }
      }
    }
    .short-description { font-size: 1.25rem; margin-top: .5rem; -webkit-line-clamp: 2; }
    .scroll-button { inset-block-start: 32%; width: 3.6rem; height: 3.6rem; }
    .scroll-button.previous { inset-inline-start: .3rem; }
    .scroll-button.next { inset-inline-end: .3rem; }
  }

  @media (prefers-reduced-motion: no-preference) {
    .category-item { transition: width .34s cubic-bezier(.22, .8, .2, 1); }
    .backdrop, [data-featured] .information { animation: ${appear} .28s ease-out; }
  }
`
