import { css } from '@emotion/react'

import { layer } from '../../../layers'

export const indexViewStyle = css`
  --index-gutter: clamp(1.6rem, 3vw, 4.4rem);
  --index-surface: #16191b;
  --index-active: #9fe7c5;
  --index-surface-alt: #121212;
  --index-border: rgba(255, 255, 255, 0.09);
  --index-border-strong: rgba(255, 255, 255, 0.18);
  --index-ink-muted: rgba(255, 255, 255, 0.68);
  --index-ink-subtle: rgba(255, 255, 255, 0.56);
  --index-mono: 'Fira Code', ui-monospace, SFMono-Regular, Menlo, monospace;

  min-height: 100%;
  padding-top: calc(var(--stub-header-height) + 1.6rem);
  padding-bottom: 2rem;

  @media (min-width: 1768px) {
    --index-gutter: clamp(4.4rem, 6vw, 10rem);
  }

  .index-toolbar {
    position: relative;
    z-index: ${layer.categoryBar};
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1.2rem 2rem;
    padding-inline: var(--index-gutter);
    margin-bottom: 1.8rem;
  }

  .index-tabs {
    min-width: 0;
    flex: 1 1 auto;

    & > div {
      gap: 0.6rem;
    }

    .tab {
      min-height: 3.4rem;
      padding: 0.5rem 1.3rem;
      border-radius: 0.7rem;
      border-color: var(--index-border-strong);
      background: var(--index-surface);
      color: var(--index-ink-muted);
      font-weight: 600;
      font-size: 1.35rem;
    }

    .tab:hover {
      color: #fff;
      border-color: rgba(255, 255, 255, 0.34);
    }

    .tab:focus-visible {
      outline: 2px solid #fff;
      outline-offset: 2px;
    }

    .tab.active {
      background: var(--index-active);
      color: #0f0f0f;
      border-color: var(--index-active);
    }
  }

  .index-workbench {
    display: grid;
    grid-template-columns: minmax(34rem, 0.86fr) minmax(0, 1.34fr);
    gap: clamp(2rem, 2.6vw, 3.2rem);
    align-items: start;
    padding-inline: var(--index-gutter);
  }

  .feature-column {
    position: sticky;
    top: calc(var(--fkn-inset-top, 0px) + var(--stub-header-height) + 1.6rem);
    scroll-margin-block-start: calc(var(--fkn-inset-top, 0px) + var(--stub-header-height) + 1.6rem);
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1.6rem;
  }

  .feature-card {
    border-radius: 1.2rem;
    border: 1px solid var(--index-border);
    background: var(--index-surface);
    overflow: hidden;
  }

  .feature-stage {
    min-width: 0;

    .theater {
      display: flex;
      flex-direction: column;
      height: auto;
      min-height: 0;
      overflow: hidden;
      background: var(--index-surface);
    }

    .theater .player-wrapper {
      position: relative;
      width: 100%;
      height: auto;
      aspect-ratio: 16 / 9;
      flex-shrink: 0;
      overflow: hidden;
      background-color: #191919;
      background-size: cover;
      background-position: center 22%;
    }

    .theater .player-wrapper.still::before {
      background: rgba(0, 0, 0, 0.12);
    }

    .theater .player-wrapper .shadow {
      height: 4.8rem;
      background: linear-gradient(0deg, #141414 0%, rgba(20, 20, 20, 0) 100%);
    }

    .theater .player-wrapper:not(.still) + .information::before {
      content: none;
    }

    .theater .information {
      position: relative;
      inset: auto;
      margin: 0;
      width: 100%;
      max-width: none;
      max-height: none;
      padding: 1.6rem 2rem 1.8rem;
      text-shadow: none;
      background: var(--index-surface);
    }

    .theater .information .player-controls {
      position: absolute;
      bottom: 100%;
      inset-inline-start: 1.6rem;
      padding: 0 0 1.2rem;
      gap: 0.8rem;
    }

    .theater .information .player-controls > .playback {
      width: 3.4rem;
      height: 3.4rem;
      border-radius: 0.65rem;
      border: 1px solid var(--index-border-strong);
      background: rgba(255, 255, 255, 0.05);
      transition: background-color 150ms ease, border-color 150ms ease;

      &:hover {
        background: rgba(255, 255, 255, 0.14);
        border-color: rgba(255, 255, 255, 0.35);
      }

      .icon-outline {
        display: none;
      }

      .icon-body {
        width: 1.8rem;
        height: 1.8rem;
      }
    }

    .theater .information .player-controls > .playback.start-trailer {
      width: auto;
      height: 3.6rem;
      padding-inline: 1.2rem;
      border-radius: 0.7rem;
      border-color: rgba(255, 255, 255, 0.35);
      background: rgb(0 0 0 / 68%);
      font-size: 1.35rem;

      &:hover {
        background: rgba(255, 255, 255, 0.16);
      }
    }

    .theater .information .title {
      margin: 0 0 0.8rem;
      font-size: clamp(2rem, 1.75vw, 2.7rem);
      font-weight: 700;
      line-height: 1.18;
      letter-spacing: -0.02em;
      overflow-wrap: anywhere;
    }

    .theater .information .title > .pending {
      width: 72%;
      max-width: 100%;
    }

    .theater .information .short-description {
      margin: 0 0 1.6rem;
      font-size: 1.45rem;
      line-height: 1.5;
      color: var(--index-ink-muted);
      max-height: 8.8rem;
    }

    .theater .information .short-description.pending {
      width: 100%;
    }

    .theater .information .actions {
      height: auto;
      min-height: 4.2rem;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.8rem;
    }

    .theater .information .play {
      background: var(--index-active);
      color: #112b23;
      height: 4.2rem;
      padding-inline: 1.8rem 2rem;
      border-radius: 0.7rem;
      font-size: 1.5rem;
      font-weight: 700;
    }
  }

  .feature-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem 1.4rem;
    padding: 1.2rem 2rem;
    border-top: 1px solid var(--index-border);
    background: #111111;
  }

  .feature-facts {
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 1rem;
  }

  .feature-rank {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 2.8rem;
    height: 2.2rem;
    padding-inline: 0.6rem;
    border-radius: 0.4rem;
    background: var(--index-active);
    color: #0f0f0f;
    font-family: var(--index-mono);
    font-size: 1.2rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .feature-fact {
    font-size: 1.25rem;
    font-weight: 500;
    color: var(--index-ink-muted);
    white-space: nowrap;
  }

  .feature-fact.mono {
    font-family: var(--index-mono);
    font-variant-numeric: tabular-nums;
  }

  .feature-fact.airing {
    font-family: var(--index-mono);
    font-variant-numeric: tabular-nums;
    color: #8fd18f;
    font-weight: 600;
  }

  .feature-controls {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    flex-shrink: 0;
  }

  .feature-preview-link {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    height: 3.4rem;
    padding-inline: 1rem;
    border-radius: 0.6rem;
    border: 1px solid var(--index-border-strong);
    background: transparent;
    color: rgba(255, 255, 255, 0.88);
    font-size: 1.25rem;
    font-weight: 600;
    white-space: nowrap;
    transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease;

    &:hover {
      background: rgba(255, 255, 255, 0.1);
      border-color: rgba(255, 255, 255, 0.35);
      color: #fff;
    }

    &:focus-visible {
      outline: 2px solid #fff;
      outline-offset: 2px;
    }
  }

  .step-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 3.4rem;
    height: 3.4rem;
    padding: 0;
    border-radius: 0.6rem;
    border: 1px solid var(--index-border-strong);
    background: transparent;
    color: rgba(255, 255, 255, 0.82);
    cursor: pointer;
    transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease;

    &:hover:enabled {
      background: rgba(255, 255, 255, 0.1);
      border-color: rgba(255, 255, 255, 0.35);
      color: #fff;
    }

    &:disabled {
      opacity: 0.35;
      cursor: default;
    }

    &:focus-visible {
      outline: 2px solid #fff;
      outline-offset: 2px;
    }
  }

  .picks-rail {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: calc((100% - 3rem) / 4);
    gap: 1rem;
    overflow-x: auto;
    scroll-snap-type: x proximity;
    padding: 0.2rem 0.2rem 0.6rem;
    margin: -0.2rem -0.2rem -0.6rem;
    scrollbar-width: thin;
    scrollbar-color: rgba(255, 255, 255, 0.22) transparent;
  }

  .pick-tile {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    padding: 0.6rem;
    border-radius: 0.9rem;
    border: 1px solid var(--index-border);
    background: var(--index-surface);
    color: #fff;
    text-align: start;
    font: inherit;
    cursor: pointer;
    scroll-snap-align: start;
    transition: background-color 150ms ease, border-color 150ms ease;

    &:hover {
      background: #1b1b1b;
      border-color: rgba(255, 255, 255, 0.24);
    }

    &[aria-pressed='true'] {
      background: #1e1e1e;
      border-color: rgba(255, 255, 255, 0.72);
    }

    &:focus-visible {
      outline: 2px solid #fff;
      outline-offset: 2px;
    }
  }

  .pick-art {
    position: relative;
    width: 100%;
    aspect-ratio: 5 / 7;
    border-radius: 0.55rem;
    overflow: hidden;
    background: #1c1c1c;

    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }

  .pick-index {
    position: absolute;
    top: 0.5rem;
    inset-inline-start: 0.5rem;
    min-width: 2.2rem;
    height: 2rem;
    padding-inline: 0.45rem;
    border-radius: 0.4rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: rgba(15, 15, 15, 0.84);
    color: rgba(255, 255, 255, 0.9);
    font-family: var(--index-mono);
    font-size: 1.1rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .pick-tile[aria-pressed='true'] .pick-index {
    background: #fff;
    color: #0f0f0f;
    font-weight: 700;
  }

  .pick-title {
    font-size: 1.2rem;
    font-weight: 600;
    line-height: 1.3;
    max-height: calc(2 * 1.3em);
    color: rgba(255, 255, 255, 0.9);
    overflow: hidden;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .index-column {
    min-width: 0;
    border-radius: 1.2rem;
    border: 1px solid var(--index-border);
    background: var(--index-surface-alt);
    overflow: hidden;
  }

  .index-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1.2rem;
    padding: 0 1.6rem;
    border-bottom: 1px solid var(--index-border);
    background: #151515;
  }

  .shelf-tabs {
    min-width: 0;
    display: flex;
    align-items: stretch;
    gap: 0.4rem;
    flex-wrap: wrap;
    width: 100%;
  }

  .shelf-tab {
    flex: 1 1 auto;
    min-width: 0;
    display: inline-flex;
    align-items: center;
    gap: 0.65rem;
    min-height: 4.8rem;
    padding: 0.8rem 1rem;
    border: none;
    border-bottom: 2px solid transparent;
    background: transparent;
    color: var(--index-ink-subtle);
    font: inherit;
    font-size: 1.4rem;
    font-weight: 600;
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: start;
    cursor: pointer;
    transition: color 150ms ease, border-color 150ms ease;

    &:hover {
      color: rgba(255, 255, 255, 0.9);
    }

    &[aria-pressed='true'] {
      color: #fff;
      border-bottom-color: var(--index-active);
    }

    &:focus-visible {
      outline: 2px solid #fff;
      outline-offset: -3px;
      border-radius: 0.4rem;
    }
  }

  .shelf-tab:disabled { opacity: .6; cursor: default; }

  .shelf-heading {
    margin: 0;
    min-height: 4.8rem;
    display: inline-flex;
    align-items: center;
    gap: 0.8rem;
    font-size: 1.55rem;
    font-weight: 700;
    color: #fff;
  }

  .shelf-count {
    flex: none;
    white-space: nowrap;
    font-family: var(--index-mono);
    font-size: 1.15rem;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    color: var(--index-ink-subtle);
  }

  .shelf-tab[aria-pressed='true'] .shelf-count {
    color: rgba(255, 255, 255, 0.78);
  }

  .index-columns-head {
    display: grid;
    grid-template-columns: 3.4rem 4.2rem minmax(0, 1fr) 8.8rem 10.4rem 3.8rem;
    align-items: center;
    gap: 1.2rem;
    padding: 0.9rem 1.6rem;
    border-bottom: 1px solid var(--index-border);
    font-size: 1.1rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--index-ink-subtle);
    user-select: none;

    .col-rank {
      display: inline-flex;
      justify-content: center;
      align-items: center;
    }

    .col-metric {
      text-align: end;
    }
  }

  .index-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .index-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 3.8rem;
    align-items: stretch;
    gap: 1.2rem;
    padding-inline: 1.6rem;
    border-bottom: 1px solid rgba(255, 255, 255, 0.055);
    transition: background-color 140ms ease;

    &:last-child {
      border-bottom: none;
    }

    &:hover {
      background: rgba(255, 255, 255, 0.045);
    }

    &[data-active='true'] {
      background: rgb(159 231 197 / 9%);
    }
  }

  .row-select {
    display: grid;
    grid-template-columns: 3.4rem 4.2rem minmax(0, 1fr) 8.8rem 10.4rem;
    align-items: center;
    gap: 1.2rem;
    min-width: 0;
    width: 100%;
    padding-block: 0.85rem;
    padding-inline: 0;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;

    &:focus-visible {
      outline: 2px solid #fff;
      outline-offset: -2px;
      border-radius: 0.6rem;
    }
  }

  .row-rank {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2.8rem;
    height: 2.4rem;
    margin-inline: auto;
    border-radius: 0.45rem;
    font-family: var(--index-mono);
    font-size: 1.3rem;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    color: var(--index-ink-subtle);
  }

  .index-row[data-active='true'] .row-rank {
    background: var(--index-active);
    color: #0f0f0f;
    font-weight: 700;
  }

  .row-thumb {
    width: 4.2rem;
    height: 5.8rem;
    border-radius: 0.45rem;
    overflow: hidden;
    background: #1d1d1d;
    flex-shrink: 0;

    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }

  .index-row[data-active='true'] .row-thumb {
    box-shadow: 0 0 0 1.5px rgba(255, 255, 255, 0.92);
  }

  .row-main {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .row-title {
    font-size: 1.5rem;
    font-weight: 600;
    line-height: 1.28;
    color: #fff;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row-subtitle {
    font-size: 1.25rem;
    line-height: 1.35;
    color: var(--index-ink-subtle);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row-compact-meta {
    display: none;
    font-size: 1.2rem;
    line-height: 1.35;
    color: var(--index-ink-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row-format {
    font-size: 1.25rem;
    font-weight: 500;
    color: var(--index-ink-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .row-metric {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.15rem;
    font-family: var(--index-mono);
    font-size: 1.2rem;
    font-variant-numeric: tabular-nums;
    color: var(--index-ink-muted);
    text-align: end;
    white-space: nowrap;

    .airing-ep {
      color: #8fd18f;
      font-weight: 600;
    }

    .airing-time {
      font-size: 1.1rem;
      color: var(--index-ink-subtle);
    }

    .trailer-dot {
      display: inline-flex;
      align-items: center;
      color: var(--index-ink-subtle);
    }
  }

  .row-open {
    align-self: center;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 3.6rem;
    height: 3.6rem;
    border-radius: 0.6rem;
    color: var(--index-ink-subtle);
    transition: background-color 150ms ease, color 150ms ease;

    &:hover {
      background: rgba(255, 255, 255, 0.12);
      color: #fff;
    }

    &:focus-visible {
      outline: 2px solid #fff;
      outline-offset: 2px;
      color: #fff;
    }
  }

  .index-row[data-active='true'] .row-open {
    color: rgba(255, 255, 255, 0.85);
  }

  .index-skeleton-row {
    display: grid;
    grid-template-columns: 3.4rem 4.2rem minmax(0, 1fr) 8.8rem 10.4rem 3.8rem;
    align-items: center;
    gap: 1.2rem;
    padding: 0.85rem 1.6rem;
    border-bottom: 1px solid rgba(255, 255, 255, 0.05);

    .sk-rank {
      width: 2.4rem;
      height: 1.6rem;
      margin-inline: auto;
    }

    .sk-thumb {
      width: 4.2rem;
      height: 5.8rem;
      border-radius: 0.45rem;
    }

    .sk-text {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }

    .sk-line-lg {
      width: 66%;
      height: 1.5rem;
    }

    .sk-line-sm {
      width: 44%;
      height: 1.2rem;
    }

    .sk-meta {
      width: 100%;
      height: 1.3rem;
    }
  }

  .index-empty {
    margin: 0;
    padding: 3.2rem 1.8rem;
    text-align: center;
    font-size: 1.5rem;
    color: var(--index-ink-subtle);
  }

  .index-footer {
    border-top: 1px solid var(--index-border);
    background: #151515;
  }

  .index-expand {
    width: 100%;
    min-height: 4.4rem;
    padding: 0.9rem 1.6rem;
    border: none;
    background: transparent;
    color: rgba(255, 255, 255, 0.82);
    font: inherit;
    font-size: 1.35rem;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
    cursor: pointer;
    transition: background-color 150ms ease, color 150ms ease;

    &:hover {
      background: rgba(255, 255, 255, 0.06);
      color: #fff;
    }

    &:focus-visible {
      outline: 2px solid #fff;
      outline-offset: -3px;
    }
  }

  .index-personal,
  .index-reading,
  .index-shelves {
    .home-row {
      --card-gutter: var(--index-gutter);
      margin-top: 3.6rem;
    }

    .home-row > .title {
      margin-inline-start: var(--index-gutter);
      font-size: 2.3rem;
      font-weight: 700;
      letter-spacing: -0.015em;
      text-shadow: none;
      padding-bottom: 1rem;
    }

    .home-row > .title a .more {
      width: 2.6rem;
      height: 2.6rem;
    }

    .home-row > .title a .more svg {
      width: 1.6rem;
      height: 1.6rem;
    }
  }

  .index-shelves:has(.home-row) {
    margin-top: 4rem;
    border-top: 1px solid var(--index-border);
  }

  .shelf-block:first-child > .home-row {
    margin-top: 3rem;
  }

  @media (max-width: 1120px) {
    .index-workbench {
      grid-template-columns: minmax(30rem, 0.85fr) minmax(0, 1.15fr);
      gap: 2rem;
    }

    .index-columns-head {
      grid-template-columns: 3rem 3.8rem minmax(0, 1fr) 9.6rem 3.6rem;
      gap: 1rem;

      .col-format {
        display: none;
      }
    }

    .index-row {
      grid-template-columns: minmax(0, 1fr) 3.6rem;
      gap: 1rem;
    }

    .row-select {
      grid-template-columns: 3rem 3.8rem minmax(0, 1fr) 9.6rem;
      gap: 1rem;
    }

    .row-format {
      display: none;
    }

    .row-thumb {
      width: 3.8rem;
      height: 5.2rem;
    }

    .picks-rail {
      grid-auto-columns: calc((100% - 2rem) / 3);
    }
  }

  @media (min-width: 861px) and (max-width: 1280px) {
    .shelf-tab {
      flex: 1 0 calc(50% - .4rem);
      min-height: 4rem;
      justify-content: space-between;
      padding: .5rem .7rem;
    }
  }

  @media (max-width: 860px) {
    .index-workbench {
      grid-template-columns: minmax(0, 1fr);
      gap: 2rem;
    }

    .feature-column {
      position: static;
    }

    .picks-rail {
      display: none;
    }
  }

  @media (max-width: 768px) {
    --index-gutter: 1.5rem;
    padding-top: calc(var(--stub-header-height) + 0.8rem);

    .index-toolbar {
      flex-wrap: wrap;
      gap: 0;
      margin-bottom: 1.4rem;
    }

    .index-tabs {
      width: 100%;

      & > div {
        flex-wrap: wrap;
        gap: .45rem;
        overflow-x: visible;
        scrollbar-width: none;
        padding-bottom: 0.2rem;

        &::-webkit-scrollbar {
          display: none;
        }
      }

      .tab {
        flex-shrink: 0;
        min-height: 3.6rem;
        flex: 1 0 auto;
        padding: .5rem .7rem;
        font-size: 1.25rem;
      }
    }

    .feature-stage {
      .theater .information {
        padding: 1.4rem 1.4rem 1.6rem;
      }

      .theater .information .title {
        font-size: 2rem;
      }

      .theater .information .short-description {
        font-size: 1.35rem;
        max-height: 6.2rem;
      }

      .theater .information .play {
        height: 4rem;
        font-size: 1.45rem;
      }
    }

    .feature-meta {
      flex-wrap: wrap;
      padding: 1rem 1.4rem;
    }

    .feature-controls {
      margin-inline-start: auto;
    }

    .feature-preview-link,
    .step-button {
      min-height: 3.8rem;
    }

    .step-button {
      width: 3.8rem;
      height: 3.8rem;
    }

    .picks-rail {
      grid-auto-columns: 10.6rem;
      gap: 0.8rem;
    }

    .index-header {
      padding: 0 .8rem;
    }

    .shelf-tab {
      flex: 1 0 calc(50% - .4rem);
      min-width: 0;
      justify-content: space-between;
      white-space: normal;
      text-align: start;
      min-height: 4.4rem;
      padding: 0.8rem 0.7rem;
      font-size: 1.35rem;
    }

    .index-columns-head {
      display: none;
    }

    .index-row {
      grid-template-columns: minmax(0, 1fr) 3.8rem;
      padding-inline: 1rem 0.6rem;
      gap: 0.4rem;
    }

    .row-select {
      grid-template-columns: 2.6rem 3.8rem minmax(0, 1fr);
      gap: 0.9rem;
      padding-block: 0.9rem;
    }

    .row-rank {
      width: 2.4rem;
      height: 2.2rem;
      font-size: 1.2rem;
    }

    .row-title {
      font-size: 1.4rem;
    }

    .row-subtitle,
    .row-format,
    .row-metric {
      display: none;
    }

    .row-compact-meta {
      display: block;
    }

    .row-open {
      width: 3.8rem;
      height: 4.4rem;
    }

    .index-skeleton-row {
      grid-template-columns: 2.6rem 3.8rem minmax(0, 1fr);
      gap: 0.9rem;
      padding: 0.9rem 1rem;

      .sk-meta {
        display: none;
      }
    }

    .index-personal,
    .index-reading,
    .index-shelves {
      .home-row {
        margin-top: 2.4rem;
      }

      .home-row > .title {
        font-size: 1.9rem;
        padding-bottom: 0.6rem;
      }
    }

    .index-shelves:has(.home-row) {
      margin-top: 2.8rem;
    }

    .shelf-block:first-child > .home-row {
      margin-top: 2.2rem;
    }
  }

  @media (max-width: 479px) {
    --index-gutter: 1.2rem;
    .shelf-tab { padding-inline: .5rem; font-size: 1.25rem; }
    .shelf-tab .shelf-count { display: none; }
  }

  @media (prefers-reduced-motion: reduce) {
    .feature-stage .theater .information .player-controls > .playback,
    .feature-preview-link,
    .step-button,
    .pick-tile,
    .shelf-tab,
    .index-row,
    .row-open,
    .index-expand {
      transition: none;
    }
  }
`
