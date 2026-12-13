import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { expect, test } from 'vite-plus/test'

// The widget ships beside the app and shares nothing with it at run time: no page of stub imports it, and it imports of
// stub only its own folder, the import free language matcher and the catalogues' words. vite.widget.config.ts refuses
// the same at build time, from what the bundle holds.
const ROOT = join(import.meta.dirname, '..', '..', '..')
const WIDGET = join(ROOT, 'src', 'widget-picks')

const sources = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? (entry.name === 'generated' ? [] : sources(join(directory, entry.name)))
  : /\.tsx?$/.test(entry.name) ? [join(directory, entry.name)]
  : [])

/** Every module `code` imports or globs, as written. */
const importsOf = (code: string) => [...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|import\.meta\.glob\(\s*)['"]([^'"]+)['"]/g)].map(([, specifier]) => specifier!)

test('no page of stub imports the widget', () => {
  const found = sources(join(ROOT, 'src'))
    .filter(file => !file.startsWith(WIDGET))
    .filter(file => importsOf(readFileSync(file, 'utf8')).some(specifier => specifier.includes('widget-picks')))
  expect(found.map(file => relative(ROOT, file))).toEqual([])
})

test('the widget imports of stub its own folder, the language matcher and the catalogues alone', () => {
  const allowed = [join(ROOT, 'src/i18n/best-language'), join(ROOT, 'src/locales/*.json')]
  const found = sources(WIDGET).flatMap(file => importsOf(readFileSync(file, 'utf8'))
    .filter(specifier => specifier.startsWith('.'))
    .map(specifier => resolve(file, '..', specifier))
    .filter(path => !path.startsWith(WIDGET) && !allowed.includes(path))
    .map(path => `${relative(ROOT, file)}: ${relative(ROOT, path)}`))
  expect(found).toEqual([])
})

test('the control: each form of import is read', () => {
  expect(importsOf(`import a from './a'\nimport type { B } from "../b"\nconst c = await import('./c')\nimport './d'\nconst e = import.meta.glob('../e/*.json', { eager: true })`))
    .toEqual(['./a', '../b', './c', './d', '../e/*.json'])
})
