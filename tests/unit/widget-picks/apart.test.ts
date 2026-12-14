import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { expect, test } from 'vite-plus/test'

// The app and both widget entries can share the catalogue without booting one another.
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

test('the widget searches and reads through Stub, with no provider client or private store of its own', () => {
  const code = sources(WIDGET).map(file => readFileSync(file, 'utf8')).join('\n')
  expect(importsOf(code)).toContain('../urql')
  expect(code).toContain('SearchMediaPageDocument')
  expect(code).toContain('GetMediaDetailsDocument')
  expect(code).not.toMatch(/\bfetch\(|localStorage|indexedDB|sessionStorage|https?:\/\/(?!stub\.fkn\.app)/)
})

test('the control: each form of import is read', () => {
  expect(importsOf(`import a from './a'\nimport type { B } from "../b"\nconst c = await import('./c')\nimport './d'\nconst e = import.meta.glob('../e/*.json', { eager: true })`))
    .toEqual(['./a', '../b', './c', './d', '../e/*.json'])
})
