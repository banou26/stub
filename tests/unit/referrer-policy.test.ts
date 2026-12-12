import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { expect, test } from 'vite-plus/test'

// A picture writes its referrerPolicy before its src. preact sets a new element's properties in the order they are
// written, and Chromium starts loading a picture it still holds in memory, as after a reload, the moment its src is set,
// with the policy the element has then. On a first load the picture starts later, once the policy is set, so only a
// reload showed it: a reading platform's image host was told stub's address for every picture (measured 2026-12-12,
// tests/read-page.spec.ts). An iframe starts loading only once it is in the document, after all its properties are set.
const ROOT = join(import.meta.dirname, '..', '..')
const SOURCES = join(ROOT, 'src')

const sources = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? sources(join(directory, entry.name))
  : entry.name.endsWith('.tsx') ? [join(directory, entry.name)]
  : [])

/** Each tag of `code` with a referrerPolicy: its name, the line it opens on, and whether it sets src before the policy. */
const policies = (code: string) => [...code.matchAll(/\breferrerPolicy=/g)].map(({ index }) => {
  const [name, opened] = [...code.slice(0, index).matchAll(/<([a-z][\w-]*)(?=\s)/g)].map(({ 1: name, index }) => [name!, index] as const).at(-1)!
  return { name, line: code.slice(0, opened).split('\n').length, srcFirst: /\ssrc=/.test(code.slice(opened, index)) }
})

test('no picture sets its src before its referrerPolicy', () => {
  const found = sources(SOURCES).flatMap(file => policies(readFileSync(file, 'utf8'))
    .filter(({ name, srcFirst }) => name === 'img' && srcFirst)
    .map(({ line }) => `${relative(ROOT, file)}:${line}`))
  expect(found).toEqual([])
})

test('the control: the pictures with a referrerPolicy are read, and a src written first is found however the tag is written', () => {
  const read = sources(SOURCES).flatMap(file => policies(readFileSync(file, 'utf8')).some(({ name }) => name === 'img') ? [relative(ROOT, file)] : [])
  expect(read).toEqual(expect.arrayContaining([
    'src/components/party-avatar.tsx', 'src/components/reader/index.tsx', 'src/router/home/chapters.tsx', 'src/router/read/index.tsx',
  ]))
  expect(policies([
    '<img src={picture} alt="" referrerPolicy="no-referrer"/>',
    '<img alt="" referrerPolicy="no-referrer" src={picture}/>',
    '<img src={a} alt=""/><img referrerPolicy="no-referrer" src={b}/>',
    '<img src={a} onError={() => setFailed(seen => new Set(seen).add(a))} referrerPolicy="no-referrer"/>',
    '<img\n  key={tried}\n  src={url}\n  referrerPolicy="no-referrer"\n/>',
    '<img\n  key={tried}\n  referrerPolicy="no-referrer"\n  src={url}\n  data-src={url}\n/>',
    '<iframe src={url} referrerPolicy="no-referrer"/>',
  ].join('\n'))).toEqual([
    { name: 'img', line: 1, srcFirst: true }, { name: 'img', line: 2, srcFirst: false }, { name: 'img', line: 3, srcFirst: false },
    { name: 'img', line: 4, srcFirst: true }, { name: 'img', line: 5, srcFirst: true }, { name: 'img', line: 10, srcFirst: false },
    { name: 'iframe', line: 16, srcFirst: true },
  ])
})
