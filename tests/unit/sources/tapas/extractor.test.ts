// Tapas's units, on series pages and episode lists recorded signed out on 2026-12-11 and trimmed
// (tests/fixtures/tapas/README.md), through a fake `ctx.fetch`: no test reaches the site.
import { readFileSync } from 'node:fs'
import { beforeEach, expect, test, vi } from 'vite-plus/test'

const fixture = (name: string) => readFileSync(new URL(`../../../fixtures/tapas/${name}`, import.meta.url), 'utf-8')

const TAPAS = 'https://tapas.io'
const SOLO_LEVELING = 'ag:(anilist:105398,malmanga:121496,tapas:en.solo_leveling_comic)'
const VILLAINS = 'tapas:en.villains_are_destined_to_die'

const windowsOf = (series: number) => Object.fromEntries(['NEWEST', 'OLDEST'].map(sort => [
  `${TAPAS}/series/${series}/episodes?page=1&sort=${sort}&max_limit=20`,
  fixture(`episodes-${series}-${sort.toLowerCase()}.json`),
]))

/** Every recorded answer, by the url it answers: a number is a bare answer of that status. */
const RECORDED: Record<string, string | number> = {
  [`${TAPAS}/series/solo-leveling-comic`]: fixture('series-solo-leveling-comic.html'),
  ...windowsOf(202473),
  [`${TAPAS}/series/villains-are-destined-to-die`]: fixture('series-villains-are-destined-to-die.html'),
  ...windowsOf(186414),
}

let resolvers: typeof import('../../../../src/sources/tapas/extractor').resolvers

/** A new tab, with no series read yet. */
const newTab = async () => {
  vi.resetModules()
  ;({ resolvers } = await import('../../../../src/sources/tapas/extractor'))
}

beforeEach(async () => {
  vi.restoreAllMocks()
  await newTab()
})

/** Asks the source with `answers` by url, a number standing for a bare answer of that status, 404 for any other url. */
const ask = async (input: { uri: string, units?: boolean }, answers: Record<string, string | number | [number, string]> = RECORDED, language = 'en') => {
  const asked: unknown[][] = []
  const fetch = async (...args: unknown[]) => {
    asked.push(args)
    const answer = answers[String(args[0])] ?? 404
    return typeof answer === 'number' ? new Response(null, { status: answer })
      : Array.isArray(answer) ? new Response(answer[1], { status: answer[0] })
      : new Response(answer)
  }
  const { value } = await (resolvers.Subscription as any).media.subscribe(undefined, { input }, { fetch, language }).next()
  return { asked: asked.map(([url]) => String(url)), init: asked.map(args => args.slice(1)), media: value.media }
}

const rowsOf = (media: any) => media.episodes.map((unit: any) => [unit.unitNumber, unit.access, unit.titles[0].title])

test('nothing is asked without `units`, nor for an address with no Tapas id', async () => {
  expect(await ask({ uri: SOLO_LEVELING })).toMatchObject({ asked: [], media: null })
  expect(await ask({ uri: 'ag:(anilist:105398,webtoon:en.2154)', units: true })).toMatchObject({ asked: [], media: null })
  expect((await ask({ uri: SOLO_LEVELING, units: true })).asked, 'the control').toHaveLength(3)
})

test('Solo Leveling: its series page gives its id, then its newest and first 20 rows; the newest are specials, the first episodes free, the rest waited for or paid', async () => {
  for (const language of ['en', 'ja', 'fr-FR']) {
    await newTab()
    const { asked, init } = await ask({ uri: SOLO_LEVELING, units: true }, RECORDED, language)
    expect(asked, language).toEqual([
      `${TAPAS}/series/solo-leveling-comic`,
      `${TAPAS}/series/202473/episodes?page=1&sort=NEWEST&max_limit=20`,
      `${TAPAS}/series/202473/episodes?page=1&sort=OLDEST&max_limit=20`,
    ])
    expect(init, `${language}: no header of the viewer's own, so every viewer shares one cached answer`).toEqual(asked.map(() => []))
  }
  const { media } = await ask({ uri: SOLO_LEVELING, units: true })
  expect(media).toMatchObject({ uri: 'tapas:en.solo_leveling_comic', scope: 'RUN', titles: [], covers: [], handles: [] })
  expect(media.episodeCount).toBeUndefined()
  // oldest first: the first window's episodes, numbered as shown, one behind Tapas's own count, then the newest window's
  // specials, each naming a number of its own
  expect(rowsOf(media)).toEqual([
    [0, 'NONE', 'Episode 0'], [1, 'NONE', 'Episode 1'], [2, 'NONE', 'Episode 2'], [3, 'NONE', 'Episode 3'],
    [4, 'ACCOUNT', 'Episode 4'], [19, 'ACCOUNT', 'Episode 19'],
    [undefined, 'ACCOUNT', 'Special Episode 2'], [undefined, 'ACCOUNT', 'Special Episode 5'], [undefined, 'PAID', 'Special Episode 6'],
    [undefined, 'PAID', 'Special Episode 20'], [undefined, 'PAID', 'Special Episode 21 (Series Finale)'],
  ])
  expect(media.episodes.some((unit: any) => unit.unitSequence || unit.episodeNumber !== undefined)).toBe(false)
  expect(media.episodes[0]).toMatchObject({
    uri: 'tapas:en.solo_leveling_comic-2095753', mediaUri: 'tapas:en.solo_leveling_comic', unit: 'CHAPTER', language: 'en',
    url: `${TAPAS}/episode/2095753`, releaseDate: '2021-04-05T17:59:46Z',
    thumbnails: [{ url: 'https://us-a.tapas.io/sa/c6/2804a12c-0da4-4a04-a446-800177214eb0.png' }],
  })
  expect(media.episodes.at(-1)).toMatchObject({ url: `${TAPAS}/episode/2860622`, releaseDate: '2023-06-05T07:00:00Z' })
})

test('Villains Are Destined to Die: its prologue is chapter 0, its chapters numbered by their leading count, the newest paid', async () => {
  const { media } = await ask({ uri: VILLAINS, units: true })
  expect(media.uri).toBe(VILLAINS)
  expect(rowsOf(media)).toEqual([
    [0, 'NONE', 'Prologue'], [1, 'NONE', '1. Normal Mode Cleared!'], [2, 'NONE', '2. Hard Mode Begins!'],
    [3, 'ACCOUNT', '3. Third Time\'s the Charm'], [19, 'ACCOUNT', '19. A Treasured Gift'],
    [195, 'PAID', '195. Unspeakable Feelings'], [213, 'PAID', '213. Game: The End'], [214, 'PAID', '214. The Ending'],
  ])
})

// hand-made: an address naming both recorded series, and a second slug answered with Solo Leveling's page
test('each series an address names answers once, the others as SAME_AS handles with their own units', async () => {
  const { asked, media } = await ask({ uri: `ag:(anilist:1,${VILLAINS},tapas:en.solo_leveling_comic,tapas:en.solo_leveling_official)`, units: true }, {
    ...RECORDED, [`${TAPAS}/series/solo-leveling-official`]: RECORDED[`${TAPAS}/series/solo-leveling-comic`]!,
  })
  expect(asked.filter(url => url.includes('/episodes?'))).toHaveLength(4)
  expect(media.uri).toBe('tapas:en.solo_leveling_comic')
  expect(media.episodes).toHaveLength(11)
  expect(media.handles.map((handle: any) => [handle.relation, handle.node.uri, handle.node.episodes.length])).toEqual([['SAME_AS', VILLAINS, 8]])
})

test('a series\' id is read once a tab', async () => {
  await ask({ uri: SOLO_LEVELING, units: true })
  const { asked, media } = await ask({ uri: SOLO_LEVELING, units: true })
  expect(asked).toEqual([`${TAPAS}/series/202473/episodes?page=1&sort=NEWEST&max_limit=20`, `${TAPAS}/series/202473/episodes?page=1&sort=OLDEST&max_limit=20`])
  expect(media.episodes).toHaveLength(11)
})

// recorded: a slug Tapas does not have, and one it refuses from Japan, each answered 404 with a page of its own
test('a rotted link and a series refused where it is asked from settle with no unit and no error, and are not read again', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  for (const [slug, page] of [['zz-no-such-series-2026-12-11', 'series-unknown.html'], ['sss-class-revival-hunter', 'series-sss-class-revival-hunter.html']] as const) {
    const id = `tapas:en.${slug.replaceAll('-', '_')}`
    const answers = { ...RECORDED, [`${TAPAS}/series/${slug}`]: [404, fixture(page)] as [number, string] }
    expect(await ask({ uri: id, units: true }, answers), slug).toEqual({ asked: [`${TAPAS}/series/${slug}`], init: [[]], media: null })
    expect(await ask({ uri: id, units: true }, answers), `${slug}, asked again`).toMatchObject({ asked: [], media: null })
    const { media } = await ask({ uri: `ag:(${id},tapas:en.solo_leveling_comic)`, units: true }, answers)
    expect([media.uri, media.episodes.length], `${slug}: the other series still answers`).toEqual(['tapas:en.solo_leveling_comic', 11])
  }
  expect(error).not.toHaveBeenCalled()
})

// recorded: That Time I Got Reincarnated as a Slime's novel, whose page says `BOOKS` where both comics' say `COMICS`
test('a novel lists nothing and settles with no error, its episodes never asked, and is not read again', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const slug = 'that-time-i-got-reincarnated-as-a-slime-novel'
  const novel = `tapas:en.${slug.replaceAll('-', '_')}`
  const answers = { ...RECORDED, [`${TAPAS}/series/${slug}`]: fixture(`series-${slug}.html`) }
  expect(await ask({ uri: novel, units: true }, answers)).toEqual({ asked: [`${TAPAS}/series/${slug}`], init: [[]], media: null })
  expect(await ask({ uri: novel, units: true }, answers), 'asked again').toMatchObject({ asked: [], media: null })
  const { media } = await ask({ uri: `ag:(${novel},tapas:en.solo_leveling_comic)`, units: true }, answers)
  expect([media.uri, media.episodes.length], 'the comic beside it still answers').toEqual(['tapas:en.solo_leveling_comic', 11])
  expect(error).not.toHaveBeenCalled()
})

// hand-made: a series page with no app link, and one naming no kind, which no recorded page is
test('a series page naming no id or no kind answers nothing, and is read again on the next ask', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const recorded = String(RECORDED[`${TAPAS}/series/solo-leveling-comic`])
  for (const [part, page] of [['202473', recorded.replaceAll('tapastic://series/202473', '')], ['seriesType', recorded.replace('seriesType: \'COMICS\',', '')]] as const) {
    await newTab()
    error.mockClear()
    expect(page, `the control: the ${part} is gone`).not.toContain(part)
    expect(await ask({ uri: SOLO_LEVELING, units: true }, { ...RECORDED, [`${TAPAS}/series/solo-leveling-comic`]: page }), part).toMatchObject({ asked: [`${TAPAS}/series/solo-leveling-comic`], media: null })
    expect(error, part).toHaveBeenCalledOnce()
    const { asked, media } = await ask({ uri: SOLO_LEVELING, units: true })
    expect(asked[0], part).toBe(`${TAPAS}/series/solo-leveling-comic`)
    expect(media.episodes, part).toHaveLength(11)
  }
})

// hand-made: a 404 on each window in turn, which no recording answered
test('a series one of whose windows is gone lists no unit, rather than the other window alone', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  for (const sort of ['NEWEST', 'OLDEST']) {
    const { media } = await ask({ uri: SOLO_LEVELING, units: true }, { ...RECORDED, [`${TAPAS}/series/202473/episodes?page=1&sort=${sort}&max_limit=20`]: 404 })
    expect(media.episodes, sort).toEqual([])
  }
  expect(error).not.toHaveBeenCalled()
})

// hand-made: a 500 on the first window, as 21 rows a window answered when measured on 2026-12-08
test('a failed window answers nothing, not even the other series', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { media } = await ask({ uri: `ag:(${VILLAINS},tapas:en.solo_leveling_comic)`, units: true }, {
    ...RECORDED, [`${TAPAS}/series/202473/episodes?page=1&sort=OLDEST&max_limit=20`]: 500,
  })
  expect(media).toBeNull()
  expect(error).toHaveBeenCalledOnce()
})
