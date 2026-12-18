// Builds the package's entries, the Home calendar's among them, into the folder given, as tests/widget-calendar.spec.ts
// does.
//   node tools/calendar-widget/build.mjs <out dir>
import { join, resolve } from 'node:path'
import { build } from 'vite-plus'

const root = resolve(import.meta.dirname, '../..')
const [out] = process.argv.slice(2)
if (!out) throw new Error('usage: node tools/calendar-widget/build.mjs <out dir>')
await build({ configFile: join(root, 'vite.lib.config.ts'), root, logLevel: 'error', build: { outDir: resolve(out) } })
console.log('built', resolve(out))
