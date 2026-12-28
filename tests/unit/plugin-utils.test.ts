import { describe, expect, test } from 'vite-plus/test'

import { titleMatcher } from '../../src/plugin-utils'

describe('titleMatcher', () => {
  const aliases = ['Star Voyage: New World Season 3 Part 2 (2024)', 'Star Voyage', '星の旅'] as const
  const match = titleMatcher(aliases)

  test.each([
    'Star Voyage',
    'STAR.VOYAGE.S03E04v2.1080p.mp4',
    'Star_Voyage_Episode 8.mkv',
    'Star Voyage Cour 2 - 05',
    'Star Voyage - New World - 05',
    '[Studio][星の旅][12]',
    '【Studio】星の旅 第三季 / Star Voyage S03 [12]',
    '{Studio} Voyage Stellaire (Star Voyage) - 12',
    '星の旅特別編',
    'Ｓｔａｒ　Ｖｏｙａｇｅ 2024',
  ])('recognizes %s', name => {
    expect(match(name)).toBe(true)
  })

  test.each([
    'A Different Voyage - 05',
    'Star Voyagers',
    'Superstar Voyage',
    'Starry Night: New World',
    'Star',
    '[Star Voyage] Other Series - 04',
    'Other.Series.S01E04v2.Star.Voyage.1080p',
    'Other Series - 04 - Star Voyage',
    'Other Series 04 - Star Voyage',
    'Other Series - 04 [Star Voyage]',
    '',
  ])('rejects %s', name => {
    expect(match(name)).toBe(false)
  })

  test('matches alternate scripts only when supplied', () => {
    expect(titleMatcher(['Star Voyage'])('星の旅 - 02')).toBe(false)
    expect(titleMatcher(['星の旅'])('Star Voyage - 02')).toBe(false)
    expect(titleMatcher(['Happy Days', '银魂'])('银魂乱舞 - 01')).toBe(false)
    expect(titleMatcher(['Happy Days', '银魂'])('银魂 Part 2 - 01')).toBe(true)
  })

  test('a short series name needs at least two words and six characters to stand in for a longer alias', () => {
    const longer = titleMatcher(['Mushoku Tensei: Jobless Reincarnation Season 2 (2024)'])
    expect(longer('Mushoku Tensei - 11')).toBe(true)
    expect(longer('Mushoku - 11')).toBe(false)
    expect(longer('My Second Jobless Life - 11')).toBe(false)
    expect(titleMatcher(['Up Up and Away'])('Up Up')).toBe(false)
  })

  test('a single word must name the title, even when its alias has a year', () => {
    const one = titleMatcher(['Akira (1988)', 'アキラ', '阿基拉'])
    expect(['Akira v2', 'Akira (1988)', 'Akira S01E02', 'Akira - Movie', 'Akira + Extras', '阿基拉 (AKIRA)'].every(one)).toBe(true)
    expect(['Mr Akira', 'Akira World', 'Akira Toriyama', 'Akiraka', 'Other Show 10 - Who is Akira', 'Other.Film.2004.1080p-AKIRA'].some(one)).toBe(false)
  })

  test('keeps numbers in titles while removing episode, year and edition suffixes', () => {
    const numbered = titleMatcher(['86', 'Thunder 3', 'Ranma 1/2', 'Another'])
    expect(['86 - 02', 'Thunder 3 - 09', 'Ｒａｎｍａ ½ S01E12', 'Another_05.mkv', 'Another Vol. 1-3 [720p]', 'Another Ep 11 v2'].every(numbered)).toBe(true)
    expect(['Thunder 4 - 02', 'Another World - 05'].some(numbered)).toBe(false)
  })

  test('normalizes spelling, punctuation and joined names', () => {
    expect(titleMatcher(['SPY x FAMILY'])('SPY×FAMILY / SPYxFAMILY - 14')).toBe(true)
    expect(titleMatcher(['SPY x FAMILY'])('Mission Yozakura Family - 05')).toBe(false)
    expect(titleMatcher(['Rock & Roll'])('Rock und Roll')).toBe(true)
    expect(titleMatcher(["Frieren: Beyond Journey's End"])('Frieren.Beyond.Journeys.End.S02E06.1080p')).toBe(true)
  })

  test('compiles aliases once and evaluates candidates independently', () => {
    const titles = ['Blue Lock', 'Blue Lock II']
    const blue = titleMatcher(titles)
    titles.length = 0
    expect(['Blue Lock - 01', 'Other - 01', 'Blue Lock - 02'].map(blue)).toEqual([true, false, true])
    expect(titleMatcher([])('Anything - 01')).toBe(false)
    expect(titleMatcher(['', '...'])('Anything')).toBe(false)
  })
})
