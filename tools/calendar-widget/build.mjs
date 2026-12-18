// Builds the package's entries, the Home calendar's among them, into the folder given, as tests/widget-calendar.spec.ts
// does. With `light`, the calendar is told FKN's Light theme through its one place (tests/widget-calendar-scheme.ts).
//   node tools/calendar-widget/build.mjs <out dir> [light]
import { join, resolve } from 'node:path'
import { build } from 'vite-plus'

import { toldScheme } from '../../tests/widget-calendar-scheme.ts'

const root = resolve(import.meta.dirname, '../..')
const [out, scheme] = process.argv.slice(2)
if (!out) throw new Error('usage: node tools/calendar-widget/build.mjs <out dir> [light]')
await build({
  configFile: join(root, 'vite.lib.config.ts'),
  root,
  logLevel: 'error',
  build: { outDir: resolve(out) },
  plugins: scheme === 'light' ? [toldScheme('light')] : [],
})
console.log('built', resolve(out), scheme ?? 'dark')
