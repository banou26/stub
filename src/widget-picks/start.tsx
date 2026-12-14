import type { Widget as Mount } from '@banou/social'

import { render } from 'preact'
import { Provider } from 'urql'
import client from '../urql'

import { themeStyle } from './theme'
import { Widget } from './widget'
import { isRightToLeft, LANGUAGE } from './words'

/**
 * One mount of the widget, as `serveWidget` hands it: draws into the document at each thing `watch` tells, in the
 * page's theme and the viewer's language, and answers the teardown Social runs when the mount ends.
 */
export const start = (mount: Mount) => {
  const html = document.documentElement
  html.lang = LANGUAGE
  html.dir = isRightToLeft(LANGUAGE) ? 'rtl' : 'ltr'
  const root = document.body.appendChild(document.createElement('div'))
  mount.watch((told) => {
    for (const [name, value] of Object.entries(themeStyle(told?.theme))) html.style.setProperty(name, value)
    render(<Provider value={client}><Widget told={told ?? {}} host={mount}/></Provider>, root)
  }).catch(() => {})
  return () => {
    render(null, root)
    root.remove()
  }
}
