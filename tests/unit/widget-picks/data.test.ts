import { describe, expect, test } from 'vite-plus/test'

import type { AnimePick } from '../../../src/widget-picks/data'

import { bytesOf, coverSources, cutTitle, dataOf, fits, MAX_PICKS, pickFrom, readPicks, stubLink, TITLE_BYTES } from '../../../src/widget-picks/data'
import { canonicalWidgetData, checkText, MAX_WIDGET_DATA_BYTES } from '../../widget-picks-social'

// The panel's data against Social's own rule (tests/widget-picks-social.ts, copied from Social's
// src/package/widgets.ts): whatever the titles, the widget saves only what Social keeps exactly as it is, within 2,048
// bytes, so a save is never refused for its data.

const encoder = new TextEncoder()
const bytes = (text: string) => encoder.encode(JSON.stringify(text)).length - 2

const FRIEREN = 'bx154587-qQTzQnEJJ3oB.jpg'
// 119 bytes, and its second season's 123 (Ⅱ is 3 bytes)
const MISFIT = 'The Misfit of Demon King Academy: History’s Strongest Demon King Reincarnates and Goes to School with His Descendants'
const MISFIT_II = MISFIT.replace('Academy', 'Academy Ⅱ')
const MISFIT_NATIVE = '魔王学院の不適合者 ～史上最強の魔王の始祖、転生して子孫たちの学校へ通う～'
// the longest cover name the widget reads: a two letter prefix, nine digits, a 16 character hash, `.webp`
const LONGEST_COVER = 'bx123456789-ABCDEFGHIJKLMNOP.webp'
const FAMILY = '👩‍👩‍👧‍👦'

// titles that cost the most bytes per character, or that Social would refuse or change as given
const HARD_TITLES = [
  'a'.repeat(400),
  MISFIT_II,
  MISFIT_NATIVE.repeat(4),
  '"\\'.repeat(200),
  FAMILY.repeat(40),
  'é'.repeat(150),
  `Frieren\u0000\u0007\u001f\u007f\u0085\u202e\u2066\u2069 ${'Beyond '.repeat(30)}`,
  `lone \ud800 surrogate ${'x'.repeat(200)}`,
  'Re:ZERO -Starting Life in Another World-\n\tSeason 3',
]

describe('a title is kept to 120 bytes, cut at a word', () => {
  test('a short title is kept whole, its spaces folded', () => {
    expect(cutTitle('  Frieren:   Beyond Journey’s End ')).toBe('Frieren: Beyond Journey’s End')
  })

  test('a long Latin title ends after its last whole word that fits, then an ellipsis', () => {
    expect(cutTitle(MISFIT)).toBe(MISFIT)
    const cut = cutTitle(MISFIT_II)
    expect(cut).toBe('The Misfit of Demon King Academy Ⅱ: History’s Strongest Demon King Reincarnates and Goes to School with His…')
    expect(bytes(cut)).toBeLessThanOrEqual(TITLE_BYTES)
  })

  test('a long Japanese title is cut at a word too, 40 characters at most', () => {
    const cut = cutTitle(MISFIT_NATIVE.repeat(2))
    expect(bytes(cut)).toBeLessThanOrEqual(TITLE_BYTES)
    expect(cut.endsWith('…')).toBe(true)
    expect(MISFIT_NATIVE.repeat(2).startsWith(cut.slice(0, -1))).toBe(true)
    expect(Array.from(cut).length).toBeLessThanOrEqual(40)
  })

  test('one word longer than the whole room is cut at a character, and a character of several code points stays whole', () => {
    expect(cutTitle('a'.repeat(400))).toBe(`${'a'.repeat(117)}…`)
    const family = cutTitle(FAMILY.repeat(40)).slice(0, -1)
    const graphemes = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(family)].map(({ segment }) => segment)
    expect(graphemes.length).toBeGreaterThan(0)
    expect(graphemes.every(grapheme => grapheme === FAMILY)).toBe(true)
  })

  test('what Social refuses becomes a space, a lone surrogate the replacement character, and the text NFC', () => {
    expect(cutTitle('Frieren\u0000\u202eBeyond\u2066End\u0085')).toBe('Frieren Beyond End')
    expect(cutTitle('lone \ud800 end')).toBe('lone \ufffd end')
    expect(cutTitle('Pokémon'.normalize('NFD'))).toBe('Pokémon'.normalize('NFC'))
    expect(cutTitle('one\ntwo\tthree')).toBe('one two three')
  })

  test('a quote or a backslash counts the two bytes Social\'s JSON writes for it', () => {
    const cut = cutTitle('"'.repeat(100))
    expect(bytes(cut)).toBeLessThanOrEqual(TITLE_BYTES)
    expect(cut).toBe(`${'"'.repeat(58)}…`)
  })

  test('every cut title is text Social keeps as it is', () => {
    for (const title of HARD_TITLES) {
      const cut = cutTitle(title)
      expect(cut.isWellFormed(), title).toBe(true)
      expect(checkText(cut, { max: 2_048, multiline: false }), title).toBeNull()
      expect(bytes(cut), title).toBeLessThanOrEqual(TITLE_BYTES)
    }
  })
})

describe('the panel\'s data, as Social keeps it', () => {
  const picksOf = (titles: string[], cover = (index: number) => `bx${index + 1}-abcdefghijkl.jpg`): AnimePick[] =>
    titles.map((title, index) => [cover(index), cutTitle(title)])

  test('is { picks, v: 1 } with each pick a cover and a title, its keys already in Social\'s order', () => {
    const data = dataOf([[FRIEREN, 'Frieren: Beyond Journey’s End'], [1535, 'Death Note']])
    expect(JSON.stringify(data)).toBe('{"picks":[["bx154587-qQTzQnEJJ3oB.jpg","Frieren: Beyond Journey’s End"],[1535,"Death Note"]],"v":1}')
    expect(JSON.stringify(canonicalWidgetData(data))).toBe(JSON.stringify(data))
  })

  test('an emptied list is no data, which Social keeps as none', () => {
    expect(dataOf([])).toBeNull()
  })

  test('12 picks at the widget\'s caps fit Social\'s 2,048 bytes in any script, and Social keeps them unchanged', () => {
    for (const title of HARD_TITLES) {
      const picks = picksOf(Array.from({ length: MAX_PICKS }, () => title), index => LONGEST_COVER.replace('123456789', String(100_000_000 + index)))
      const data = dataOf(picks)
      const kept = canonicalWidgetData(data)
      expect(kept, title).toEqual(data)
      expect(JSON.stringify(kept), title).toBe(JSON.stringify(data))
      expect(bytesOf(data), title).toBe(encoder.encode(JSON.stringify(kept)).length)
      expect(bytesOf(data), title).toBeLessThanOrEqual(MAX_WIDGET_DATA_BYTES)
      expect(fits(picks), title).toBe(true)
    }
  })

  test('the worst 12 picks are 1,949 bytes, as data.ts says', () => {
    const picks = picksOf(Array.from({ length: MAX_PICKS }, () => '"\\'.repeat(200)), index => LONGEST_COVER.replace('123456789', String(100_000_000 + index)))
    expect(bytesOf(dataOf(picks))).toBeLessThanOrEqual(1_949)
  })

  test('a 13th pick does not fit', () => {
    expect(fits(picksOf(Array.from({ length: 13 }, () => 'A')))).toBe(false)
    expect(fits(picksOf(Array.from({ length: 12 }, () => 'A')))).toBe(true)
  })
})

describe('old or foreign data is read defensively', () => {
  test('no data, and data that is not the widget\'s, is no pick, and nothing throws', () => {
    const garbage: unknown[] = [
      null, undefined, 0, 'picks', [], [[FRIEREN, 'Frieren']], {}, { picks: null }, { picks: 'x' }, { picks: {} }, { picks: [null, 1, 'a', {}, []] },
      { picks: [[{}, 'Frieren'], [FRIEREN, 42], [FRIEREN, ''], [FRIEREN, '\u0000\u202e'], ['https://s4.anilist.co/x.jpg', 'Frieren'], ['default.jpg', 'X'], [-3, 'X'], [1.5, 'X'], [0, 'X'], [1e12, 'X']] },
    ]
    for (const data of garbage) expect(readPicks(data), JSON.stringify(data) ?? String(data)).toEqual([])
  })

  test('an older look, a note in a pick and a later field are left out, and what is sound is shown', () => {
    expect(readPicks({ v: 1, look: 'ranked', picks: [[FRIEREN, 'Frieren', 'The quiet journey.'], ['bogus', 'X'], [1535, 'Death Note', 'x', 'y']], extra: { a: 1 } }))
      .toEqual([[FRIEREN, 'Frieren'], [1535, 'Death Note']])
  })

  test('a later version\'s data shows its picks too', () => {
    expect(readPicks({ v: 2, picks: [[FRIEREN, 'Frieren']] })).toEqual([[FRIEREN, 'Frieren']])
  })

  test('a work picked twice shows once, the first time', () => {
    expect(readPicks({ picks: [[FRIEREN, 'Frieren'], [154587, 'Frieren again'], ['nx154587-AAAAAAAAAAAA.png', 'Frieren once more'], [1535, 'Death Note']] }))
      .toEqual([[FRIEREN, 'Frieren'], [1535, 'Death Note']])
  })

  test('more than 12 picks show the first 12', () => {
    const picks = Array.from({ length: 20 }, (_, index) => [index + 1, `Work ${index + 1}`])
    expect(readPicks({ picks })).toEqual(picks.slice(0, 12))
  })

  test('a title Social would not keep as it is, or too long, is shown as the widget would have kept it', () => {
    expect(readPicks({ picks: [[1, `  ${MISFIT_II}  `]] })).toEqual([[1, cutTitle(MISFIT_II)]])
  })

  test('a thousand made values of any shape never throw', () => {
    let seed = 7
    const next = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648
    const value = (depth: number): unknown => {
      const kind = Math.floor(next() * 7)
      if (depth > 3 || kind === 0) return [null, true, -1, 0, 1535, 1e300, Number.NaN][Math.floor(next() * 7)]
      if (kind === 1) return ['', FRIEREN, 'x\u0000', '\ud800', MISFIT][Math.floor(next() * 5)]
      if (kind <= 4) return Array.from({ length: Math.floor(next() * 4) }, () => value(depth + 1))
      return Object.fromEntries(Array.from({ length: Math.floor(next() * 3) }, (_, index) => [['picks', 'v', 'look', `k${index}`][Math.floor(next() * 4)], value(depth + 1)]))
    }
    for (let round = 0; round < 1_000; round++) {
      const data = value(0)
      const picks = readPicks(data)
      expect(picks.length).toBeLessThanOrEqual(MAX_PICKS)
      expect(canonicalWidgetData(dataOf(picks) ?? undefined) ?? null).toEqual(dataOf(picks))
    }
  })
})

describe('a pick\'s cover, link and title', () => {
  test('a press opens the work\'s page in Stub by its AniList id, read off the cover or kept bare', () => {
    expect(stubLink(FRIEREN)).toBe('https://stub.fkn.app/title/ag:(anilist:154587)')
    expect(stubLink(1535)).toBe('https://stub.fkn.app/title/ag:(anilist:1535)')
  })

  test('a cover offers each file AniList has of it, and a bare id none', () => {
    expect(coverSources(FRIEREN)).toEqual({
      src: `https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/${FRIEREN}`,
      srcSet: [100, 230, 460].map((width, index) => `https://s4.anilist.co/file/anilistcdn/media/anime/cover/${['small', 'medium', 'large'][index]}/${FRIEREN} ${width}w`).join(', '),
    })
    expect(coverSources('b206425-WOwXsfDbHZwb.jpg')?.srcSet).not.toContain('/large/')
    expect(coverSources(1535)).toBeNull()
  })

  test('a work found is picked by its English title, else its romanised one, else its own', () => {
    const cover = { extraLarge: `https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/${FRIEREN}` }
    expect(pickFrom({ id: 154587, title: { english: 'Frieren: Beyond Journey’s End', romaji: 'Sousou no Frieren', native: '葬送のフリーレン' }, coverImage: cover }))
      .toEqual([FRIEREN, 'Frieren: Beyond Journey’s End'])
    expect(pickFrom({ id: 154587, title: { english: ' ', romaji: 'Sousou no Frieren', native: null }, coverImage: cover })).toEqual([FRIEREN, 'Sousou no Frieren'])
    expect(pickFrom({ id: 154587, title: { english: null, romaji: null, native: '葬送のフリーレン' }, coverImage: cover })).toEqual([FRIEREN, '葬送のフリーレン'])
  })

  test('a work whose cover file names no id of its own, or that has none, keeps its bare id', () => {
    const title = { english: 'Death Note' }
    expect(pickFrom({ id: 1535, title, coverImage: { extraLarge: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/default.jpg' } })).toEqual([1535, 'Death Note'])
    expect(pickFrom({ id: 1535, title, coverImage: { extraLarge: `https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/${FRIEREN}` } })).toEqual([1535, 'Death Note'])
    expect(pickFrom({ id: 1535, title, coverImage: null })).toEqual([1535, 'Death Note'])
  })
})
