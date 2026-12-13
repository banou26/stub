// The rules of the reader's pages (src/components/reader/pagination.ts) on WEBTOON's and Tapas's chapters as recorded
// (tests/fixtures/webtoon/pages, tests/fixtures/tapas/pages), on Tower of God's heights on Naver Webtoon as the strip
// learns them, and the gap finder on pictures made here, pixel by pixel.
import { readFileSync } from 'node:fs'
import { parseHTML } from 'linkedom'
import { expect, test } from 'vite-plus/test'

import { atMark, createTurns, findGap, gapBand, lastStart, markOf, nextStart, previousStart, sideOf, STEP, turnOf } from '../../../src/components/reader/pagination'
import { boxesOf, boxOf, edgesOf, placeOf } from '../../../src/components/reader/strip'
import { pages as tapasPages } from '../../../src/sources/tapas/pages'
import { pages } from '../../../src/sources/webtoon/pages'
import { answer } from '../../fake-fetch'

const picturesOf = async (id: string) => {
  const chapter = await pages(id, async url => (await answer(url))!)
  if (chapter.kind !== 'pictures') throw new Error(`${id}: ${chapter.kind}`)
  return chapter.pictures
}

const episode0 = async () => {
  const chapter = await tapasPages('en.solo_leveling_comic-2095753', async () => new Response(readFileSync(new URL('../../fixtures/tapas/pages/solo-leveling-2095753.html', import.meta.url), 'utf-8')))
  if (chapter.kind !== 'pictures') throw new Error(chapter.kind)
  return chapter.pictures
}

/** A made chapter of pictures `width` wide, one of each height in `heights`. */
const madeOf = (heights: readonly number[], width = 690) => heights.map((height, index) => ({ url: `https://pictures.test/${index}.jpg`, width, height }))
/** Tower of God's first chapter on Naver Webtoon, its five pictures 690 wide, as the design measured them. */
const TOWER = madeOf([8280, 6348, 14_300, 10_819, 11_500])
/** The same five as the strip draws them before any has loaded: Naver's page sizes none. */
const STAND_INS = TOWER.map(picture => ({ ...picture, height: 1600, exact: false as const }))

/** The strips as the reader draws them, each with the screen it is read on and where its first page starts. */
const strips = async () => {
  const english = await picturesOf('en.2154-315')
  const tapas = await episode0()
  return [
    ['WEBTOON\'s 146 pictures, 800 wide', edgesOf(english, 800), 900, -64],
    ['WEBTOON\'s 146 pictures on a phone', edgesOf(english, 360), 740, -64],
    ['Tapas\'s 31 pictures, 940 wide', edgesOf(tapas, 940), 900, -64],
    ['Tower of God, 690 wide', edgesOf(TOWER, 690), 900, -64],
    ['Tower of God on a phone', edgesOf(TOWER, 390), 844, -64],
    ['Tower of God beside the sidebar', edgesOf(TOWER, 690), 830, 0],
  ] as const
}

/** Every page start from `first` on, turning forward with `cutOf`'s cut on each page, to the last page. */
const forward = (edges: readonly number[], screen: number, mode: 'overlap' | 'gaps' | 'image', first: number, cutOf: (at: number) => number | undefined = () => undefined) => {
  const starts = [first]
  for (let next = nextStart(edges, first, screen, mode, cutOf(first)); next !== undefined; next = nextStart(edges, starts.at(-1)!, screen, mode, cutOf(starts.at(-1)!))) {
    if (starts.length > 5_000) throw new Error('no last page')
    starts.push(next)
  }
  return starts
}

test('overlapping: each page starts 88 percent of a screen under the one before, and the last ends at the strip\'s end', async () => {
  for (const [name, edges, screen, first] of await strips()) {
    const length = edges.at(-1)!
    const starts = forward(edges, screen, 'overlap', first)
    const steps = starts.slice(1).map((start, index) => start - starts[index]!)
    expect(steps.slice(0, -1).every(step => Math.abs(step - screen * STEP) < 1e-6), `${name}: a step of 88 percent`).toBe(true)
    expect(steps.at(-1)!, `${name}: the last step at most that, the last page shown whole`).toBeLessThanOrEqual(screen * STEP + 1e-6)
    expect(steps.every(step => step > 0), `${name}: each page further down`).toBe(true)
    expect(starts.at(-1), `${name}: the last page ends at the strip's end`).toBeCloseTo(length - screen, 6)
    expect(lastStart(edges, screen, 'overlap', first), `${name}: and End goes there`).toBeCloseTo(length - screen, 6)
    expect(nextStart(edges, starts.at(-1)!, screen, 'overlap'), `${name}: after the last page, the end`).toBeUndefined()
    expect(Math.round(placeOf(edges, starts.at(-1)!, screen) * 100), `${name}: the last page reads 100 percent`).toBe(100)
  }
})

test('on a screen 900 tall a turn goes 792 px down, and a turn while a page\'s last third is still covered starts the next page at the covered line, 600 px down', () => {
  const edges = edgesOf(madeOf(Array.from({ length: 20 }, () => 1280), 800), 800)
  expect(nextStart(edges, -64, 900, 'overlap')).toBe(-64 + 792)
  expect(nextStart(edges, -64, 900, 'gaps'), 'cut at gaps with no cut').toBe(-64 + 792)
  expect(nextStart(edges, -64, 900, 'gaps', gapBand(-64, 900)[0]), 'the covered line').toBe(-64 + 600)
})

test('forward then back lands on each page turned from, the last one\'s and a cut one\'s too, and back from the first page is none', async () => {
  for (const [name, edges, screen, first] of await strips()) {
    // a cut a fifth of the way into each page's last third, where the page starts on a whole hundred pixels
    const cutOf = (at: number) => Math.round(at) % 100 === 0 ? at + screen * 0.8 : undefined
    for (const [mode, cuts] of [['overlap', undefined], ['gaps', cutOf]] as const) {
      const starts = forward(edges, screen, mode, first, cuts)
      const turns = createTurns()
      starts.slice(1).forEach((start, index) => turns.forward(edges, markOf(edges, starts[index]!), markOf(edges, start)))
      // each turn back as the reader turns it, the rules' own start offered beside the page kept
      const turnBack = (at: number) => {
        const previous = previousStart(edges, at, screen, mode, first)
        const mark = turns.back(edges, markOf(edges, at), previous === undefined ? undefined : markOf(edges, previous))
        return mark === undefined ? undefined : atMark(edges, mark)
      }
      const back: number[] = [starts.at(-1)!]
      for (let at = turnBack(back.at(-1)!); at !== undefined; at = turnBack(back.at(-1)!)) back.push(at)
      expect(back.reverse().map(at => Math.round(at * 1000)), `${name}, ${mode}: the same starts`).toEqual(starts.map(at => Math.round(at * 1000)))
      expect(previousStart(edges, first, screen, mode, first), `${name}, ${mode}: none before the first`).toBeUndefined()
      const again = starts.slice(1).map((_, index) => atMark(edges, turns.forward(edges, markOf(edges, starts[index]!), markOf(edges, nextStart(edges, starts[index]!, screen, mode)!))))
      expect(again.map(at => Math.round(at * 1000)), `${name}, ${mode}: and forward again, the same starts, a cut one's too`).toEqual(starts.slice(1).map(at => Math.round(at * 1000)))
    }
  }
})

test('a turn back with no turn forward before it goes 88 percent of a screen up, and from the chapter\'s end to the last page', async () => {
  for (const [name, edges, screen, first] of await strips()) {
    const length = edges.at(-1)!
    for (let at = first + 1; at < length - screen; at += screen / 3) {
      const back = previousStart(edges, at, screen, 'overlap', first)!
      expect(back, `${name}, ${Math.round(at)}: never above the first page`).toBeGreaterThanOrEqual(first)
      expect(at - back, `${name}, ${Math.round(at)}: at most 88 percent up, nothing between skipped`).toBeLessThanOrEqual(screen * STEP + 1e-6)
    }
    expect(previousStart(edges, length, screen, 'gaps', first), `${name}: the end's page goes back to the last`).toBeCloseTo(length - screen, 6)
    const turns = createTurns()
    turns.forward(edges, markOf(edges, first), markOf(edges, first + screen * STEP))
    expect(turns.back(edges, markOf(edges, first + screen * STEP + 40), 0.5), `${name}: from a page no turn brought the reader to, the rules' own`).toBe(0.5)
    expect(turns.back(edges, markOf(edges, first + screen * STEP)), `${name}: the turn forward forgotten`).toBeUndefined()
    expect(turns.back(edges, markOf(edges, first)), `${name}: and before the first page, none`).toBeUndefined()
  }
})

test('cut at gaps: a page with a gap ends at it and the next starts there; one with none overlaps; the last ends at the strip\'s end', async () => {
  for (const [name, edges, screen, first] of await strips()) {
    const length = edges.at(-1)!
    const at = first + screen * 3
    const cut = at + screen * 0.75
    expect(nextStart(edges, at, screen, 'gaps', cut), `${name}: and the next starts on it`).toBe(cut)
    expect(nextStart(edges, at, screen, 'gaps'), `${name}: with none, 88 percent further`).toBeCloseTo(at + screen * STEP, 6)
    expect(nextStart(edges, at, screen, 'overlap', cut), `${name}: overlapping takes no cut`).toBe(at + screen * STEP)
    const late = length - screen * 1.2
    const after = nextStart(edges, late, screen, 'gaps', late + screen * 0.9)!
    expect(after, `${name}: a cut near the end starts the last page`).toBeCloseTo(late + screen * 0.9, 6)
    expect(nextStart(edges, after, screen, 'gaps'), `${name}: which is the last`).toBeUndefined()
  }
})

test('with the bars shown, no row is only ever under them: a turn goes no further than the last row in sight, less the top bar\'s room after it, and the last page ends over the bottom bar', () => {
  const edges = edgesOf(madeOf(Array.from({ length: 20 }, () => 1280), 800), 800)
  const length = edges.at(-1)!
  const [screen, bars, gone] = [900, [64, 77] as const, [0, 0] as const]
  expect(nextStart(edges, 0, screen, 'overlap', undefined, bars, gone), 'shown, then gone: 88 percent, the bottom bar inside the overlap').toBe(792)
  expect(nextStart(edges, 0, screen, 'overlap', undefined, bars, bars), 'shown before and after: the first row in sight then under the top bar').toBe(792 - 64)
  expect(nextStart(edges, 0, 390, 'overlap', undefined, [64, 76], gone), 'a phone held sideways, its bottom bar taller than the overlap: the last row in sight').toBe(390 - 76)
  expect(nextStart(edges, 0, screen, 'gaps', 850, bars, gone), 'a cut under the bottom bar: the last row in sight').toBe(823)
  expect(nextStart(edges, 0, screen, 'gaps', 700, bars, bars), 'a cut, the top bar over the next page: the cut in sight under it').toBe(700 - 64)
  expect(lastStart(edges, screen, 'overlap', -64, bars), 'End with the bars shown: the strip\'s end over the bottom bar').toBe(length - screen + 77)
  expect(nextStart(edges, length - screen, screen, 'overlap', undefined, bars, bars), 'the last page, the bars shown since and after: its end over the bar').toBe(length - screen + 77)
  expect(nextStart(edges, length - screen, screen, 'overlap', undefined, bars, gone), 'and with them gone after: the end').toBeUndefined()
  expect(previousStart(edges, 5000, screen, 'overlap', -64, bars), 'back with the bars shown: its last row in sight at the first here').toBe(5000 - (900 - 64 - 77))
  expect(previousStart(edges, 5000, screen, 'overlap', -64, gone), 'the control: 88 percent with them gone').toBe(5000 - 792)
  expect(gapBand(0, screen, bars), 'a gap looked for over the bottom bar alone').toEqual([600, 823])
})

test('a turn back to a page a turn forward made with the bars gone, now shown, lands as high as still shows the first row in sight on the page it came from, and forward again on that page', () => {
  const edges = edgesOf(madeOf(Array.from({ length: 20 }, () => 1280), 800), 800)
  const starts = [-64, -64 + 792, -64 + 2 * 792]
  const walked = () => {
    const turns = createTurns()
    turns.forward(edges, markOf(edges, starts[0]!), markOf(edges, starts[1]!))
    turns.forward(edges, markOf(edges, starts[1]!), markOf(edges, starts[2]!))
    return turns
  }
  // shown: 64 over the page here and 77 under the one reached, which a step up leaves 33 rows short
  const lowest = starts[2]! + 64 - (900 - 77)
  const turns = walked()
  expect(atMark(edges, turns.back(edges, markOf(edges, starts[2]!), undefined, markOf(edges, lowest))!), 'the bars shown').toBeCloseTo(lowest, 6)
  expect(atMark(edges, turns.forward(edges, markOf(edges, lowest), markOf(edges, lowest + 792))), 'and forward, the page turned from').toBeCloseTo(starts[2]!, 6)
  expect(atMark(edges, walked().back(edges, markOf(edges, starts[2]!), undefined, markOf(edges, starts[2]! - 900))!), 'the control: gone, the page kept').toBeCloseTo(starts[1]!, 6)
})

test('a page a turn back comes to, with no turn forward to land on, looks for its gap no higher than the first row in sight on the page it came from', () => {
  const [at, screen] = [1000, 900]
  const back = previousStart(edgesOf(madeOf(Array.from({ length: 20 }, () => 1280), 800), 800), at + 792, screen, 'gaps', -64)!
  expect(back, 'the control: 88 percent back').toBe(at)
  expect(gapBand(back, screen, [0, 0], at + 792), 'from the page turned from, the cut there or under').toEqual([at + 792, at + screen])
  expect(gapBand(back, screen, [64, 77], at + 792 + 64), 'the bars shown: under the top bar there, over the bottom one here').toEqual([at + 792 + 64, at + screen - 77])
  expect(gapBand(back, screen, [0, 0], at + 100), 'its last third where that is lower').toEqual([at + 600, at + screen])
})

test('one picture each: each picture is a page a screen tall, the first at the strip\'s top and the last the last picture', async () => {
  for (const [name, pictures, screen] of [
    ['WEBTOON\'s 146 pictures', await picturesOf('en.2154-315'), 900],
    ['Tapas\'s 31 pictures', await episode0(), 844],
    ['Tower of God', TOWER, 900],
  ] as const) {
    const edges = boxesOf(pictures.length, screen)
    const starts = forward(edges, screen, 'image', 0)
    expect(starts, `${name}: one page a picture`).toEqual(pictures.map((_, index) => index * screen))
    expect(lastStart(edges, screen, 'image', 0)).toBe((pictures.length - 1) * screen)
    expect(starts.map(at => placeOf(edges, at, screen)).slice(0, 3), `${name}: each read by its picture`).toEqual([0, 1 / pictures.length, 2 / pictures.length])
    expect(placeOf(edges, starts.at(-1)!, screen), `${name}: the last picture is the end`).toBe(1)
    expect(previousStart(edges, 3 * screen, screen, 'image', 0)).toBe(2 * screen)
    expect(previousStart(edges, 3 * screen + 200, screen, 'image', 0), `${name}: from inside a page, its own top`).toBe(3 * screen)
    expect(previousStart(edges, edges.at(-1)!, screen, 'image', 0), `${name}: the end goes back to the last picture`).toBe((pictures.length - 1) * screen)
  }
})

test('one picture each: a place kept in thousandths names the box it was kept on, 233 the eighth of 30, every box of every count to 500', () => {
  expect(boxOf(233, 30), '7 of 30, kept as 233').toBe(7)
  expect(boxOf(100, 30), '3 of 30, kept as 100').toBe(3)
  expect([boxOf(0, 30), boxOf(1000, 30)], 'the first, and the strip\'s end on the last').toEqual([0, 29])
  for (const count of [1, 2, 7, 16, 30, 146, 500]) {
    const kept = Array.from({ length: count }, (_, box) => boxOf(Math.round(placeOf(boxesOf(count, 900), box * 900, 900) * 1000), count))
    expect(kept, `${count} boxes`).toEqual(Array.from({ length: count }, (_, box) => box))
  }
})

test('a strip shorter than a screen is one page, then the chapter\'s end', () => {
  const edges = edgesOf(madeOf([400, 300]), 690)
  expect(nextStart(edges, -64, 900, 'overlap'), 'no page after the first').toBeUndefined()
  expect(nextStart(edges, -64, 900, 'gaps', 500)).toBeUndefined()
  expect(lastStart(edges, 900, 'overlap', -64), 'the first is the last').toBe(-64)
  expect(previousStart(edges, -64, 900, 'overlap', -64)).toBeUndefined()
  expect(previousStart(edges, 700, 900, 'overlap', -64), 'and back from the end to it').toBe(-64)
  expect(forward(boxesOf(2, 900), 900, 'image', 0), 'one picture each: two pages').toEqual([0, 900])
})

test('Naver\'s heights learned as its pictures arrive move no page kept: a turn back lands on the same picture, as far into it', () => {
  const screen = 900
  const before = edgesOf(STAND_INS, 690)
  const starts = forward(before, screen, 'overlap', -64).slice(0, 5)
  const turns = createTurns()
  starts.slice(1).forEach((start, index) => turns.forward(before, markOf(before, starts[index]!), markOf(before, start)))
  const places = starts.map(at => markOf(before, at))
  const after = edgesOf(TOWER, 690)
  // the reader's own strip holds the page under the reader as each height lands (holdAt), so the window is at the same mark
  const landed: number[] = [places.at(-1)!]
  for (let mark = turns.back(after, landed.at(-1)!); mark !== undefined; mark = turns.back(after, landed.at(-1)!)) landed.push(mark)
  expect(landed.reverse(), 'the same places by picture').toEqual(places)
  const ahead = places.slice(0, -1).map(mark => turns.forward(after, mark, markOf(after, atMark(after, mark) + screen * STEP)))
  expect(ahead, 'and forward again, the same pages, not 88 percent of a screen at the heights learned').toEqual(places.slice(1))
  expect(atMark(after, places[2]!), 'now further down in pixels').toBeGreaterThan(atMark(before, places[2]!) * 4)
  expect(markOf(after, atMark(after, places[3]!)), 'read there again').toBeCloseTo(places[3]!, 12)
  expect(atMark(after, -64), 'the room over the strip unmoved').toBe(-64)
})

/** A made picture, `width` wide, of rows each painted by `paint(x, y)`. */
const made = (width: number, height: number, paint: (x: number, y: number) => readonly [number, number, number]) => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = paint(x, y)
      data.set([r, g, b, 255], (y * width + x) * 4)
    }
  }
  return data
}
const WHITE = [255, 255, 255] as const
const BLACK = [0, 0, 0] as const
// art: a figure's colours, changing across a row and down the page, never a whole row of one tone
const art = (x: number, y: number) => [(x * 7 + y * 3) % 200 + 30, (x * 3 + y * 5) % 180 + 40, (x + y) % 150 + 60] as const
// JPEG's noise in a white gutter: every pixel near white, none exactly so
const noisy = (x: number, y: number) => [250 - (x * 13 + y * 7) % 14, 252 - (x * 5 + y) % 16, 249 - (x + y * 11) % 12] as const

test('a gap is the middle of a band of white, or of black, rows across the whole picture, the lowest one, at least as tall as asked', () => {
  const [width, height, minimum] = [120, 200, 12]
  const gutter = made(width, height, (x, y) => y >= 120 && y < 150 ? WHITE : art(x, y))
  expect(findGap(gutter, width, height, minimum), 'a white gutter').toBe(135)
  expect(findGap(made(width, height, (x, y) => y >= 120 && y < 150 ? BLACK : art(x, y)), width, height, minimum), 'a black gutter').toBe(135)
  expect(findGap(made(width, height, (x, y) => y >= 120 && y < 150 ? noisy(x, y) : art(x, y)), width, height, minimum), 'a scanned gutter, near white').toBe(135)
  expect(findGap(made(width, height, (x, y) => y >= 120 && y < 150 && !(x === 60 && y === 135) ? WHITE : art(x, y)), width, height, minimum), 'a speck splits it in two bands, of 15 and 14').toBe(143)
  expect(findGap(made(width, height, (x, y) => (y >= 20 && y < 60) || (y >= 120 && y < 150) ? WHITE : art(x, y)), width, height, minimum), 'the lower of two').toBe(135)
  expect(findGap(made(width, height, (x, y) => (y >= 20 && y < 60) || (y >= 120 && y < 130) ? WHITE : art(x, y)), width, height, minimum), 'a band under the minimum is none').toBe(40)
  expect(findGap(made(width, height, (x, y) => y >= 120 && y < 150 ? (y < 135 ? WHITE : BLACK) : art(x, y)), width, height, minimum), 'white over black, each band its own').toBe(142)
  expect(findGap(made(width, height, (x, y) => y >= 180 ? WHITE : art(x, y)), width, height, minimum), 'one running off the bottom').toBe(190)
})

test('no gap inside a speech bubble, between its lines, in a sky, nor on a blank page', () => {
  const [width, height, minimum] = [120, 200, 12]
  // a bubble's white in the middle of the art, the art on both its sides
  const bubble = made(width, height, (x, y) => ((x - 60) / 45) ** 2 + ((y - 100) / 60) ** 2 < 1 ? WHITE : art(x, y))
  expect(findGap(bubble, width, height, minimum), 'a speech bubble\'s white inside').toBeUndefined()
  // a bubble with no outline on a white page: its text lines 8 rows tall, 6 rows apart, white across between them
  const text = made(width, height, (x, y) => y >= 40 && y < 180 && (y - 40) % 14 < 8 && x > 20 && x < 100 && x % 3 ? BLACK : y < 30 ? art(x, y) : WHITE)
  expect(findGap(text, width, height, minimum), 'not the room between its lines: under the last one').toBe(187)
  expect(findGap(made(width, height, (x, y) => y < 30 || y >= 180 ? art(x, y) : y >= 40 && (y - 40) % 14 < 8 && x > 20 && x < 100 && x % 3 ? BLACK : WHITE), width, height, minimum), 'the control: with art under its last line, none').toBeUndefined()
  // a sky: light blue fading to a pale blue, each row of one colour, none near white
  const sky = made(width, height, (_, y) => [150 + Math.round(y / 3), 190 + Math.round(y / 5), 230 + Math.round(y / 40)])
  expect(findGap(sky, width, height, minimum), 'a sky').toBeUndefined()
  expect(findGap(made(width, height, () => WHITE), width, height, minimum), 'a blank page').toBeUndefined()
  expect(findGap(made(width, height, () => BLACK), width, height, minimum), 'a black one').toBeUndefined()
  expect(findGap(made(width, height, (x, y) => y < 100 ? WHITE : BLACK), width, height, minimum), 'nothing drawn at all').toBeUndefined()
})

test('a gap that straddles two files is one band across them', () => {
  const [width, minimum] = [100, 12]
  // the first file ends in 10 rows of white, the next starts with 10, each band alone under the minimum
  const end = made(width, 80, (x, y) => y >= 70 ? WHITE : art(x, y))
  const start = made(width, 80, (x, y) => y < 10 ? WHITE : art(x, y + 80))
  expect([findGap(end, width, 80, minimum), findGap(start, width, 80, minimum)], 'each file alone').toEqual([undefined, undefined])
  const both = new Uint8ClampedArray(end.length + start.length)
  both.set(end)
  both.set(start, end.length)
  expect(findGap(both, width, 160, minimum), 'the two as one page draws them').toBe(80)
})

test('the right arrow, Page Down and Space turn to the next page, the left one, Page Up and Shift with Space back, mirrored right to left; Home and End to the first and the last', () => {
  const { document } = parseHTML(`<!doctype html><html><body>
    <a href="/read/x">a link</a><button>Chapters</button><input>
    <div role="menu"><button role="menuitemradio">Scroll</button></div><div role="dialog"><a href="/read/y">a row</a></div>
  </body></html>`)
  const press = (key: string, target: Element | null = document.body, held: Partial<KeyboardEvent> = {}) => ({
    key, target, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, repeat: false, defaultPrevented: false, ...held,
  })
  expect(['ArrowRight', 'PageDown', ' ', 'ArrowLeft', 'PageUp', 'Home', 'End'].map(key => turnOf(press(key), false))).toEqual(['next', 'next', 'next', 'previous', 'previous', 'first', 'last'])
  expect(turnOf(press(' ', document.body, { shiftKey: true }), false), 'Shift with Space').toBe('previous')
  expect([turnOf(press('ArrowRight'), true), turnOf(press('ArrowLeft'), true), turnOf(press('PageDown'), true)], 'right to left, the arrows alone swap').toEqual(['previous', 'next', 'next'])
  expect(turnOf(press('ArrowRight', document.querySelector('a')), false), 'from a link').toBe('next')
  expect(turnOf(press('PageDown', document.querySelector('button')), false), 'Page Down on a button').toBe('next')
  expect(turnOf(press(' ', document.querySelector('button')), false), 'Space presses a button').toBeUndefined()
  for (const key of ['ArrowUp', 'ArrowDown', 'Enter', 'n']) expect(turnOf(press(key), false), key).toBeUndefined()
  for (const held of ['altKey', 'ctrlKey', 'metaKey', 'repeat', 'defaultPrevented'] as const) {
    expect(turnOf(press('PageDown', document.body, { [held]: true }), false), held).toBeUndefined()
  }
  expect(turnOf(press('ArrowRight', document.body, { shiftKey: true }), false), 'Shift with an arrow').toBeUndefined()
  for (const selector of ['input', '[role="menuitemradio"]', '[role="dialog"] a']) expect(turnOf(press('ArrowRight', document.querySelector(selector)), false), selector).toBeUndefined()
})

test('a click on the end third of the window turns to the next page, on the start third back, mirrored right to left, and the middle third turns none', () => {
  expect([0, 479, 480, 959, 960, 1439].map(x => sideOf(x, 1440, false))).toEqual(['previous', 'previous', 'middle', 'middle', 'next', 'next'])
  expect([0, 479, 480, 960, 1439].map(x => sideOf(x, 1440, true)), 'right to left').toEqual(['next', 'next', 'middle', 'previous', 'previous'])
  expect([10, 200, 380].map(x => sideOf(x, 390, false)), 'a phone').toEqual(['previous', 'middle', 'next'])
})
