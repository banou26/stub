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

  /* Leave a line above the title so a late kind never shifts the caption. Fade only past the words. */
  > .information {
    --fade: 8rem;
    position: absolute;
    inset: 0 0 auto;
    padding: 4rem 1.5rem var(--fade);
    background: linear-gradient(#090a0ee6, #090a0ea8 calc(100% - var(--fade)), transparent);
    text-align: center;
    text-shadow: 0 2px 14px #000c, 0 1px 2px #000e;
    pointer-events: none;

    .title {
      font-size: 2.2rem;
      font-weight: 800;
      line-height: 1.16;
      letter-spacing: -.02em;
      text-transform: uppercase;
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
      padding: .25rem .8rem;
      border: 1px solid #ffffff80;
      border-radius: 1rem;
      background: #0a0b1066;
      font-size: 1.2rem;
      font-weight: 600;
      line-height: 1.35;
      font-variant-numeric: tabular-nums;
      overflow-wrap: anywhere;
    }
    .facts { display: flex; justify-content: center; flex-wrap: wrap; gap: 0 .8rem; }
    .new { color: #8fd18f; }
  }

  &[data-layout='poster'] {
    > .kind-tag {
      inset: 1.8rem 1rem auto;
      padding: 0;
      background: none;
      text-align: center;
      text-transform: uppercase;
      letter-spacing: .12em;
      font-size: 1.1rem;
      text-shadow: 0 1px 6px #000d;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    > .information .medium { font-size: .86em; }
    > .information .long { font-size: .75em; }
  }

  &[data-layout='landscape'] {
    aspect-ratio: 16 / 9;
    background-position: center 30%;
    > [data-friends] { inset-block: .8rem auto; inset-inline: auto .8rem; }
    > .information {
      inset: auto 0 0;
      padding: 5rem 1.8rem 1.6rem;
      background: linear-gradient(to top, #07070af2, #07070aad calc(100% - 5rem), transparent);
      text-align: start;
      .title { text-transform: none; font-weight: 700; }
      .title-text { -webkit-line-clamp: 2; }
      .count { border: 0; background: none; padding: 0; font-size: 1.3rem; }
    }
  }

  @media (max-width: 768px) {
    border-radius: 1.1rem;
    &[data-layout='poster'] > .kind-tag { top: 1rem; font-size: 1rem; letter-spacing: .08em; }
    &[data-layout='poster'] > .information { --fade: 5rem; padding: 2.9rem .9rem var(--fade); }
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
