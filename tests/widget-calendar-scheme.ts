import type { Plugin } from 'vite-plus'

import { dirname, join, resolve } from 'node:path'

const SCHEME = join(import.meta.dirname, '..', 'src', 'widget-calendar', 'scheme')

/**
 * A build plugin that tells the Home calendar FKN's `scheme` the way Home will once it tells a widget its theme:
 * through src/widget-calendar/scheme.ts, the one place a told theme plugs in. Nothing of it reaches the package.
 */
export const toldScheme = (scheme: 'light' | 'dark'): Plugin => ({
  name: 'spec-told-scheme',
  enforce: 'pre',
  resolveId: (source, importer) => importer && resolve(dirname(importer), source) === SCHEME ? '\0spec-told-scheme' : undefined,
  load: id => id === '\0spec-told-scheme' ? `export const widgetScheme = () => ${JSON.stringify(scheme)}` : undefined,
})
