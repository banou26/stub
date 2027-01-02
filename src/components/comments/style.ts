import { css } from '@emotion/react'

export const style = css`
  min-width: 0;
  color: var(--stub-text, #fff);

  ol {
    display: flex;
    flex-direction: column;
    gap: 2rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  :is(button, .comment, .content):focus-visible {
    outline: 2px solid var(--stub-text, rgba(255, 255, 255, 0.8));
    outline-offset: 2px;
  }

  .comment {
    display: flex;
    align-items: flex-start;
    gap: 1.2rem;
    border-radius: 0.6rem;
    scroll-margin-block: 9rem;
  }

  .face {
    flex: none;
    display: grid;
    place-items: center;
    width: 3.6rem;
    height: 3.6rem;
    border-radius: 50%;
    overflow: hidden;
    background: var(--stub-control, rgb(58, 58, 62));
    font-size: 1.5rem;
    font-weight: 600;

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }

  .entry { flex: 1; min-width: 0; overflow-wrap: anywhere; }

  .byline {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.3rem 0.8rem;
    font-size: 1.2rem;
    color: var(--stub-muted, rgba(255, 255, 255, 0.65));

    bdi:first-of-type {
      color: var(--stub-text, #fff);
      font-size: 1.4rem;
      font-weight: 600;
    }
  }

  .words {
    width: fit-content;
    max-width: min(75ch, 100%);
    margin: 0.4rem 0 0;
    font-size: 1.4rem;
    line-height: 2rem;
    white-space: pre-wrap;
    text-align: start;
  }

  .cut {
    display: -webkit-box;
    -webkit-line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .attachment {
    display: inline-flex;
    margin-block-start: 0.6rem;
    padding: 0.2rem 0.8rem;
    border: 1px solid var(--stub-edge, rgba(255, 255, 255, 0.45));
    border-radius: 0.4rem;
    font-size: 1.2rem;
    font-weight: 600;
  }

  .counts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 1.6rem;
    margin-block-start: 0.6rem;
    font-size: 1.2rem;
    color: var(--stub-muted, rgba(255, 255, 255, 0.65));

    & > span { display: inline-flex; align-items: center; gap: 0.5rem; }
  }

  .unseen {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  .feedback:not(:empty) {
    margin-block: 1.6rem;
    font-size: 1.4rem;
    color: var(--stub-text, rgba(255, 255, 255, 0.85));
  }

  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.8rem;
    min-height: 4.4rem;
    padding: 0.6rem 1.2rem;
    margin: 0;
    margin-block-start: 0.4rem;
    margin-inline-end: 0.8rem;
    scroll-margin-block: 9rem;
    border: 1px solid var(--stub-edge, rgba(255, 255, 255, 0.42));
    border-radius: 0.6rem;
    background: var(--stub-control, rgba(255, 255, 255, 0.06));
    color: var(--stub-text, #fff);
    font: inherit;
    font-size: 1.3rem;
    font-weight: 600;
    cursor: pointer;
    &:hover { background: var(--stub-hover, rgba(255, 255, 255, 0.14)); }
    &[aria-disabled='true'] { opacity: 0.65; cursor: default; }
  }

  .expand {
    border: none;
    padding: 0;
    background: none;
    color: var(--stub-text, rgba(255, 255, 255, 0.75));
    &:hover { color: var(--stub-text, #fff); background: none; }
  }

  .more { margin-block-start: 2rem; }
`
