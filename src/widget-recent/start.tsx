import type { Widget, WidgetContext } from '@banou/social'
import type { RecentTitle, VisiblePost } from './posts'

import { css, Global } from '@emotion/react'
import { render } from 'preact'
import { useRef, useState } from 'preact/hooks'

import { useFit } from '../widget-picks/fit'
import { MESSAGES } from '../widget-picks/messages'
import { themeStyle } from '../widget-picks/theme'
import { FULL_HEIGHT, globalStyle } from '../widget-picks/ui'
import { isRightToLeft, LANGUAGE, t } from '../widget-picks/words'
import { recentTitles } from './posts'

const style = css`
  --space: .875rem;
  container-type: inline-size;
  padding: var(--space);
  max-block-size: ${FULL_HEIGHT};
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  h2 { margin: 0; font-size: 1.1rem; line-height: 1.25; overflow-wrap: anywhere; }
  .filters { display: flex; gap: 1rem; flex-wrap: wrap; border-bottom: 1px solid var(--line); margin: .35rem 0 var(--space); }
  button {
    min-block-size: 44px; min-inline-size: 44px; max-inline-size: 100%;
    cursor: pointer; padding: 0; font-weight: 600; overflow-wrap: anywhere;
    background: transparent; border: 0; border-bottom: 2px solid transparent; color: var(--muted);
    &[aria-pressed=true] { color: var(--text); border-bottom-color: var(--accent); }
    &:disabled { cursor: default; opacity: .65; }
  }
  ul {
    display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
    list-style: none; margin: 0; padding: 0; gap: var(--space);
  }
  li { min-width: 0; }
  a { display: grid; text-decoration: none; gap: .15rem; overflow-wrap: anywhere; color: var(--text); }
  .art { aspect-ratio: 3/4; max-height: 10.5rem; width: 100%; background: var(--raised); border-radius: .4rem; overflow: hidden; margin-bottom: .35rem; }
  img:not([hidden]) { width: 100%; height: 100%; display: block; object-fit: cover; }
  b { line-height: 1.3; font-size: .875rem; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
  a:hover b { text-decoration: underline; }
  time, .detail { font-size: .8125rem; color: var(--muted); }
  @container (min-width: 30rem) { ul { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
`

const date = new Intl.DateTimeFormat(LANGUAGE, { day: 'numeric', month: 'short', year: 'numeric', numberingSystem: 'latn' })
const filters = ['all', 'watched', 'read'] as const

const Shelf = ({ mount, titles }: { mount: Widget, titles: RecentTitle[] }) => {
  const panel = useRef<HTMLElement>(null)
  useFit(mount, panel)
  const [chosen, set] = useState<typeof filters[number]>('all')
  const filter = titles.some(title => title.medium === chosen) ? chosen : 'all'
  const shown = filter === 'all' ? titles : titles.filter(title => title.medium === filter)
  return (
    <section data-recent css={style} ref={panel}>
      <h2>{t(MESSAGES.recently)}</h2>
      <div className="filters">
        {filters.map(kind => <button key={kind} type="button" data-filter={kind}
          aria-pressed={kind === filter} disabled={kind !== 'all' && !titles.some(title => title.medium === kind)}
          onClick={() => set(kind)}>{t(MESSAGES[kind])}</button>)}
      </div>
      <ul>
        {shown.slice(0, 4).map(title => (
          <li key={title.link}>
            <a href={title.link} rel="noreferrer" title={title.title}
              onClick={event => { event.preventDefault(); void mount.open(title.link).catch(() => {}) }}>
              <span className="art">
                {title.image && <img alt="" decoding="async" crossOrigin="anonymous" referrerPolicy="no-referrer"
                  key={title.image} src={title.image} onError={event => { event.currentTarget.hidden = true }}/>}
              </span>
              <b dir="auto">{title.title}</b>
              <span className="detail" dir="auto">{title.completed ? t(MESSAGES.completed) : title.detail}</span>
              <time dateTime={new Date(title.at).toISOString()}>{date.format(title.at)}</time>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Social selects the visitor's visible Stub posts. Older hosts and an empty feed reveal no titles. */
export const start = (mount: Widget) => {
  const html = document.documentElement
  html.lang = LANGUAGE
  html.dir = isRightToLeft(LANGUAGE) ? 'rtl' : 'ltr'
  const root = document.body.appendChild(document.createElement('div'))
  let live = true
  mount.watch((told: WidgetContext & { posts?: readonly VisiblePost[] }) => {
    if (!live) return
    for (const [name, value] of Object.entries(themeStyle(told?.theme))) html.style.setProperty(name, value)
    const titles = recentTitles(told?.posts)
    render(<>
      <Global styles={globalStyle}/>
      {titles.length ? <Shelf key={told.name} mount={mount} titles={titles}/>
        : told?.editing ? <p role="status">{t(MESSAGES.noRecent)}</p> : null}
    </>, root)
  }).catch(() => { if (live) render(null, root) })
  return () => {
    live = false
    render(null, root)
    root.remove()
  }
}
