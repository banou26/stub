import type { ComponentChildren } from 'preact'
import type { Path } from 'wouter'

import { css } from '@emotion/react'
import { Link } from 'wouter'

import KindTag, { type Kinded } from './kind-tag'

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

    container-type: inline-size;
    > .information, > .kind-tag, > .studio {
      font-family: Poppins, Montserrat, system-ui, sans-serif;
      text-align: center;
      text-transform: uppercase;
      text-shadow: 0 1px 4px #0006;
    }

    /* Reserve the studio line while the catalogue is still filling in the title. */
    > .information {
      inset: 0 0 auto;
      padding: max(2.55rem, 13.45cqw) 5cqw 0;
      .title {
        font-size: 9.78cqw;
        font-weight: 700;
        line-height: 1.07;
      }
      .medium { font-size: max(1.25rem, 8.85cqw); }
      .long { font-size: max(1.15rem, 7.48cqw); }
      .kind-line, .count {
        font-size: max(.95rem, 3.54cqw);
        line-height: 1.12;
        padding: max(.15rem, 1.12cqw) 2.92cqw;
        border-radius: 10rem;
        vertical-align: top;
        background: transparent;
        margin-top: max(.45rem, 2.45cqw);
      }
      .count + .count { margin-inline-start: 1.85cqw; }
      .facts > .new { color: inherit; }
    }
    > .kind-tag, > .studio {
      position: absolute;
      inset: 8.35cqw 5cqw auto;
      padding: 0;
      background: none;
      border-radius: 0;
      font-size: max(.9rem, 3.45cqw);
      font-weight: 500;
      line-height: 1.1;
      text-shadow: 0 1px 4px #0008;
      white-space: nowrap;
      pointer-events: none;
      overflow: hidden;
      text-overflow: ellipsis;
      opacity: calc(1 - var(--lift-art, 0));
    }
  }

  &[data-layout='landscape'] {
    aspect-ratio: 16 / 9;
    background-position: center 30%;
    > .kind-tag {
      background: transparent;
      border: 1px solid #ffffffad;
      border-radius: 10rem;
      font: 500 1.05rem/1.25 Poppins, Montserrat, system-ui, sans-serif;
      text-transform: uppercase;
      text-shadow: 0 1px 3px #000, 0 0 2px #000;
      box-shadow: 0 0 2px #0008, inset 0 0 2px #0008;
    }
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
    > .information .title { font-size: 1.6rem; }
    > .information .kind-line, > .information .count { font-size: 1.1rem; }
  }
`

/** The format stands in until the catalogue names a studio. */
export const PosterLabel = ({ media }: { media: Kinded & { studios?: readonly string[] | null } }) => {
  const studio = media.studios?.find(name => name.trim())
  return studio ? <span className="studio" dir="auto">{studio}</span> : <KindTag media={media}/>
}

/** A listed work is already a link. Catalogue cards use a separate, keyboard-accessible title link. */
export const PosterCaption = ({ title = '', to, progress, count, rating }: {
  title?: string, to?: Path, progress?: ComponentChildren, count?: string, rating?: string
}) => {
  const name = `title-text${title.length > 34 ? ' long' : title.length > 24 ? ' medium' : ''}`
  return (
    <div className="information">
      <div className="title">
        {to
          ? <Link className={name} dir="auto" to={to} aria-label={title}>{title}</Link>
          : <span className={name} dir="auto">{title}</span>}
      </div>
      {progress ? <div className="kind-line">{progress}</div> : count && <span className="count">{count}</span>}
      {rating && <span className="count rating" dir="ltr">{rating}</span>}
    </div>
  )
}
