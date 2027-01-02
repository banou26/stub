import { css } from '@emotion/react'

/** Related settings share one surface. Each row owns its controls and can wrap independently. */
export const sectionStyle = css`
  min-width: 0;
  container: settings / inline-size;

  h3 {
    font-size: inherit;
    font-weight: 550;
    color: var(--stub-text, #f3f3f4);
  }

  .rows {
    display: flex;
    flex-direction: column;
    min-width: 0;
    border: 1px solid var(--settings-line);
    border-radius: 1.2rem;
    background: var(--settings-panel);
  }

  .rows + .rows { margin-block-start: 1.6rem; }
  .rows > * + * { border-block-start: 1px solid var(--settings-line); }
  .row {
    display: flex;
    flex-direction: column;
    gap: .6rem;
    padding: 1.1rem var(--settings-pad);
    min-width: 0;
  }

  .row:has(> select), .row[data-setting='notifications'] {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: .6rem 1.4rem;
    padding-block: .9rem;
  }

  .row .head { display: flex; flex-wrap: wrap; align-items: center; gap: .6rem 1rem; }
  .row p { font-size: 1.3rem; color: var(--settings-muted); text-wrap: pretty; }
  .note { font-size: 1.3rem; color: var(--stub-text, #dddde2); }
  /* Keep empty live regions in the accessibility tree. */
  .note:empty {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .note.error, [role=alert] { color: var(--stub-error, #ffa29b); }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: .7rem;
  }

  a.link { color: var(--settings-accent); font-size: 1.3rem; }
  a.link:hover { color: var(--stub-accent, #ffb88c); }

  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: .65rem;
    max-width: 100%;
    min-height: 3.2rem;
    padding: .55rem 1.1rem;
    border: 1px solid var(--stub-edge, #464648);
    border-radius: .7rem;
    cursor: pointer;
    color: var(--stub-text, #f4f4f5);
    background: var(--stub-control, #303033);
    font: inherit;
    font-size: 1.3rem;
    font-weight: 550;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  button svg { flex-shrink: 0; }
  button.secondary { background: var(--stub-control, #ffffff05); border-color: var(--stub-edge, #414145); color: var(--stub-text, #e4e4e7); }
  button:hover:not(:disabled, [aria-disabled='true']) { background: var(--stub-hover, #3c3c40); border-color: var(--stub-edge, #59595e); color: var(--stub-text, #fff); }
  button.danger { background: #f87171; color: #171111; border-color: transparent; }
  button.danger:hover:not(:disabled) { background: #ff9393; color: #171111; }
  button:disabled { opacity: .55; cursor: default; }

  select, input[type=text] {
    min-width: 0;
    max-width: 100%;
    border: 1px solid var(--stub-edge, #414145);
    border-radius: .7rem;
    background-color: var(--stub-control, #242426);
    color: var(--stub-text, #f2f2f4);
    font: inherit;
    font-size: 1.35rem;
    height: 3.5rem;
    padding-inline: 1rem;
  }

  select {
    appearance: none;
    -webkit-appearance: none;
    width: min(24rem, 100%);
    padding-inline: 1rem 3.2rem;
    cursor: pointer;
    text-overflow: ellipsis;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23b9b9bf' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 1rem center;
    background-size: 1.5rem;
  }
  :root[data-stub-palette=light] & select {
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%234b4b53' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  }
  select:dir(rtl) { background-position: left 1rem center; }
  select:disabled { cursor: default; opacity: .55; }
  select:hover, input[type=text]:hover { border-color: var(--stub-edge, #616166); }
  input[type=text]::placeholder { color: var(--settings-muted); }
  input[role=switch] { background-color: #55555a; }
  input[role=switch]:checked { background-color: var(--stub-accent, #ea692f); }
  input[role=switch]:checked::before { background: var(--stub-on-accent, #fff); }
  input[role=switch]:disabled { cursor: default; opacity: .55; }

  label.switch {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1.6rem;
    min-height: 4.8rem;
    padding: 1rem var(--settings-pad);
    color: var(--stub-text, #f3f3f4);
    font-size: 1.4rem;
    font-weight: 500;
    cursor: pointer;
    text-wrap: pretty;
  }
  label.switch:has(input:disabled) { cursor: default; color: var(--settings-muted); }
  label.switch:hover { color: var(--stub-text, #fff); }

  .confirm {
    flex: 1 0 100%;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: .8rem 1.4rem;
    padding: 1rem 1.2rem;
    border-radius: .8rem;
    border: 1px solid #f8717150;
    background: #f871710d;
  }
  .confirm p { color: var(--stub-text, #f6eeee); font-size: 1.35rem; }

  @container settings (max-width: 44rem) {
    .row:has(> select) { display: grid; grid-template-columns: minmax(0, 1fr) 57%; }
    .row:has(> select):where([data-setting='country'], [data-setting='language']) { grid-template-columns: 30% minmax(0, 1fr); }
    .row:has(> select) select { width: 100%; }
  }
  @container settings (max-width: 32rem) {
    .row:has(> select) { grid-template-columns: minmax(0, 1fr); }
  }

  @media (pointer: coarse) {
    button { min-height: 4rem; }
    select, input[type=text] { height: 4rem; }
  }
`
