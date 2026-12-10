import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'

const root = fileURLToPath(new URL('../..', import.meta.url))

const walk = (dir: string, out: string[] = []) => {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) walk(path, out)
    else out.push(path.slice(root.length))
  }
  return out
}

const src = walk(join(root, 'src'))
const unit = walk(join(root, 'tests/unit'))

// The controls come first: a walk that found nothing would satisfy every emptiness assertion below.
test('the walk can see files at all', () => {
  expect(src.filter(f => f.endsWith('.ts')).length).toBeGreaterThan(0)
  expect(unit.filter(f => f.endsWith('.test.ts')).length).toBeGreaterThanOrEqual(74)
})

test('no test file is left under src/', () => {
  expect(src.filter(f => f.endsWith('.test.ts') || f.endsWith('.test.tsx') || f.endsWith('.spec.ts'))).toEqual([])
})

test('no test fixture is left under src/', () => {
  expect(src.filter(f => f.includes('__fixtures__'))).toEqual([])
})

// an embedding, override or isolate shows as nothing in an editor, a diff or a review, so one is written as a \u escape;
// src/generated is built from the sources' data, not written
test('no file under src/ or tests/ holds a raw bidi control', () => {
  const files = [...src.filter(f => !f.startsWith('src/generated/')), ...walk(join(root, 'tests'))]
  expect(files.filter(f => /[\u202a-\u202e\u2066-\u2069]/.test(readFileSync(join(root, f), 'utf8')))).toEqual([])
})
