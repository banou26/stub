import type { ComponentChildren } from 'preact'
import type { Path } from 'wouter'

import { css } from '@emotion/react'
import { Link } from 'wouter'

export const posterStyle = css`
  position: relative;
  display: block;
  aspect-ratio: 5 / 7;
  overflow: hidden;
  border-radius: 1.4rem;
  background: #191919 center 26% / cover;
  color: #fff;
  text-decoration: none;

  &:focus-visible, &:has(> .information .title-text:focus-visible) {
    outline: 2px solid white;
    outline-offset: -3px;
  }

  > .link, > img { position: absolute; inset: 0; }
  > img { width: 100%; height: 100%; object-fit: cover; object-position: center 26%; }
  > [data-friends] {
    position: absolute;
    bottom: 1rem;
    inset-inline-start: 1rem;
    padding: .3rem .8rem;
    border-radius: 1rem;
    background: rgb(0 0 0 / 75%);
    pointer-events: none;
  }

  > .information {
    position: absolute;
    text-align: center;
    pointer-events: none;

    .title {
      font-size: 2.2rem;
      text-wrap: balance;
      overflow-wrap: anywhere;
    }
    .title-text {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      overflow: hidden;
      color: #fff;
      outline: none;
      text-align: -webkit-match-parent;
      text-align: match-parent;
    }
    a.title-text { pointer-events: auto; }

    .kind-line, .count {
      display: inline-block;
      max-width: 100%;
      margin-top: .7rem;
      padding: .3rem .75rem;
      border: 1px solid #ffffffad;
      border-radius: 2rem;
      background: #080b1873;
      font-size: 1.05rem;
      font-weight: 500;
      line-height: 1.2;
      font-variant-numeric: tabular-nums;
      overflow-wrap: anywhere;
    }
    .facts { display: flex; justify-content: center; flex-wrap: wrap; gap: 0 .8rem; }
    .new { color: #adf3ac; }
  }

  &[data-layout='poster'] {
    /* Tint only the artwork. Luminosity keeps the cover's hue even when all we have is an image URL. */
    isolation: isolate;
    > img { z-index: -2; }
    &::before {
      content: '';
      position: absolute;
      inset: 0;
      z-index: -1;
      pointer-events: none;
      background: linear-gradient(rgb(39 39 39 / 72%), rgb(32 32 32 / 64%) 33%, transparent 52%);
      mix-blend-mode: luminosity;
      opacity: calc(1 - var(--lift-art, 0));
    }

    /* Reserve the type line so a late format never shifts the title. */
    > .information {
      inset: 0 0 auto;
      padding: 3.9rem 1rem 0;
      text-shadow: 0 1px 5px #0006;
      .title {
        font-weight: 780;
        line-height: 1.02;
        letter-spacing: -.035em;
        text-transform: uppercase;
      }
      .medium { font-size: .86em; }
      .long { font-size: .75em; }
    }
    > .kind-tag {
      inset: 2rem 1rem auto;
      padding: 0;
      background: none;
      text-align: center;
      text-transform: uppercase;
      letter-spacing: .04em;
      font-size: 1rem;
      font-weight: 500;
      line-height: 1.25;
      text-shadow: 0 1px 4px #0008;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  }

  &[data-layout='landscape'] {
    aspect-ratio: 16 / 9;
    background-position: center 30%;
    > [data-friends] { inset-block: .8rem auto; inset-inline: auto .8rem; }
    > .information {
      inset: auto 0 0;
      padding: 5rem 1.8rem 1.6rem;
      background: linear-gradient(to top, #07070af2, #07070aad calc(100% - 5rem), transparent);
      text-shadow: 0 2px 14px #000c, 0 1px 2px #000e;
      text-align: start;
      .title { font-weight: 700; line-height: 1.16; letter-spacing: -.02em; }
      .title-text { -webkit-line-clamp: 2; }
      .count { border: 0; background: none; padding: 0; font-size: 1.3rem; font-weight: 600; line-height: 1.35; }
    }
  }

  @media (max-width: 768px) {
    border-radius: 1.1rem;
    &[data-layout='poster'] > .kind-tag { top: 1.2rem; font-size: .9rem; }
    &[data-layout='poster'] > .information {
      padding: 2.7rem .6rem 0;
      .title { font-size: 1.4rem; }
      .kind-line, .count { margin-top: .5rem; padding: .2rem .6rem; font-size: 1rem; }
    }
    > .information .title { font-size: 1.6rem; }
    > .information .kind-line, > .information .count { font-size: 1.1rem; }
  }
`

/** A listed work is already a link. Catalogue cards use a separate, keyboard-accessible title link. */
export const PosterCaption = ({ title = '', to, progress, count }: {
  title?: string, to?: Path, progress?: ComponentChildren, count?: string
}) => {
  const name = `title-text${title.length > 46 ? ' long' : title.length > 28 ? ' medium' : ''}`
  return (
    <div className="information">
      <div className="title">
        {to
          ? <Link className={name} dir="auto" to={to} aria-label={title}>{title}</Link>
          : <span className={name} dir="auto">{title}</span>}
      </div>
      {progress ? <div className="kind-line">{progress}</div> : count && <span className="count">{count}</span>}
    </div>
  )
}
