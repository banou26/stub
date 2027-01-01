import { css, keyframes } from '@emotion/react'

const fadeIn = keyframes`
  from { opacity: 0; }
  to { opacity: 1; }
`

// Styles target .theater inside .sr-stage so every rule outranks theater.tsx's later-injected stylesheet
// without !important. No z-index literals are used anywhere; layering relies on grid placement and paint order.
export const screeningStyle = css`
  --sr-gutter: clamp(2rem, 5vw, 8rem);
  --sr-gap: clamp(2.8rem, 4.4vw, 6.4rem);
  position: relative;
  width: 100%;
  padding-top: calc(var(--stub-header-height) + clamp(1.8rem, 2.6vh, 3rem));
  padding-bottom: clamp(2.2rem, 3.2vh, 3.4rem);
  padding-inline: var(--sr-gutter);
  background: #0f0f0f;
  color: #fff;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);

  /* When the catalogue is unavailable, theater.tsx renders only a header spacer instead of .theater. */
  &:not(:has(.theater)) {
    padding: 0;
    border-bottom: none;
  }

  &:not(:has(.theater)) .sr-meta,
  &:not(:has(.theater)) .sr-nav {
    display: none;
  }

  .sr-stage {
    position: relative;
    width: 100%;
    max-width: min(152rem, calc(100svh * 1.85));
    margin-inline: auto;
    display: grid;
    grid-template-columns: minmax(30rem, 40%) minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr) auto;
    column-gap: var(--sr-gap);
    row-gap: 0;
  }

  .sr-meta {
    grid-column: 1;
    grid-row: 1;
    align-self: start;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.5rem 1rem;
    min-width: 0;
    padding-top: 0.2rem;
    padding-bottom: 1.4rem;
  }

  .sr-kind {
    font-size: 1.15rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.88);
    white-space: nowrap;
  }

  .sr-rule {
    display: inline-block;
    width: 1px;
    height: 1.1rem;
    align-self: center;
    background: rgba(255, 255, 255, 0.24);
    flex: none;
  }

  .sr-facts {
    font-size: 1.3rem;
    font-weight: 500;
    line-height: 1.4;
    color: rgba(255, 255, 255, 0.66);
    font-variant-numeric: tabular-nums;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  /* Subgrid keeps .theater as a real layout box while placing its visual stage and text block on our tracks. */
  .sr-stage .theater {
    grid-column: 1 / -1;
    grid-row: 1 / 4;
    position: relative;
    display: grid;
    grid-template-columns: subgrid;
    grid-template-rows: subgrid;
    height: auto;
    min-height: 0;
    overflow: visible;
    pointer-events: none;

    .player-wrapper {
      grid-column: 2;
      grid-row: 1 / 4;
      position: relative;
      inset: auto;
      width: 100%;
      height: auto;
      min-height: 30rem;
      aspect-ratio: 16 / 9;
      align-self: stretch;
      border-radius: 0.8rem;
      overflow: hidden;
      background-color: #151515;
      background-size: cover;
      background-position: center 22%;
      border: 1px solid rgba(255, 255, 255, 0.11);
      box-shadow: 0 2.4rem 6rem rgba(0, 0, 0, 0.52);
      touch-action: pan-y;
      pointer-events: auto;

      &.still::before {
        content: none;
      }

      .shadow {
        height: 28%;
        background: linear-gradient(
          to top,
          rgba(15, 15, 15, 0.5) 0%,
          rgba(15, 15, 15, 0) 100%
        );
        pointer-events: none;
      }

      &:has(.player) .shadow {
        opacity: 0;
      }
    }

    .player-wrapper:not(.still) + .information::before {
      content: none;
    }

    .information {
      grid-column: 1;
      grid-row: 2;
      position: relative;
      inset: auto;
      margin: 0;
      padding: 0.2rem 0 2rem;
      width: 100%;
      max-width: none;
      height: auto;
      max-height: none;
      align-self: center;
      display: flex;
      flex-direction: row;
      flex-wrap: wrap;
      align-items: center;
      align-content: center;
      justify-content: flex-start;
      gap: 1.4rem 1.2rem;
      text-shadow: none;
      text-align: start;
      pointer-events: auto;
      reading-flow: flex-visual;

      .title {
        order: 1;
        flex: 1 0 100%;
        min-width: 0;
        margin: 0;
        font-size: clamp(2.5rem, 2.75vw, 3.6rem);
        font-weight: 800;
        line-height: 1.1;
        letter-spacing: -0.025em;
        color: #fff;
        text-wrap: balance;
        overflow-wrap: anywhere;
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 3;
        overflow: hidden;
        max-height: calc(3 * 1.1em + 0.12em);

        a {
          color: #fff;
          text-decoration: none;
          cursor: pointer;

          &:hover {
            text-decoration: underline;
            text-decoration-thickness: 0.06em;
            text-underline-offset: 0.14em;
            text-decoration-color: rgba(255, 255, 255, 0.52);
          }

          &:focus-visible {
            outline: none;
          }
        }

        &:has(> a:focus-visible) {
          outline: 2px solid #fff;
          outline-offset: 4px;
          border-radius: 0.4rem;
        }

        & > .pending {
          width: min(32rem, 85%);
          max-width: 100%;
          height: 1.15em;
          border-radius: 0.5rem;
        }
      }

      .short-description {
        order: 2;
        flex: 1 0 100%;
        min-width: 0;
        max-width: 48ch;
        margin: 0 0 0.6rem;
        font-size: clamp(1.4rem, 1.05vw, 1.55rem);
        line-height: 1.55;
        max-height: calc(3 * 1.55em);
        color: rgba(255, 255, 255, 0.74);
        white-space: pre-wrap;
        overflow: hidden;

        &:empty {
          display: none;
        }

        &.pending {
          width: min(40rem, 100%);
          max-width: 100%;
          max-height: none;
        }
      }

      .actions {
        order: 3;
        flex: 0 1 auto;
        display: inline-flex;
        align-items: center;
        height: auto;
        min-height: 4.4rem;
        max-width: 100%;
      }

      &:has(.player-controls) .actions:empty {
        display: none;
      }

      .play {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 0.8rem;
        min-height: 4.4rem;
        height: auto;
        max-width: 100%;
        padding-block: 0.8rem;
        padding-inline: 2rem 2.3rem;
        border-radius: 0.6rem;
        background: #fff;
        color: #0f0f0f;
        box-shadow: none;
        font-size: 1.5rem;
        font-weight: 700;
        letter-spacing: 0.01em;
        line-height: 1.2;
        text-decoration: none;
        text-shadow: none;

        &:hover {
          background: rgba(255, 255, 255, 0.86);
        }

        &:focus-visible {
          outline: 2px solid #fff;
          outline-offset: 3px;
        }
      }

      .player-controls {
        order: 4;
        flex: 0 1 auto;
        max-width: 100%;
        padding: 0;
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;

        &:not(:has(.start-trailer)) {
          min-height: 4.4rem;
          padding-inline: 0.7rem 0.9rem;
          border-radius: 0.6rem;
          border: 1px solid rgba(255, 255, 255, 0.16);
          background: rgba(255, 255, 255, 0.05);
        }

        & > .playback {
          color: #fff;

          &.start-trailer {
            min-height: 4.4rem;
            height: auto;
            max-width: 100%;
            padding-block: 0.8rem;
            padding-inline: 1.6rem 1.9rem;
            border-radius: 0.6rem;
            border: 1px solid rgba(255, 255, 255, 0.24);
            background: rgba(255, 255, 255, 0.05);
            color: #fff;
            font-size: 1.45rem;
            font-weight: 600;
            line-height: 1.2;
            gap: 0.7rem;

            &:hover {
              background: rgba(255, 255, 255, 0.13);
              border-color: rgba(255, 255, 255, 0.45);
            }

            &:focus-visible {
              outline: 2px solid #fff;
              outline-offset: 3px;
            }
          }

          &:not(.start-trailer) {
            width: 3.4rem;
            height: 3.4rem;
            border-radius: 0.4rem;

            &:hover {
              background: rgba(255, 255, 255, 0.1);
            }

            .icon-outline {
              display: none;
            }

            .icon-body {
              width: 2rem;
              height: 2rem;
            }
          }
        }

        button.volume-icon {
          width: 3.4rem;
          height: 3.4rem;
          color: #fff;

          &:hover {
            background: rgba(255, 255, 255, 0.1);
          }

          .icon-outline {
            display: none;
          }

          .icon-body {
            width: 2rem;
            height: 2rem;
          }
        }
      }
    }
  }

  /* Dynamic display scale keeps both single-word films and long light-novel titles balanced. */
  &[data-title-length='short'] .sr-stage .theater .information .title {
    font-size: clamp(2.8rem, 3.3vw, 4.4rem);
    line-height: 1.06;
    letter-spacing: -0.03em;
    max-height: calc(3 * 1.06em + 0.12em);
  }

  &[data-title-length='long'] .sr-stage .theater .information .title {
    font-size: clamp(2rem, 2.15vw, 2.75rem);
    font-weight: 700;
    line-height: 1.16;
    letter-spacing: -0.015em;
    max-height: calc(3 * 1.16em + 0.12em);
  }

  &[data-title-length='xl'] .sr-stage .theater .information .title {
    font-size: clamp(1.8rem, 1.8vw, 2.25rem);
    font-weight: 700;
    line-height: 1.22;
    letter-spacing: -0.01em;
    max-height: calc(3 * 1.22em + 0.12em);
  }

  .sr-nav {
    grid-column: 1;
    grid-row: 3;
    align-self: end;
    display: flex;
    align-items: center;
    gap: 1.4rem;
    min-width: 0;
    padding-top: 1.4rem;
    border-top: 1px solid rgba(255, 255, 255, 0.08);
  }

  .sr-steppers {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    flex: none;
  }

  .sr-arrow {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 3.6rem;
    height: 3.6rem;
    padding: 0;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.18);
    background: transparent;
    color: rgba(255, 255, 255, 0.82);
    cursor: pointer;

    &:hover {
      border-color: rgba(255, 255, 255, 0.55);
      background: rgba(255, 255, 255, 0.07);
      color: #fff;
    }

    &:focus-visible {
      outline: 2px solid #fff;
      outline-offset: 2px;
    }
  }

  .sr-track {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
  }

  .sr-pips {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    min-width: 0;
  }

  .sr-pip {
    flex: 1 1 0;
    max-width: 3.6rem;
    min-width: 0.6rem;
    height: 3.6rem;
    padding: 0;
    border: none;
    background: transparent;
    display: flex;
    align-items: center;
    cursor: pointer;

    .sr-pip-bar {
      display: block;
      width: 100%;
      height: 0.2rem;
      border-radius: 99rem;
      background: rgba(255, 255, 255, 0.22);
    }

    &:hover .sr-pip-bar {
      background: rgba(255, 255, 255, 0.55);
    }

    &[aria-pressed='true'] {
      flex-grow: 1.9;
      max-width: 5.4rem;

      .sr-pip-bar {
        height: 0.25rem;
        background: #fff;
      }
    }

    &:focus-visible {
      outline: 2px solid #fff;
      outline-offset: -4px;
      border-radius: 0.4rem;
    }
  }

  .sr-meter {
    display: none;
    width: 100%;
    height: 0.2rem;
    border-radius: 99rem;
    background: rgba(255, 255, 255, 0.18);
    overflow: hidden;
  }

  .sr-meter-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: #fff;
  }

  .sr-counter {
    flex: none;
    display: inline-flex;
    align-items: baseline;
    gap: 0.35rem;
    font-size: 1.25rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: rgba(255, 255, 255, 0.64);
    white-space: nowrap;

    bdi:first-of-type {
      color: #fff;
    }

    .sr-slash {
      color: rgba(255, 255, 255, 0.32);
    }
  }

  @media (max-width: 1099px) {
    --sr-gutter: clamp(1.6rem, 3.2vw, 3.2rem);
    --sr-gap: clamp(2rem, 3vw, 3.2rem);

    .sr-stage {
      grid-template-columns: minmax(26rem, 42%) minmax(0, 1fr);
    }
  }

  @media (max-width: 899px) {
    --sr-gutter: clamp(1.4rem, 3.6vw, 2.4rem);
    padding-top: calc(var(--stub-header-height) + 1.2rem);
    padding-bottom: 2rem;

    .sr-stage {
      max-width: none;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto auto auto auto;
      column-gap: 0;
    }

    .sr-stage .theater {
      grid-column: 1;
      grid-row: 1 / 5;

      .player-wrapper {
        grid-column: 1;
        grid-row: 1;
        min-height: 0;
        aspect-ratio: 16 / 9;
        margin-bottom: 1.6rem;
        border-radius: 0.7rem;
        box-shadow: 0 1.4rem 3.4rem rgba(0, 0, 0, 0.44);
      }

      .information {
        grid-column: 1;
        grid-row: 3;
        align-self: start;
        padding: 0 0 1.6rem;
        gap: 1.1rem 1rem;

        .title {
          font-size: clamp(2.1rem, 5.4vw, 2.9rem);
          line-height: 1.12;
          max-height: calc(3 * 1.12em + 0.12em);
        }

        .short-description {
          max-width: 60ch;
          margin: 0 0 0.4rem;
          font-size: 1.45rem;
          line-height: 1.5;
          max-height: calc(3 * 1.5em);
        }
      }
    }

    &[data-title-length='short'] .sr-stage .theater .information .title {
      font-size: clamp(2.3rem, 6vw, 3.2rem);
      line-height: 1.08;
      max-height: calc(3 * 1.08em + 0.12em);
    }

    &[data-title-length='long'] .sr-stage .theater .information .title {
      font-size: clamp(1.9rem, 4.6vw, 2.4rem);
      line-height: 1.16;
      max-height: calc(3 * 1.16em + 0.12em);
    }

    &[data-title-length='xl'] .sr-stage .theater .information .title {
      font-size: clamp(1.75rem, 4.2vw, 2.1rem);
      line-height: 1.2;
      max-height: calc(3 * 1.2em + 0.12em);
    }

    .sr-meta {
      grid-column: 1;
      grid-row: 2;
      padding: 0 0 0.8rem;
    }

    .sr-nav {
      grid-column: 1;
      grid-row: 4;
      padding-top: 1.2rem;
    }
  }

  @media (max-width: 599px) {
    --sr-gutter: 1.4rem;
    padding-top: calc(var(--stub-header-height) + 1rem);
    padding-bottom: 1.6rem;

    .sr-stage .theater {
      .player-wrapper {
        margin-bottom: 1.2rem;
        border-radius: 0.6rem;
      }

      .information {
        padding-bottom: 1.3rem;
        gap: 1rem 0.8rem;

        .short-description {
          font-size: 1.35rem;
          line-height: 1.48;
          max-height: calc(2 * 1.48em);
        }

        .play {
          padding-inline: 1.6rem 1.8rem;
          font-size: 1.45rem;
        }

        .player-controls > .playback.start-trailer {
          padding-inline: 1.4rem 1.6rem;
          font-size: 1.4rem;
        }
      }
    }

    .sr-kind {
      font-size: 1.1rem;
    }

    .sr-facts {
      font-size: 1.2rem;
    }

    .sr-nav {
      gap: 0.9rem;
      padding-top: 1rem;
    }

    .sr-arrow {
      width: 3.8rem;
      height: 3.8rem;
    }

    .sr-pips {
      gap: 0.4rem;
    }

    .sr-track[data-many] .sr-pips {
      display: none;
    }

    .sr-track[data-many] .sr-meter {
      display: block;
    }
  }

  @media (pointer: coarse) {
    .sr-arrow {
      width: 4.2rem;
      height: 4.2rem;
    }

    .sr-pip {
      height: 4.2rem;
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .sr-meta {
      animation: ${fadeIn} 200ms ease-out;
    }

    .sr-stage .theater .information .play,
    .sr-stage .theater .information .player-controls > .playback,
    .sr-arrow {
      transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
    }

    .sr-pip {
      transition: flex-grow 220ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    .sr-pip .sr-pip-bar {
      transition: background-color 160ms ease;
    }

    .sr-meter-fill {
      transition: width 220ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    .sr-stage .theater .player-wrapper .shadow {
      transition: opacity 220ms ease;
    }
  }
`
