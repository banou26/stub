import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { type ESTree, parseSync, Visitor } from 'vite-plus'
import { expect, test } from 'vite-plus/test'

// A picture writes its referrer policy first, with only its key before it: no src, srcSet or spread that may hold one.
// preact sets a new element's properties in the order they are written, and Chromium starts loading a picture it still
// holds in memory, as after a reload, the moment its src or srcset is set, with the policy the element has then. On a
// first load the picture starts later, once the policy is set, so only a reload showed it: after one, the browser asked
// for every picture with stub's address (measured 2026-12-12, tests/read-page.spec.ts), and a host receives that
// address whenever the browser has to ask again for a picture it holds, as for an answer that must be checked again.
// An iframe starts loading only once it is in the document, after all its properties are set.
const ROOT = join(import.meta.dirname, '..', '..')
const SOURCES = join(ROOT, 'src')

const sources = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? sources(join(directory, entry.name))
  : entry.name.endsWith('.tsx') ? [join(directory, entry.name)]
  : [])

const nameOf = (attribute: ESTree.JSXAttributeItem) =>
  attribute.type === 'JSXAttribute' && attribute.name.type === 'JSXIdentifier' ? attribute.name.name : undefined

/** Each tag of `code` with a referrer policy, however it is spelled: its name, the line it opens on, and whether the policy comes first after its key. */
const policies = (code: string) => {
  const { program, errors } = parseSync('tag.tsx', code)
  if (errors.length) throw new Error(errors.map(({ message }) => message).join('\n'))
  const found: { name: string, line: number, first: boolean }[] = []
  new Visitor({
    JSXOpeningElement: ({ name, attributes, start }) => {
      const at = attributes.findIndex(attribute => nameOf(attribute)?.toLowerCase() === 'referrerpolicy')
      if (at === -1) return
      found.push({
        name: code.slice(name.start, name.end),
        line: code.slice(0, start).split('\n').length,
        first: attributes.slice(0, at).every(attribute => nameOf(attribute) === 'key'),
      })
    },
  }).visit(program)
  return found
}

test('no picture writes anything but its key before its referrer policy', () => {
  const found = sources(SOURCES).flatMap(file => policies(readFileSync(file, 'utf8'))
    .filter(({ name, first }) => name === 'img' && !first)
    .map(({ line }) => `${relative(ROOT, file)}:${line}`))
  expect(found).toEqual([])
})

test('the control: the pictures with a referrer policy are read, and anything written before the policy is found however the tag is written', () => {
  const read = sources(SOURCES).flatMap(file => policies(readFileSync(file, 'utf8')).some(({ name }) => name === 'img') ? [relative(ROOT, file)] : [])
  expect(read).toEqual(expect.arrayContaining([
    'src/components/party-avatar.tsx', 'src/components/quick-jump.tsx', 'src/components/reader/index.tsx',
    'src/router/home/chapters.tsx', 'src/router/read/index.tsx',
  ]))
  expect([
    '<img src={picture} alt="" referrerPolicy="no-referrer"/>',
    '<img referrerPolicy="no-referrer" src={picture} alt=""/>',
    '<img alt="" referrerPolicy="no-referrer" src={picture}/>',
    '<img src={a} onError={() => setFailed(seen => new Set(seen).add(a))} referrerPolicy="no-referrer"/>',
    '<img\n  key={tried}\n  src={url}\n  referrerPolicy="no-referrer"\n/>',
    '<img\n  key={tried}\n  referrerPolicy="no-referrer"\n  src={url}\n  data-src={url}\n/>',
    '<img src={url} alt="" referrerpolicy="no-referrer"/>',
    '<img srcSet={`${url} 1x`} alt="" referrerPolicy="no-referrer" src={url}/>',
    '<img {...{ src: url }} alt="" referrerPolicy="no-referrer"/>',
    '<img src={url} title="<b x" referrerPolicy="no-referrer"/>',
    '<img src={url} alt=""/>',
    '<iframe src={url} referrerPolicy="no-referrer"/>',
    '<div>\n  <img src={a} alt=""/>\n  <img referrerPolicy="no-referrer" src={b}/>\n</div>',
  ].map(policies)).toEqual([
    [{ name: 'img', line: 1, first: false }],
    [{ name: 'img', line: 1, first: true }],
    [{ name: 'img', line: 1, first: false }],
    [{ name: 'img', line: 1, first: false }],
    [{ name: 'img', line: 1, first: false }],
    [{ name: 'img', line: 1, first: true }],
    [{ name: 'img', line: 1, first: false }],
    [{ name: 'img', line: 1, first: false }],
    [{ name: 'img', line: 1, first: false }],
    [{ name: 'img', line: 1, first: false }],
    [],
    [{ name: 'iframe', line: 1, first: false }],
    [{ name: 'img', line: 3, first: true }],
  ])
})
