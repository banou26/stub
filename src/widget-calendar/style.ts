import { css } from '@emotion/react'

/** Controls fit in a single bar above the days even in a small Home pane. */
export const controlsStyle = css`
  font-size: 1.3rem;
  font-weight: 600;

  .bar, .views, .options, .dates, button {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }

  .bar {
    justify-content: space-between;
    background: #0f0f0f;
    padding-block: 0.5rem 0.8rem;
  }

  .actions {
    position: sticky;
    top: 0;
    border-bottom: 1px solid #333;
    flex-wrap: wrap;
  }

  .views {
    background: #222;
    padding: 0.3rem;
    gap: 0.2rem;
    border-radius: 1rem;
  }

  button, input {
    font: inherit;
    color: inherit;
    border-radius: 0.8rem;
    background: transparent;
    border: 1px solid transparent;
    padding: 0.7rem 1rem;
    min-height: 3.6rem;
    box-sizing: border-box;
    cursor: pointer;
    overflow-wrap: anywhere;
  }

  button:hover { background: #303033; }
  button:focus-visible, input:focus-visible { outline: 2px solid white; outline-offset: 1px; }

  .save, button[aria-pressed="true"] {
    background: #fff;
    color: #111;
  }

  .save { margin-inline-start: auto; padding-inline: 1.6rem; }
  button:disabled { opacity: 0.4; cursor: default; }

  .settings {
    text-align: start;
    min-width: 0;
    padding: 0.4rem 0.6rem;
    gap: 1rem;
  }

  .settings svg { flex-shrink: 0; }
  .settings span { min-width: 0; }

  strong, small {
    display: block;
    line-height: 1.8rem;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  small { font-size: 1.2rem; color: #bdbdc3; font-weight: 500; }

  fieldset {
    padding: 0;
    margin: 1.6rem 0.4rem;
    min-width: 0;
    border: none;
  }

  legend { padding: 0; margin-bottom: 0.8rem; font-size: 1.4rem; }
  .options, .dates { flex-wrap: wrap; }
  .options button { border-color: #444; border-radius: 2rem; padding-inline: 1.3rem; }
  .dates { margin-top: 1.2rem; gap: 1rem; }
  .dates label { display: grid; gap: 0.5rem; min-width: 0; color: #ccc; }
  input { background: #202022; color: #fff; border-color: #444; min-width: 0; max-width: 100%; }
  [role="alert"] { color: #f8c471; }

  @media (max-width: 520px) {
    .views span { display: none; }
    .views button { padding: 0.8rem; }
  }
`
