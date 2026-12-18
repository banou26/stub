// Builds the package's entries, the Home calendar's among them, into the folder given, as tests/widget-calendar.spec.ts
// does. With --lists, the Trackers page reads the lists of ./lists.ts, a mix of states no picture signs in to read.
//   node tools/calendar-widget/build.mjs <out dir> [--lists]
import { join, resolve } from 'node:path'
import { build } from 'vite-plus'

const root = resolve(import.meta.dirname, '../..')
const [out] = process.argv.slice(2)
if (!out) throw new Error('usage: node tools/calendar-widget/build.mjs <out dir> [--lists]')
const lists = {
  name: 'calendar-pictures-lists',
  enforce: 'pre',
  resolveId: (source, importer) => source === './tracker-lists' && importer?.endsWith('/src/widget-calendar/trackers.tsx') ? join(import.meta.dirname, 'lists.ts') : undefined,
}
await build({
  configFile: join(root, 'vite.lib.config.ts'), root, logLevel: 'error', build: { outDir: resolve(out) },
  plugins: process.argv.includes('--lists') ? [lists] : [],
})
console.log('built', resolve(out))
