// The rules of stub's reader (src/components/reader/strip.ts) on WEBTOON's and Tapas's chapters as recorded
// (tests/fixtures/webtoon/pages, tests/fixtures/tapas/pages), read into their pictures as the worker reads them.
import { readFileSync } from 'node:fs'
import { parseHTML } from 'linkedom'
import { expect, test } from 'vite-plus/test'

import { atOf, columnWidth, edgesOf, holdAt, near, placeOf, stripLayout, sameSizes, SIDEBAR, sidebarFits, stepOf, stripWidth } from '../../../src/components/reader/strip'
import { pages as tapasPages } from '../../../src/sources/tapas/pages'
import { pages } from '../../../src/sources/webtoon/pages'
import { answer } from '../../fake-fetch'

const picturesOf = async (id: string) => {
  const chapter = await pages(id, async url => (await answer(url))!)
  if (chapter.kind !== 'pictures') throw new Error(`${id}: ${chapter.kind}`)
  return chapter.pictures
}

/** Tapas's Solo Leveling Episode 0, read from `page`, one of its two recorded reads. */
const episode0 = async (page: string) => {
  const chapter = await tapasPages('en.solo_leveling_comic-2095753', async () => new Response(readFileSync(new URL(`../../fixtures/tapas/pages/${page}`, import.meta.url), 'utf-8')))
  if (chapter.kind !== 'pictures') throw new Error(`${page}: ${chapter.kind}`)
  return chapter.pictures
}

test('a chapter is drawn at the picture width covering the most of its length: 700 past an 800 px notice, 800 past a 690 px one', async () => {
  expect(columnWidth(await episode0('solo-leveling-2095753.html')), 'Tapas\'s Solo Leveling, 940 throughout').toBe(940)
  expect(columnWidth(await picturesOf('id.2109-315')), 'the Indonesian edition, an 800 px notice, then 700').toBe(700)
  expect(columnWidth(await picturesOf('zh.2089-315')), 'the Chinese edition, a 690 px notice, then 800').toBe(800)
  expect(columnWidth(await picturesOf('en.95-653')), 'Tower of God, 700 throughout').toBe(700)
  expect(columnWidth(await picturesOf('en.2154-315'))).toBe(800)
})

test('every picture is drawn at the column\'s width, a notice of another width too, its height kept in its proportions', async () => {
  const pictures = await picturesOf('id.2109-315')
  const edges = edgesOf(pictures, 700)
  expect(edges, 'a start for each picture, and the strip\'s end').toHaveLength(pictures.length + 1)
  expect(edges[1], 'the 800 by 880 notice at 700 wide').toBeCloseTo(770)
  expect(edges[2]! - edges[1]!, 'a 700 by 1000 picture at 700 wide').toBeCloseTo(1000)
  expect(edgesOf(pictures, 360)[2]! - edgesOf(pictures, 360)[1]!, 'and at 360').toBeCloseTo(360 * 1000 / 700)
  expect(edgesOf(await picturesOf('en.2154-315'), 800).at(-1), 'the English chapter\'s strip at 800').toBeCloseTo(186_502)
})

test('the width setting draws the strip at three quarters of the chapter\'s own width, at it, or at the window\'s, and at the window\'s on a phone whatever it is', async () => {
  const chapter = columnWidth(await picturesOf('en.2154-315'))
  const tower = columnWidth(await picturesOf('en.95-653'))
  expect([stripWidth('narrow', chapter, 1440), stripWidth('chapter', chapter, 1440), stripWidth('full', chapter, 1440)]).toEqual([600, 800, 1440])
  expect([stripWidth('narrow', tower, 1280), stripWidth('chapter', tower, 1280), stripWidth('full', tower, 1280)], 'a chapter 700 wide').toEqual([525, 700, 1280])
  expect(stripWidth('chapter', chapter, 1024), 'a window wider than the chapter').toBe(800)
  for (const step of ['narrow', 'chapter', 'full'] as const) {
    expect(stripWidth(step, chapter, 768), `${step} at 768 px, a phone's layout`).toBe(768)
    expect(stripWidth(step, tower, 390), `${step} at 390 px`).toBe(390)
  }
  expect(stripWidth('narrow', chapter, 769), 'the control: one pixel wider').toBe(600)
})

test('the sidebar is drawn only where the window has room for it beside the strip at the width in use and for its whole column, and never on a phone', () => {
  expect(SIDEBAR * 10, 'its own 21rem and two gaps of 2.4rem, at 10 px a rem').toBeCloseTo(258)
  const fits = (window: number, step: 'narrow' | 'chapter' | 'full', chapter = 800) => sidebarFits(window, 900, stripWidth(step, chapter, window), 10)
  expect([fits(1440, 'chapter'), fits(1440, 'narrow'), fits(1440, 'full')], 'at 1440 px, but at the full width').toEqual([true, true, false])
  expect([fits(1316, 'chapter'), fits(1315, 'chapter')], 'an 800 px strip needs 1316 px').toEqual([true, false])
  expect([fits(1280, 'chapter'), fits(1280, 'narrow')], 'at 1280 px, beside the narrow strip alone').toEqual([false, true])
  expect([fits(1216, 'chapter', 700), fits(1215, 'chapter', 700)], 'a 700 px strip needs 1216 px').toEqual([true, false])
  expect(sidebarFits(768, 900, 200, 10), 'a phone\'s width, room or not').toBe(false)
  expect(sidebarFits(769, 900, 200, 10), 'the control: one pixel wider').toBe(true)
  expect(sidebarFits(1440, 900, 800, 12.5), 'a larger font asks more room').toBe(false)
  expect([sidebarFits(1440, 700, 800, 10), sidebarFits(1440, 699, 800, 10)], 'a window 700 px tall, at 10 px a rem').toEqual([true, false])
  expect(sidebarFits(1440, 500, 600, 10), '1440 by 500, beside the narrow strip too').toBe(false)
  expect([sidebarFits(1600, 875, 800, 12.5), sidebarFits(1600, 874, 800, 12.5)], 'a larger font asks a taller window too').toEqual([true, false])
})

// the Chinese edition's 238 pictures are 800 by 730 to 850 or so, and the English edition's 800 by 1280: the window keeps
// as many as fit its five screens, about 25 to 35 MB of pictures decoded on a phone and on a desktop alike
test('only the pictures within a screen above the screen and three under it are kept, a few wherever the reader is in 239 pictures', async () => {
  const pictures = await picturesOf('zh.2089-315')
  for (const [width, screen, most] of [[360, 740, 13], [800, 900, 8]] as const) {
    const edges = edgesOf(pictures, width)
    const length = edges.at(-1)!
    for (let at = -64; at < length + screen; at += screen / 3) {
      const [first, last] = near(edges, at, screen)
      expect(Math.max(0, last - first + 1), `${width} px, ${Math.round(at)} down`).toBeLessThanOrEqual(most)
      if (first <= last) {
        expect(edges[first + 1]!, `${width} px, ${Math.round(at)} down: the first kept reaches a screen above`).toBeGreaterThan(at - screen)
        expect(edges[last]!, `${width} px, ${Math.round(at)} down: the last kept starts within three screens under`).toBeLessThan(at + 4 * screen)
      }
      if (first > 0) expect(edges[first]!, 'the one before it ends above that').toBeLessThanOrEqual(at - screen)
      if (last >= 0 && last < pictures.length - 1) expect(edges[last + 1]!, 'the one after it starts under that').toBeGreaterThanOrEqual(at + 4 * screen)
    }
    expect(near(edges, -64, screen)[0], `${width} px: the strip's top under the bar keeps its first picture`).toBe(0)
    const [first, last] = near(edges, length + 2 * screen, screen)
    expect(first > last, `${width} px: two screens past its end, none`).toBe(true)
  }
  const english = edgesOf(await picturesOf('en.2154-315'), 360)
  const kept = Array.from({ length: 200 }, (_, step) => near(english, step * english.at(-1)! / 200, 740)).map(([first, last]) => last - first + 1)
  expect(Math.max(...kept), 'the English edition at 360 px').toBe(8)
})

test('the share of the strip above the screen names the same picture, and as far into it, at any width', async () => {
  const pictures = await picturesOf('id.2109-315')
  const at = (width: number, top: number) => {
    const edges = edgesOf(pictures, width)
    const y = top * edges.at(-1)!
    const index = edges.findIndex(edge => edge > y) - 1
    return [index, (y - edges[index]!) / (edges[index + 1]! - edges[index]!)]
  }
  for (const top of [0.0003, 0.25, 0.5, 0.95]) {
    const [narrow, wide] = [at(360, top), at(640, top)]
    expect(wide[0], `${top}: the same picture`).toBe(narrow[0])
    expect(wide[1], `${top}: as far into it`).toBeCloseTo(narrow[1]!, 6)
  }
})

test('a Tapas episode read again lists the same pictures for the strip at new addresses; one fewer, or one of another size, does not', async () => {
  const [first, again] = [await episode0('solo-leveling-2095753.html'), await episode0('solo-leveling-2095753-again.html')]
  expect(again.every(({ url }, index) => url !== first[index]!.url), 'every address another').toBe(true)
  expect(sameSizes(first, again), 'the read again').toBe(true)
  expect(sameSizes(again, first), 'and back').toBe(true)
  expect(sameSizes(first, first.slice(1)), 'one fewer').toBe(false)
  expect(sameSizes(first.slice(0, -1), first), 'the last one dropped').toBe(false)
  expect(sameSizes(first, [...first, first[0]!]), 'one more at the end').toBe(false)
  expect(sameSizes(first, first.map((picture, index) => index === 30 ? { ...picture, height: 921 } : picture)), 'the last a pixel taller').toBe(false)
  expect(sameSizes(first, first.map((picture, index) => index === 3 ? { ...picture, width: 700 } : picture)), 'the fourth narrower').toBe(false)
})

/** A made chapter of pictures `width` wide, one of each height in `heights`. */
const madeOf = (heights: readonly number[], width = 690) => heights.map((height, index) => ({ url: `https://pictures.test/${index}.jpg`, width, height }))
/** Tower of God's first chapter on Naver Webtoon, its five pictures 690 wide, as the design measured them. */
const TOWER = madeOf([8280, 6348, 14_300, 10_819, 11_500])

const boxes = TOWER.map(picture => ({ ...picture, height: 1600, exact: false as const }))

test('learning a picture height holds the picture and fraction at the top of the screen, including the last screen', () => {
  const before = edgesOf(boxes, 690)
  const after = edgesOf(TOWER, 690)
  expect(holdAt(before, after, -70), 'the reader header still in view').toBe(-70)
  expect(holdAt(before, after, 0)).toBe(0)
  expect(holdAt(before, after, 400), 'a quarter into the first, now 8280 high').toBe(2070)
  expect(holdAt(before, after, 1600), 'the exact start of the second').toBe(8280)
  expect(holdAt(before, after, 6800), 'a quarter into the last, even with the end on screen').toBeCloseTo(after[4]! + 11_500 / 4)
  expect(holdAt(before, after, 8050), 'the end controls stay put').toBe(after.at(-1)! + 50)
})

test('an end made of stand-ins never reports finished, and each height lands without losing the kept place', () => {
  for (const width of [360, 390, 690, 1077]) {
    const heights = new Map<number, number>()
    let layout = stripLayout(boxes, width, heights)
    let at = atOf(layout.edges, 0.85, 0)
    const screen = 2000
    expect(at + screen).toBeGreaterThan(layout.edges.at(-1)!)
    expect(layout.progress(at, screen)).toBeCloseTo(0.85)
    expect(Math.round(layout.progress(at, screen) * 1000)).toBe(850)
    // The picture at the top and its neighbours can finish in any order.
    for (const index of [2, 0, 4, 3, 1]) {
      heights.set(index, TOWER[index]!.height)
      const next = stripLayout(boxes, width, heights)
      at = holdAt(layout.edges, next.edges, at)
      expect(next.progress(at, screen)).toBeCloseTo(0.85, 9)
      expect(atOf(next.edges, 0.85, screen)).toBeCloseTo(at, 6)
      layout = next
    }
    expect(layout.edges).toEqual(edgesOf(TOWER, width))
    expect(layout.progress(layout.edges.at(-1)! - screen, screen)).toBe(1)
  }
})

test('only stand-ins still in or below the view can postpone the end, including a chapter that looks one screen tall', () => {
  const single = boxes.slice(0, 1)
  expect(stripLayout(single, 390, new Map()).progress(0, 1024)).toBe(0)
  expect(stripLayout(single, 390, new Map([[0, 900]])).progress(0, 1024)).toBe(1)
  const last = stripLayout(boxes, 690, new Map([[4, 700]]))
  expect(last.progress(6400, 900), 'unknown sizes all above').toBe(1)
  expect(last.progress(6300, 900), 'one unknown still on screen').toBeLessThan(1)
  const exact = stripLayout(TOWER, 690, new Map())
  expect(exact.progress(exact.edges.at(-1)! - 900, 900)).toBe(1)
})

test('where the reader is, by picture: the picture at the screen\'s top and how far into it, over the chapter\'s picture count', () => {
  const even = edgesOf(madeOf(Array.from({ length: 10 }, () => 1000), 1000), 1000)
  expect(placeOf(even, 2_500, 900), 'half into the third of ten').toBe(0.25)
  expect(placeOf(even, 4_200, 900)).toBeCloseTo(0.42)
  expect(atOf(even, 0.42, 900), 'and back').toBeCloseTo(4_200)
  expect(placeOf(even, 2_000, 900), 'the third\'s top').toBe(0.2)

  const tower = edgesOf(TOWER, 690)
  const quarter = tower[4]! + 11_500 / 4
  expect(placeOf(tower, quarter, 900), 'Tower of God: a quarter into the last of five pictures').toBeCloseTo(0.85)
  expect(quarter / tower.at(-1)!, 'though about 83 percent of its length').toBeCloseTo(0.83, 2)
  expect(atOf(tower, 0.85, 900), 'and 0.85 is that same pixel').toBeCloseTo(quarter, 6)
  expect(placeOf(tower, tower[2]! + 14_300 * 0.4, 900), 'two fifths into the third, the tallest').toBeCloseTo(0.48)
  const phone = edgesOf(TOWER, 390)
  expect(atOf(phone, 0.85, 844), 'at 390 wide, the same picture and share').toBeCloseTo(quarter * 390 / 690, 6)
  expect(placeOf(phone, quarter * 390 / 690, 844), 'read there').toBeCloseTo(0.85)

  const one = edgesOf(madeOf([5_000]), 690)
  expect(placeOf(one, 2_050, 900), 'one picture: its share').toBeCloseTo(0.41)
  expect(atOf(one, 0.41, 900)).toBeCloseTo(2_050)
})

test('a place is 0 until the screen\'s top passes the strip\'s, and 1 once the strip\'s end is on the screen, or for a strip the screen holds', () => {
  const tower = edgesOf(TOWER, 690)
  const last = tower.at(-1)! - 900
  expect([placeOf(tower, -64, 900), placeOf(tower, 0, 900)], 'the strip\'s top under the screen\'s, then at it').toEqual([0, 0])
  expect(placeOf(tower, 1, 900), 'a pixel down').toBeGreaterThan(0)
  expect(placeOf(tower, last - 1, 900), 'the end a pixel under the screen: still into the last picture').toBeCloseTo((4 + (last - 1 - tower[4]!) / 11_500) / 5)
  expect([placeOf(tower, last, 900), placeOf(tower, last + 400, 900)], 'the end at the screen\'s bottom, then over it').toEqual([1, 1])
  expect([atOf(tower, 0, 900), atOf(tower, 1, 900)], 'the strip\'s top at the screen\'s top, its end at the screen\'s bottom').toEqual([0, last])
  expect(placeOf(tower, atOf(tower, 0.99, 900), 900), 'a place past the last screen reads 1 there').toBe(1)

  const short = edgesOf(madeOf([400, 300]), 690)
  expect([-300, -64, 0, 200, 900].map(at => placeOf(short, at, 900)), 'a strip the screen holds, wherever it is').toEqual([1, 1, 1, 1, 1])
  expect([0, 0.5, 1].map(place => atOf(short, place, 900)), 'at its top, wherever it is asked').toEqual([0, 0, 0])
})

// the chapters as stub draws them: Tower of God's uneven heights, a recorded WEBTOON chapter's of mostly one height, and
// one picture
const strips = async () => {
  const english = await picturesOf('en.2154-315')
  return [
    ['Tower of God, 690 wide', edgesOf(TOWER, 690), 900],
    ['Tower of God on a phone', edgesOf(TOWER, 390), 844],
    ['WEBTOON\'s 146 pictures, 800 wide', edgesOf(english, 800), 900],
    ['WEBTOON\'s 146 pictures, 360 wide', edgesOf(english, 360), 740],
    ['one picture', edgesOf(madeOf([5_000]), 690), 900],
  ] as const
}

test('every thousandth taken to the window and read there again is the same thousandth, or 1 past the last screen', async () => {
  for (const [name, edges, screen] of await strips()) {
    const last = edges.at(-1)! - screen
    const wrong: string[] = []
    for (let time = 0; time <= 1000; time++) {
      const at = atOf(edges, time / 1000, screen)
      const read = placeOf(edges, at, screen)
      if (at < last ? Math.round(read * 1000) !== time : read !== 1) wrong.push(`${time}: ${read} at ${at}`)
    }
    expect(wrong, name).toEqual([])
    const reached = Array.from({ length: 1001 }, (_, time) => atOf(edges, time / 1000, screen)).filter(at => at < last)
    expect(reached.length, `${name}: the control, most places before the last screen`).toBeGreaterThan(800)
  }
})

test('a place never goes down as the window goes down, and every pixel read is that pixel again', async () => {
  for (const [name, edges, screen] of await strips()) {
    const last = edges.at(-1)! - screen
    let before = 0
    const wrong: string[] = []
    for (let at = -100; at < edges.at(-1)! + 200; at += 7) {
      const place = placeOf(edges, at, screen)
      if (place < before) wrong.push(`${at}: ${place} under ${before}`)
      if (at > 0 && at < last && Math.abs(atOf(edges, place, screen) - at) > 1e-6) wrong.push(`${at}: back at ${atOf(edges, place, screen)}`)
      before = place
    }
    expect(wrong, name).toEqual([])
    expect(before, `${name}: 1 at the end`).toBe(1)
  }
})

test('the left and right arrows open the previous and the next chapter, swapped right to left, and leave a field, a select, a menu and a panel alone, as a modifier does', () => {
  const { document } = parseHTML(`<!doctype html><html><body>
    <a href="/read/x">a link</a><input><select><option>one</option></select><textarea></textarea><span contenteditable="true">typed</span>
    <div role="menu"><button role="menuitemradio">French</button></div><div role="dialog"><a href="/read/y">a row</a></div>
  </body></html>`)
  const press = (key: string, target: Element | null = document.body, held: Partial<KeyboardEvent> = {}) => ({
    key, target, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, repeat: false, defaultPrevented: false, ...held,
  })
  expect([stepOf(press('ArrowLeft'), false), stepOf(press('ArrowRight'), false)], 'left to right').toEqual(['previous', 'next'])
  expect([stepOf(press('ArrowLeft'), true), stepOf(press('ArrowRight'), true)], 'right to left, where the chevrons turn').toEqual(['next', 'previous'])
  expect(stepOf(press('ArrowRight', document.querySelector('a')), false), 'from a link of the bars').toBe('next')
  for (const key of ['ArrowUp', 'ArrowDown', 'n', 'p', 'j', 'k', ' ']) expect(stepOf(press(key), false), `${key}: no single letter, and up and down scroll`).toBeUndefined()
  for (const held of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey', 'repeat', 'defaultPrevented'] as const) {
    expect(stepOf(press('ArrowRight', document.body, { [held]: true }), false), held).toBeUndefined()
  }
  for (const selector of ['input', 'select', 'textarea', '[contenteditable]', '[role="menuitemradio"]', '[role="dialog"] a']) {
    expect(stepOf(press('ArrowLeft', document.querySelector(selector)), false), selector).toBeUndefined()
  }
})

test('the arrows leave the reader\'s search alone, on its field and on its buttons, so a query typed there is not lost to the chapter beside', () => {
  const { document } = parseHTML(`<!doctype html><html><body>
    <form role="search" aria-label="Search"><input><button type="button">Search by picture</button><button type="button">Close search</button></form>
  </body></html>`)
  const press = (key: string, target: Element | null) => ({
    key, target, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, repeat: false, defaultPrevented: false,
  })
  for (const target of document.querySelectorAll('form :is(input, button)')) {
    expect([stepOf(press('ArrowLeft', target), false), stepOf(press('ArrowRight', target), true)], target.textContent || target.localName).toEqual([undefined, undefined])
  }
})
