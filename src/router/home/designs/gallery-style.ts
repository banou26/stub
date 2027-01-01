import { css } from '@emotion/react'

export const GALLERY_WIDE = '(min-width: 1520px)'
export const GALLERY_DESKTOP = '(min-width: 1080px)'
export const GALLERY_TABLET = '(min-width: 640px)'

export const galleryStyle = css`
  --gallery-gutter: max(clamp(1.6rem, 3.5vw, 4.8rem), calc(50vw - 86rem));
  min-height: 100vh;
  padding-top: calc(var(--stub-header-height) + 2.2rem);
  padding-bottom: 6.4rem;
  background: #0f0f0f;
  color: #f5f5f5;

  @media (max-width: 639px) {
    --gallery-gutter: 1.2rem;
    padding-top: calc(var(--stub-header-height) + 1.4rem);
    padding-bottom: 4.8rem;
  }

  @media (max-width: 479px) {
    --gallery-gutter: 1rem;
  }

  .gallery-stage {
    padding-inline: var(--gallery-gutter);
  }

  .gallery-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1.6rem;
    margin-bottom: 2.2rem;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  }

  .gallery-bar.pager-only {
    justify-content: flex-end;
    border-bottom: none;
    margin-bottom: 1.4rem;
  }

  .gallery-tabs {
    min-width: 0;

    & > div {
      gap: 0.4rem 2.2rem;
      align-items: center;
    }

    .tab {
      min-height: 4rem;
      padding: 0.7rem 0.1rem;
      border: 0;
      border-bottom: 2px solid transparent;
      border-radius: 0;
      margin-bottom: -1px;
      background: transparent;
      color: rgba(255, 255, 255, 0.56);
      font-family: inherit;
      font-size: 1.35rem;
      font-weight: 600;
      letter-spacing: 0.03em;
      transition: color 150ms ease, border-color 150ms ease;
    }

    .tab:hover {
      color: rgba(255, 255, 255, 0.9);
    }

    .tab:focus-visible {
      outline: 2px solid rgba(255, 255, 255, 0.85);
      outline-offset: 3px;
      border-radius: 0.2rem;
    }

    .tab.active {
      background: transparent;
      color: #ffffff;
      border-color: transparent;
      border-bottom-color: #ffffff;
    }
  }

  .gallery-pager {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding-bottom: 0.5rem;

    .pager-dots {
      display: inline-flex;
      align-items: center;
      gap: 0.2rem;
      margin-inline: 0.3rem;
    }

    .pager-dot {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 2.2rem;
      height: 3.2rem;
      padding: 0 0.3rem;
      border: 0;
      background: transparent;
      cursor: pointer;

      &::before {
        content: '';
        display: block;
        width: 0.9rem;
        height: 0.2rem;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.26);
        transition: width 180ms ease, background-color 180ms ease;
      }

      &:hover::before {
        background: rgba(255, 255, 255, 0.62);
      }

      &[aria-current='page']::before {
        width: 2rem;
        background: #ffffff;
      }

      &:focus-visible {
        outline: 2px solid rgba(255, 255, 255, 0.85);
        outline-offset: 1px;
        border-radius: 0.4rem;
      }
    }

    .pager-count {
      display: none;
      align-items: baseline;
      gap: 0.3rem;
      min-width: 4.4rem;
      justify-content: center;
      font-size: 1.25rem;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: rgba(255, 255, 255, 0.72);

      .pager-current {
        color: #ffffff;
      }
    }

    .pager-step {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 3.4rem;
      height: 3.4rem;
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 50%;
      background: transparent;
      color: rgba(255, 255, 255, 0.86);
      cursor: pointer;
      transition: border-color 150ms ease, color 150ms ease, background-color 150ms ease;

      &:hover:not([aria-disabled='true']) {
        border-color: rgba(255, 255, 255, 0.46);
        background: rgba(255, 255, 255, 0.08);
        color: #ffffff;
      }

      &:focus-visible {
        outline: 2px solid rgba(255, 255, 255, 0.85);
        outline-offset: 2px;
      }

      &[aria-disabled='true'] {
        opacity: 0.28;
        cursor: default;
      }
    }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  }

  .gallery-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1.1rem;
  }

  .poster-skeleton {
    width: 100%;
    aspect-ratio: 5 / 7;
    border-radius: 1.4rem;
  }

  @media ${GALLERY_TABLET} {
    .gallery-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 1.6rem;
    }
  }

  @media ${GALLERY_DESKTOP} {
    .gallery-grid {
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 1.8rem;
    }
  }

  @media ${GALLERY_WIDE} {
    .gallery-grid {
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 2rem;
    }
  }

  @media (max-width: 639px) {
    .gallery-bar {
      flex-wrap: wrap;
      row-gap: 0.8rem;
      margin-bottom: 1.6rem;
    }

    .gallery-tabs > div {
      gap: 0.2rem 1.4rem;
    }

    .gallery-tabs .tab {
      font-size: 1.3rem;
      min-height: 3.8rem;
    }

    .gallery-pager {
      margin-inline-start: auto;
      padding-bottom: 0.4rem;

      .pager-dots {
        display: none;
      }

      .pager-count {
        display: inline-flex;
      }

      .pager-step {
        width: 3.4rem;
        height: 3.4rem;
      }
    }

    .poster-skeleton {
      border-radius: 1.1rem;
    }
  }

  @media (max-width: 479px) {
    .gallery-grid {
      gap: 0.85rem;
    }

    .gallery-tabs > div {
      gap: 0.1rem 1.1rem;
    }

    .gallery-tabs .tab {
      font-size: 1.25rem;
    }
  }

  .gallery-shelves {
    margin-top: 4.8rem;
    padding-top: 3.6rem;
    border-top: 1px solid rgba(255, 255, 255, 0.07);

    @media (max-width: 639px) {
      margin-top: 3.2rem;
      padding-top: 2.4rem;
    }

    .home-row {
      --card-gutter: var(--gallery-gutter);
    }

    .home-row + .home-row {
      margin-top: 4.2rem;
    }

    @media (max-width: 768px) {
      .home-row + .home-row {
        margin-top: 2.8rem;
      }
    }

    .home-row > h2.title {
      margin-inline: var(--gallery-gutter);
    }

    .home-row > h2.title,
    .home-row > div > h2.title {
      font-size: clamp(1.8rem, 2vw, 2.4rem);
      font-weight: 700;
      letter-spacing: -0.02em;
      color: rgba(255, 255, 255, 0.94);
      text-shadow: none;
      padding-bottom: 1.2rem;
    }

    .home-row > h2.title a,
    .home-row > div > h2.title a {
      padding-bottom: 0;
      gap: 0.8rem;
    }

    .home-row > h2.title a .more,
    .home-row > div > h2.title a .more {
      width: 2.6rem;
      height: 2.6rem;
      border-color: rgba(255, 255, 255, 0.22);
      background: transparent;
      color: rgba(255, 255, 255, 0.8);
    }

    .home-row > h2.title a .more svg,
    .home-row > div > h2.title a .more svg {
      width: 1.5rem;
      height: 1.5rem;
    }

    .discovery-tabs {
      margin-inline: var(--gallery-gutter);
      border-bottom-color: rgba(255, 255, 255, 0.08);
      font-size: 1.65rem;
    }

    .list-container > .scroll-button {
      width: 4.4rem;
      height: 4.4rem;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 50%;
      background: rgba(12, 13, 17, 0.84);
      backdrop-filter: blur(8px);
      color: #ffffff;
    }

    .list-container > .scroll-button:hover {
      border-color: rgba(255, 255, 255, 0.44);
      background: rgba(18, 19, 24, 0.94);
    }

    .virtual-list .card {
      border-radius: 1.2rem;
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.09);
    }

    .virtual-list .card .kind-tag {
      padding: 0.25rem 0.75rem;
      border: 1px solid rgba(255, 255, 255, 0.3);
      border-radius: 999px;
      background: rgba(10, 11, 16, 0.56);
      backdrop-filter: blur(4px);
      font-size: 1.05rem;
      font-weight: 600;
      letter-spacing: 0.05em;
      text-transform: uppercase;
    }

    .virtual-list .card .information {
      padding: 2.4rem 1.4rem 1rem;
      text-shadow: 0 1px 8px rgba(0, 0, 0, 0.8);
      background: linear-gradient(
        0deg,
        rgba(9, 10, 14, 0.88) 0%,
        rgba(9, 10, 14, 0.6) 56%,
        rgba(9, 10, 14, 0) 100%
      );
    }

    .virtual-list .card .information .title {
      font-size: 1.85rem;
      font-weight: 800;
      letter-spacing: -0.015em;
      line-height: 1.14;
      margin: 0.2rem 0 0.4rem;
    }

    @media (max-width: 768px) {
      .virtual-list .card .information {
        padding: 1.6rem 0.9rem 0.7rem;
      }

      .virtual-list .card .information .title {
        font-size: 1.45rem;
      }
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .gallery-tabs .tab,
    .gallery-pager .pager-dot::before,
    .gallery-pager .pager-step {
      transition: none;
    }
  }
`

export const posterCardStyle = css`
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  width: 100%;
  aspect-ratio: 5 / 7;
  border-radius: 1.4rem;
  overflow: hidden;
  isolation: isolate;
  container-type: inline-size;
  background: linear-gradient(165deg, #1b1d24 0%, #111217 100%);
  color: #ffffff;
  text-decoration: none;
  transform: translateZ(0);
  transition: transform 260ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 260ms ease;

  &::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.11);
    pointer-events: none;
    transition: box-shadow 220ms ease;
  }

  &:hover {
    color: #ffffff;
    transform: translateY(-0.35rem);
    box-shadow: 0 22px 42px -18px rgba(0, 0, 0, 0.78);
  }

  &:hover::after {
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.3);
  }

  &:focus-visible {
    outline: 2px solid #ffffff;
    outline-offset: 3px;
  }

  &:focus-visible::after {
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.36);
  }

  .poster-art {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 26%;
    transition: transform 420ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  &:hover .poster-art,
  &:focus-visible .poster-art {
    transform: scale(1.035);
  }

  /* Smooth exponential top scrim: protects legibility over bright skies and top cover lettering
     while leaving the generous lower illustration completely full-bleed and vivid. */
  .poster-scrim {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: linear-gradient(
      180deg,
      rgba(9, 10, 14, 0.9) 0%,
      rgba(9, 10, 14, 0.78) 14%,
      rgba(9, 10, 14, 0.54) 28%,
      rgba(9, 10, 14, 0.24) 43%,
      rgba(9, 10, 14, 0.06) 54%,
      rgba(9, 10, 14, 0) 64%
    );
  }

  .poster-header {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: clamp(0.35rem, 2.5cqi, 0.7rem);
    padding: clamp(1rem, 8.5cqi, 2.3rem) clamp(0.75rem, 6.5cqi, 1.8rem) 0;
    min-width: 0;
    width: 100%;
  }

  .poster-kicker {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: clamp(0.95rem, 3.9cqi, 1.08rem);
    font-weight: 600;
    line-height: 1.2;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.86);
    text-shadow: 0 1px 6px rgba(0, 0, 0, 0.82);

    &:lang(ja),
    &:lang(zh),
    &:lang(ko) {
      letter-spacing: 0.06em;
    }
  }

  .poster-title {
    margin: 0;
    max-width: 100%;
    font-family: Montserrat, system-ui, sans-serif;
    font-size: clamp(1.35rem, 9.2cqi, 2.45rem);
    font-weight: 800;
    line-height: 1.06;
    letter-spacing: -0.02em;
    text-transform: uppercase;
    text-align: center;
    text-wrap: balance;
    color: #ffffff;
    text-shadow: 0 2px 14px rgba(0, 0, 0, 0.76), 0 1px 2px rgba(0, 0, 0, 0.88);
    overflow-wrap: break-word;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    overflow: hidden;
    max-height: calc(3 * 1.06em);

    &.medium {
      font-size: clamp(1.2rem, 7.6cqi, 2.02rem);
    }

    &.long {
      font-size: clamp(1.1rem, 6.4cqi, 1.72rem);
      line-height: 1.1;
      max-height: calc(3 * 1.1em);
    }

    &:lang(ja),
    &:lang(zh),
    &:lang(ko) {
      letter-spacing: 0;
      line-height: 1.16;
      max-height: calc(3 * 1.16em);
    }

    &:lang(ar),
    &:lang(he) {
      line-height: 1.18;
      max-height: calc(3 * 1.18em);
    }
  }

  .poster-badges {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: clamp(0.3rem, 2cqi, 0.55rem);
    margin-top: clamp(0.1rem, 1cqi, 0.3rem);
    max-width: 100%;
  }

  .poster-chip {
    display: inline-flex;
    align-items: center;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: clamp(0.18rem, 1.25cqi, 0.34rem) clamp(0.6rem, 3.8cqi, 1.02rem);
    border: 1px solid rgba(255, 255, 255, 0.54);
    border-radius: 999px;
    background: rgba(10, 11, 16, 0.36);
    backdrop-filter: blur(4px);
    color: rgba(255, 255, 255, 0.94);
    font-size: clamp(0.95rem, 4cqi, 1.1rem);
    font-weight: 500;
    line-height: 1.25;
    letter-spacing: 0.04em;
    font-variant-numeric: tabular-nums;
    text-transform: uppercase;
  }

  @container (max-width: 185px) {
    .poster-scrim {
      background: linear-gradient(
        180deg,
        rgba(9, 10, 14, 0.92) 0%,
        rgba(9, 10, 14, 0.8) 18%,
        rgba(9, 10, 14, 0.56) 36%,
        rgba(9, 10, 14, 0.22) 54%,
        rgba(9, 10, 14, 0) 70%
      );
    }

    .poster-kicker {
      letter-spacing: 0.08em;
    }

    .poster-chip {
      padding: 0.16rem 0.58rem;
      border-color: rgba(255, 255, 255, 0.48);
    }
  }

  @media (max-width: 639px) {
    border-radius: 1.1rem;
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;

    &::after,
    .poster-art {
      transition: none;
    }

    &:hover,
    &:hover .poster-art,
    &:focus-visible .poster-art {
      transform: none;
    }
  }
`
