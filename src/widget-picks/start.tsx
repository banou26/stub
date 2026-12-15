import type { Widget as Mount, WidgetContext } from '@banou/social'

import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { type Client, Provider } from 'urql'
import { never } from 'wonka'

import { readPicks } from './data'
import { MESSAGES } from './messages'
import { themeStyle } from './theme'
import { buttonStyle } from './ui'
import { Widget } from './widget'
import { isRightToLeft, LANGUAGE, t } from './words'

// The real client awaits worker startup at module scope. A pending subscription lets the
// editor draw immediately. Changing the provider starts the current requests without
// remounting the search field or losing text entered while the worker was starting.
const waiting = { executeSubscription: () => never }

const Panel = ({ mount, told }: { mount: Mount, told: WidgetContext & { editing?: boolean } }) => {
  const [client, setClient] = useState<Client>()
  const [failure, setFailure] = useState<'timeout' | 'rejected'>()
  const [attempt, setAttempt] = useState(0)
  const needed = told.editing === true || readPicks(told.data).length > 0
  useEffect(() => {
    if (!needed || client) return
    let live = true
    const timer = setTimeout(() => setFailure('timeout'), 15_000)
    void import('../urql').then(({ default: ready }) => {
      if (!live) return
      clearTimeout(timer)
      setFailure(undefined)
      setClient(ready)
    }, () => {
      clearTimeout(timer)
      if (live) setFailure('rejected')
    })
    return () => { live = false; clearTimeout(timer) }
  }, [needed, attempt, client])

  // Module evaluation errors can be cached for this document's lifetime. Only
  // a still-pending worker can resume here without replacing Social's frame.
  const unavailable = needed && failure !== undefined
  return (
    <>
      <div hidden={unavailable}>
        <Provider value={client ?? waiting}><Widget told={told} host={mount}/></Provider>
      </div>
      {unavailable && <div role="alert" style={{ padding: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
        {t(MESSAGES.searchFailed)}
        {failure === 'timeout' && <button type="button" css={buttonStyle} data-retry onClick={() => { setFailure(undefined); setAttempt(n => n + 1) }}>
          {t(MESSAGES.retry)}
        </button>}
      </div>}
    </>
  )
}

/**
 * One mount of the widget, as `serveWidget` hands it: draws into the document at each thing `watch` tells, in the
 * page's theme and the viewer's language, and answers the teardown Social runs when the mount ends.
 */
export const start = (mount: Mount) => {
  const html = document.documentElement
  html.lang = LANGUAGE
  html.dir = isRightToLeft(LANGUAGE) ? 'rtl' : 'ltr'
  const root = document.body.appendChild(document.createElement('div'))
  let live = true
  render(<span role="status">{t(MESSAGES.loading)}</span>, root)
  mount.watch((told) => {
    if (!live) return
    for (const [name, value] of Object.entries(themeStyle(told?.theme))) html.style.setProperty(name, value)
    render(<Panel mount={mount} told={told ?? {}}/>, root)
  }).catch(() => {
    if (live) render(<span role="alert">{t(MESSAGES.searchFailed)}</span>, root)
  })
  return () => {
    live = false
    render(null, root)
    root.remove()
  }
}
