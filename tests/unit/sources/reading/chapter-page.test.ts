// The pieces every chapter page reader shares (src/sources/reading/chapter-page.ts), on made answers and tags.
import { readFileSync } from 'node:fs'
import { expect, test, vi } from 'vite-plus/test'

import { asking, attribute, GONE, isRedirect, NOT_OPENED, opened } from '../../../../src/sources/reading/chapter-page'

const recorder = () => {
  const asked: unknown[][] = []
  const fetch = async (...args: unknown[]) => {
    asked.push(args)
    return new Response('')
  }
  return { asked, fetch }
}

// The keyword anywhere outside a comment, so an import split over lines, bare or dynamic is seen too
const imports = (source: string) =>
  /\bimport\b|\brequire\s*\(|\bfrom\s*['"`]/.test(source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ''))

test('it imports nothing, so src/sources/reading/pages.ts imports each reader with no cycle', () => {
  const source = readFileSync(new URL('../../../../src/sources/reading/chapter-page.ts', import.meta.url), 'utf-8')
  expect(imports(source)).toBe(false)
})

test('that check finds an import however it is written, and not the word in a sentence', () => {
  const written = [
    'import { READING_SITES } from \'./sites\'',
    'import {\n  READING_SITES,\n} from \'./sites\'',
    'import \'./sites\'',
    'import type { ChapterAnswer } from \'./pages\'',
    'const sites = await import(\'./sites\')',
    'export * from \'./sites\'',
    'export {\n  READING_SITES,\n} from \'./sites\'',
    'const sites = require(\'./sites\')',
  ]
  expect(written.filter(source => !imports(source))).toEqual([])
  expect(imports('// a value imported back would make an import cycle\n/** no import */\nexport const GONE = 1')).toBe(false)
})

test('a fetch that is not fresh asks each address as it is, with no header and nothing else', async () => {
  const { asked, fetch } = recorder()
  const ask = asking(fetch, false)
  await ask('https://tapas.io/episode/2095753')
  await ask(new URL('https://comic.naver.com/webtoon/detail?titleId=747269&no=316'))
  expect(asked).toEqual([['https://tapas.io/episode/2095753'], ['https://comic.naver.com/webtoon/detail?titleId=747269&no=316']])
})

test('a fresh fetch sets one throwaway `_` on every address it asks, and a fetch made a minute later another', async () => {
  vi.useFakeTimers({ now: new Date('2026-12-12T00:00:00Z') })
  try {
    const { asked, fetch } = recorder()
    const ask = asking(fetch, true)
    await ask('https://tapas.io/episode/2095753')
    await ask('https://comic.naver.com/webtoon/detail?titleId=747269&no=316&_=r1')
    vi.setSystemTime(new Date('2026-12-12T00:01:00Z'))
    await asking(fetch, true)('https://tapas.io/episode/2095753')
    const [first, second, later] = asked.map(([url]) => new URL(String(url)))
    const token = first!.searchParams.get('_')
    expect(token).toMatch(/^\w+$/)
    expect([first!.href, second!.href]).toEqual([
      `https://tapas.io/episode/2095753?_=${token}`,
      `https://comic.naver.com/webtoon/detail?titleId=747269&no=316&_=${token}`,
    ])
    expect(later!.searchParams.get('_')).not.toBe(token)
    expect(asked.map(args => args.length), 'no header of stub\'s own').toEqual([1, 1, 1])
  } finally {
    vi.useRealTimers()
  }
})

test('a redirect is any 3xx answer', () => {
  expect([200, 299, 300, 301, 302, 304, 307, 308, 399, 400, 404].map(status => isRedirect(new Response(null, { status })))).toEqual([
    false, false, true, true, true, true, true, true, true, false, false,
  ])
})

test('an attribute is read as the tag writes it, by its whole name', () => {
  const tag = '<img class="content__img js-lazy"\n     src="data:image/gif;base64,R0lG"\n     data-src="https://us-a.tapas.io/a.jpg?x=1&amp;y=2"\n     width="940">'
  expect([attribute(tag, 'src'), attribute(tag, 'data-src'), attribute(tag, 'width'), attribute(tag, 'height')]).toEqual([
    'data:image/gif;base64,R0lG', 'https://us-a.tapas.io/a.jpg?x=1&amp;y=2', '940', undefined,
  ])
})

test('a page opens when it names the chapter and every picture it lists was read, at least one', () => {
  const [a, b] = [{ url: 'a', width: 1, height: 1 }, { url: 'b', width: 1, height: 1 }]
  expect(opened(true, [a, b], { title: 'Episode 0' })).toEqual({ kind: 'pictures', pictures: [a, b], title: 'Episode 0' })
  expect(opened(true, [a])).toEqual({ kind: 'pictures', pictures: [a] })
  expect(opened(false, [a, b])).toBe(NOT_OPENED)
  expect(opened(true, [])).toBe(NOT_OPENED)
  expect(opened(true, [a, undefined, b])).toBe(NOT_OPENED)
  expect([GONE, NOT_OPENED]).toEqual([{ kind: 'gone' }, { kind: 'not-opened' }])
})
