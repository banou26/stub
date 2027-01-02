// How the MyAnimeList tracker reads MyAnimeList's answers and plans its writes, on the site's recorded
// rows (./list-fixtures.ts says which are hand-made).
import { describe, expect, test } from 'vite-plus/test'

import type { MalPageAnswer } from '../../../../src/sources/mal/session-page'

import {
  listEntryOf, listItemOf, malScore, malTracker, mismatchOf, planWrite, readCard, readListPage, readWhoAmI, readWriteAnswer,
  replaceLists, rowOf, showsNoChange, statusOf, upsertRows, type MalListRow,
} from '../../../../src/sources/mal/list-api'
import { onScale } from '../../../../src/tracking/score-scale'
import {
  AIR_GEAR, A_CHANNEL, BERSERK, BLEACH, CLANNAD, COWBOY_BEBOP, COWBOY_BEBOP_CARD, COWBOY_BEBOP_REWATCHING, ERRORS_400, HACK_SIGN, MANGA_ROWS,
  MONSTER, MONSTER_REREADING, ONE_PIECE, ROWS, cardOf,
} from './list-fixtures'
import { inEnglish } from '../../in-english'

const row = (raw: unknown) => rowOf(raw)!

test('a list item offers a full-size poster alongside its original thumbnail', () => {
  const item = listItemOf('viewer', row(COWBOY_BEBOP))
  expect(item.poster).toBe('https://cdn.myanimelist.net/images/anime/4/19644l.webp')
  expect(item.entry.cover).toBe(COWBOY_BEBOP.anime_image_path)
  const manga = 'https://cdn.myanimelist.net/r/192x272/images/manga/2/242975.jpg?s=thumb'
  const book = listItemOf('viewer', rowOf({ ...MONSTER, manga_image_path: manga }, 'BOOK')!)
  expect(book.poster).toBe('https://cdn.myanimelist.net/images/manga/2/242975l.webp')
  expect(book.entry.cover).toBe(manga)
})

const answer = (text: string, { status = 200, url = 'https://myanimelist.net/animelist/viewer/load.json', retryAfter = null }: Partial<MalPageAnswer> = {}): MalPageAnswer =>
  ({ kind: 'answer', status, url, text, retryAfter })

describe('a list row', () => {
  test('reads every status MyAnimeList serves into stub\'s words', () => {
    expect(ROWS.map(raw => [raw.anime_id, statusOf(row(raw))])).toEqual([
      [1, 'COMPLETED'], [21, 'WATCHING'], [48, 'COMPLETED'], [2167, 'COMPLETED'], [269, 'PAUSED'], [857, 'DROPPED'], [9776, 'PLANNING'],
    ])
  })

  test('is REWATCHING only with status 2 and the flag set, and the recorded "" is no flag', () => {
    expect(row(COWBOY_BEBOP).rewatching, 'is_rewatching "" as recorded').toBe(false)
    expect(statusOf(row(COWBOY_BEBOP_REWATCHING))).toBe('REWATCHING')
    expect(statusOf(row({ ...COWBOY_BEBOP, is_rewatching: '1' }))).toBe('REWATCHING')
    expect(statusOf(row({ ...ONE_PIECE, is_rewatching: 1 })), 'the flag counts only beside status 2').toBe('WATCHING')
    expect(row({ ...ONE_PIECE, is_rewatching: 1 }).rewatching, 'though the raw flag is kept').toBe(true)
  })

  test('a count of 0 is one MyAnimeList does not know yet, and an unreadable row is skipped', () => {
    expect(row(ONE_PIECE)).toMatchObject({ progress: 623, episodes: null })
    expect(row(AIR_GEAR)).toMatchObject({ progress: 18, episodes: 25 })
    expect(rowOf({ anime_title: 'no id' })).toBeUndefined()
    expect(rowOf(null)).toBeUndefined()
  })

  // HOR-1074 (new episodes of shows being watched) reads whether a show still airs off the list itself
  test("as an item of the whole list: MyAnimeList's airing status and type beside the entry", () => {
    expect(listItemOf('viewer', row(ONE_PIECE))).toMatchObject({ entry: { mediaUri: 'mal:21', progress: 623 }, episodeCount: null, mediaStatus: 'RELEASING', type: 'TV', nextAiringEpisode: null })
    expect(listItemOf('viewer', row(COWBOY_BEBOP))).toMatchObject({ episodeCount: 26, mediaStatus: 'FINISHED', type: 'TV' })
    expect(listItemOf('viewer', row({ ...COWBOY_BEBOP, anime_media_type_string: 'Movie', anime_airing_status: 3 })), 'a status those rows never held is left unsaid')
      .toMatchObject({ mediaStatus: null, type: 'MOVIE' })
    expect(listItemOf('viewer', row({ ...COWBOY_BEBOP, anime_media_type_string: 'TV Special' })).type).toBe('SPECIAL')
  })

  test("as a stub entry: the score on 0 to 100, MyAnimeList's own count and page, and no dates", () => {
    expect(listEntryOf('viewer', row(HACK_SIGN))).toEqual({
      _id: 'mal:viewer:48',
      tracker: 'mal',
      mediaUri: 'mal:48',
      status: 'COMPLETED',
      progress: 26,
      score: 70,
      startedAt: null,
      completedAt: null,
      rewatchCount: null,
      updatedAt: new Date(1173289779 * 1_000).toISOString(),
      url: 'https://myanimelist.net/anime/48/hack__Sign',
      title: '.hack//Sign',
      cover: HACK_SIGN.anime_image_path,
      episodeCount: 26,
    })
    expect(listEntryOf('viewer', row(CLANNAD)), 'a score of 0 is no score').toMatchObject({ score: null })
  })

  test('the tracker names the viewer and keeps ten points', () => {
    expect(malTracker('viewer')).toMatchObject({ id: 'mal', name: 'MyAnimeList', signedIn: true, canWrite: true, account: 'viewer', scoreScale: 'POINT_10' })
    expect(malTracker()).toMatchObject({ signedIn: false, canWrite: false, account: null })
  })
})

describe('what an answer says', () => {
  test('a list page is its rows', () => {
    expect(readListPage(answer(JSON.stringify(ROWS)))).toEqual({ kind: 'data', data: ROWS.map(row) })
  })

  // B5: a list carries text the viewer wrote, and a note must never pause the tracker
  test('a JSON list whose notes say "Request blocked" is the list, and the same words in HTML are a block', () => {
    const noted = [{ ...BLEACH, notes: 'Request blocked by my little brother', editable_notes: 'Request blocked by my little brother' }]
    expect(readListPage(answer(JSON.stringify(noted)))).toMatchObject({ kind: 'data', data: [{ animeId: 269 }] })
    expect(readListPage(answer('<html><body>Request blocked</body></html>'))).toEqual({ kind: 'blocked', retryAfter: null })
  })

  // the manga list's keys are inferred: a page of rows under other keys must not read as an empty list
  test('a page none of whose rows it can read is an error, a page with none is an empty list', () => {
    const renamed = MANGA_ROWS.map(({ manga_id, ...rest }) => ({ ...rest, id: manga_id }))
    expect(readListPage(answer(JSON.stringify(renamed)), 'BOOK')).toEqual({ kind: 'error', message: inEnglish('MyAnimeList answered 200 with a list it could not read') })
    expect(readListPage(answer(JSON.stringify(MANGA_ROWS)), 'BOOK'), 'the control').toMatchObject({ kind: 'data', data: [{ animeId: 1 }, { animeId: 2 }] })
    expect(readListPage(answer('[]'), 'BOOK')).toEqual({ kind: 'data', data: [] })
  })

  test("MyAnimeList's JSON refusal is an error in its own words", () => {
    expect(readListPage(answer(ERRORS_400, { status: 400 }))).toEqual({ kind: 'error', message: inEnglish('MyAnimeList answered 400: invalid request') })
  })

  test('a 429, a 403 page and a 200 that is not JSON are all read as blocked, with any Retry-After', () => {
    expect(readListPage(answer('', { status: 429, retryAfter: 120 }))).toEqual({ kind: 'blocked', retryAfter: 120 })
    expect(readListPage(answer('<html>Forbidden</html>', { status: 403 }))).toEqual({ kind: 'blocked', retryAfter: null })
    expect(readListPage(answer('<html>Just a moment...</html>'))).toEqual({ kind: 'blocked', retryAfter: null })
    expect(readListPage(answer('<html>Bad gateway</html>', { status: 502 })), 'the control: an outage is an error').toEqual({ kind: 'error', message: inEnglish('MyAnimeList answered 502') })
  })

  test('a list that ended on the sign-in page is signed out', () => {
    expect(readListPage(answer('<html></html>', { url: 'https://myanimelist.net/login.php?error=login_required' }))).toEqual({ kind: 'signed-out' })
  })

  test('who the session is', () => {
    const whoami = { kind: 'whoami', status: 200, url: 'https://myanimelist.net/about.php', page: true, user: 'viewer', token: true, blocked: false, retryAfter: null } as const
    expect(readWhoAmI(whoami)).toEqual({ kind: 'data', data: 'viewer' })
    expect(readWhoAmI({ ...whoami, user: null })).toEqual({ kind: 'signed-out' })
    expect(readWhoAmI({ ...whoami, page: false, user: null })).toMatchObject({ kind: 'error' })
    expect(readWhoAmI({ ...whoami, blocked: true, retryAfter: 30 })).toEqual({ kind: 'blocked', retryAfter: 30 })
  })

  test("a write's 2xx is accepted without reading its body, and its refusals read as the list's do", () => {
    const notesPage = '<html>the list page, with a note: Request blocked</html>'
    expect(readWriteAnswer(answer(notesPage, { url: 'https://myanimelist.net/animelist/viewer' }))).toEqual({ kind: 'data', data: null })
    expect(readWriteAnswer(answer(ERRORS_400, { status: 400 }))).toEqual({ kind: 'error', message: inEnglish('MyAnimeList answered 400: invalid request') })
    expect(readWriteAnswer(answer('<html>Forbidden</html>', { status: 403 }))).toMatchObject({ kind: 'blocked' })
    expect(readWriteAnswer(answer('', { status: 429, retryAfter: 60 }))).toEqual({ kind: 'blocked', retryAfter: 60 })
    expect(readWriteAnswer(answer('', { url: 'https://myanimelist.net/login.php' }))).toEqual({ kind: 'signed-out' })
    expect(readWriteAnswer(answer('<html>Not Found</html>', { status: 404 }))).toEqual({ kind: 'error', message: inEnglish('MyAnimeList answered 404') })
  })
})

test('a hover card is its count, a refusal is a pause, and an answer that is no card is an error and never a pause', () => {
  expect(readCard(answer(COWBOY_BEBOP_CARD))).toEqual({ kind: 'data', data: 26 })
  expect(readCard(answer(cardOf('Unknown')))).toEqual({ kind: 'data', data: null })
  expect(readCard(answer('', { status: 429, retryAfter: 30 }))).toEqual({ kind: 'blocked', retryAfter: 30 })
  expect(readCard(answer('<html>Request blocked</html>', { status: 403 }))).toEqual({ kind: 'blocked', retryAfter: null })
  expect(readCard(answer('<html>Request blocked</html>'))).toEqual({ kind: 'blocked', retryAfter: null })
  expect(readCard(answer('<html>no such anime</html>'))).toEqual({ kind: 'error', message: inEnglish('MyAnimeList answered 200 with no card stub could read') })
  expect(readCard(answer(COWBOY_BEBOP_CARD, { status: 500 }))).toEqual({ kind: 'error', message: inEnglish('MyAnimeList answered 500 with no card stub could read') })
})

describe('a score on ten points', () => {
  test('rounds down, never below 1, and 0 or none is no score', () => {
    expect(malScore(85), "AniList's POINT_10 rule, not MAL-Sync's rounding").toBe(8)
    expect(malScore(89)).toBe(8)
    expect(malScore(100)).toBe(10)
    expect(malScore(5)).toBe(1)
    expect(malScore(0)).toBe(0)
    expect(malScore(null)).toBe(0)
    expect(malScore(undefined)).toBe(0)
  })

  // a write sends onScale(score, the tracker's scale): MyAnimeList has to read that back as the same
  // score, for every score a source can hold
  test('every score written to MyAnimeList is the one it reads back', () => {
    const { scoreScale } = malTracker('viewer')
    for (let score = 1; score <= 100; score++) {
      const sent = onScale(score, scoreScale)
      const plan = planWrite(1, undefined, { status: 'COMPLETED', score: sent })
      const step = 'phases' in plan ? plan.phases[0]!.steps[0] : undefined
      const back = listEntryOf('viewer', row({ ...COWBOY_BEBOP, score: step?.kind === 'add' ? step.fields.score : undefined }))
      expect([score, back.score]).toEqual([score, sent])
    }
  })
})

describe('the writes a save takes', () => {
  const hack = row(HACK_SIGN) // COMPLETED, 26 of 26, score 7
  const airGear = row(AIR_GEAR) // DROPPED, 18 of 25, score 6
  const onePiece = row(ONE_PIECE) // WATCHING, 623, no count
  const rewatching = row(COWBOY_BEBOP_REWATCHING) // REWATCHING, 3 of 26, score 10

  test('an edit sends the status and the named fields only', () => {
    expect(planWrite(857, airGear, { progress: 20 })).toEqual({
      phases: [{ steps: [{ kind: 'edit', fields: { anime_id: 857, status: 4, num_watched_episodes: 20 } }], expect: { status: 'DROPPED', progress: 20 } }],
    })
    expect(planWrite(857, airGear, { status: 'WATCHING', score: 85 })).toEqual({
      phases: [{ steps: [{ kind: 'edit', fields: { anime_id: 857, status: 1, score: 8 } }], expect: { status: 'WATCHING', score: 8 } }],
    })
    expect(planWrite(857, airGear, { score: null }), 'a named null clears the score').toMatchObject({ phases: [{ steps: [{ fields: { score: 0 } }] }] })
  })

  test("an add carries all four keys MyAnimeList's own add sends, and needs a status", () => {
    expect(planWrite(9999, undefined, { status: 'PLANNING' })).toEqual({
      phases: [{ steps: [{ kind: 'add', fields: { anime_id: 9999, status: 6, score: 0, num_watched_episodes: 0 } }], expect: { status: 'PLANNING', progress: 0, score: 0 } }],
    })
    expect(planWrite(9999, undefined, { status: 'WATCHING', progress: 2, score: 70 })).toMatchObject({
      phases: [{ steps: [{ kind: 'add', fields: { anime_id: 9999, status: 1, score: 7, num_watched_episodes: 2 } }] }],
    })
    expect(planWrite(9999, undefined, { progress: 2 })).toEqual({ error: inEnglish('Pick a status to add it to MyAnimeList') })
  })

  test('a save that changes nothing sends nothing', () => {
    expect(planWrite(48, hack, { status: 'COMPLETED', progress: 26, score: 75 })).toEqual({ noop: true })
    expect(planWrite(48, hack, {})).toEqual({ noop: true })
    expect(planWrite(48, hack, { score: 80 }), 'the control').toMatchObject({ phases: [{}] })
  })

  // B2: no MyAnimeList client sends is_rewatching to edit.json, so a rewatch starts only on a completed
  // entry, the flag alone first, where MyAnimeList ignoring it changes nothing
  test('a rewatch starts on a completed entry with the flag alone, then the named fields', () => {
    expect(planWrite(48, hack, { status: 'REWATCHING' })).toEqual({
      phases: [{ steps: [{ kind: 'edit', fields: { anime_id: 48, status: 2, is_rewatching: 1 } }], expect: { status: 'REWATCHING' } }],
    })
    expect(planWrite(48, hack, { status: 'REWATCHING', progress: 1 })).toEqual({
      phases: [
        { steps: [{ kind: 'edit', fields: { anime_id: 48, status: 2, is_rewatching: 1 } }], expect: { status: 'REWATCHING' } },
        { steps: [{ kind: 'edit', fields: { anime_id: 48, status: 2, num_watched_episodes: 1 } }], expect: { status: 'REWATCHING', progress: 1 } },
      ],
    })
  })

  test('a rewatch starts nowhere else', () => {
    const refusal = { error: inEnglish('MyAnimeList starts a rewatch on a completed entry: save it as Completed first') }
    expect(planWrite(21, onePiece, { status: 'REWATCHING' }), 'from watching').toEqual(refusal)
    expect(planWrite(269, row(BLEACH), { status: 'REWATCHING' }), 'from paused').toEqual(refusal)
    expect(planWrite(9999, undefined, { status: 'REWATCHING' }), 'not listed').toEqual(refusal)
  })

  test("a rewatch ends as Completed through MyAnimeList's own finish, then the named fields", () => {
    expect(planWrite(1, rewatching, { status: 'COMPLETED', progress: 26 })).toEqual({
      phases: [{
        steps: [{ kind: 'finish-rewatch', animeId: 1 }, { kind: 'edit', fields: { anime_id: 1, status: 2, num_watched_episodes: 26 } }],
        expect: { status: 'COMPLETED', progress: 26 },
      }],
    })
  })

  // B3: leaving a rewatch any other way would leave the flag set under that status
  test('a rewatch does not end as anything else', () => {
    for (const status of ['WATCHING', 'PAUSED', 'DROPPED', 'PLANNING'] as const) {
      expect(planWrite(1, rewatching, { status })).toEqual({ error: inEnglish('MyAnimeList ends a rewatch as Completed: save it as Completed, or change it on myanimelist.net') })
    }
  })

  test('an edit of a rewatch keeps it one, leaving the flag out as the list page does', () => {
    expect(planWrite(1, rewatching, { progress: 4 })).toEqual({
      phases: [{ steps: [{ kind: 'edit', fields: { anime_id: 1, status: 2, num_watched_episodes: 4 } }], expect: { status: 'REWATCHING', progress: 4 } }],
    })
  })

  test('a flag left under another status refuses Completed and a rewatch, and allows the rest', () => {
    const stray = row({ ...BLEACH, is_rewatching: 1 })
    expect(planWrite(269, stray, { status: 'COMPLETED' })).toEqual({ error: inEnglish('MyAnimeList keeps a rewatch flag on this entry: change it on myanimelist.net') })
    expect(planWrite(269, stray, { status: 'REWATCHING' })).toMatchObject({ error: inEnglish(expect.stringContaining('rewatch flag')) })
    expect(planWrite(269, stray, { status: 'WATCHING' })).toMatchObject({ phases: [{ steps: [{ fields: { status: 1 } }] }] })
  })

  test("progress past MyAnimeList's own count is refused, and a count it does not know refuses nothing", () => {
    expect(planWrite(857, airGear, { progress: 26 })).toEqual({ error: inEnglish('MyAnimeList counts 25 episodes for this anime') })
    expect(planWrite(857, { ...airGear, episodes: 1 }, { progress: 2 })).toEqual({ error: inEnglish('MyAnimeList counts 1 episode for this anime') })
    expect(planWrite(21, onePiece, { progress: 1200 })).toMatchObject({ phases: [{}] })
  })

  test('dates and the rewatch count are refused, a null one too, and nothing is half written', () => {
    const refusal = { error: inEnglish('MyAnimeList takes status, progress and score from stub') }
    expect(planWrite(857, airGear, { progress: 20, startedAt: { year: 2026, month: 9, day: 1 } })).toEqual(refusal)
    expect(planWrite(857, airGear, { progress: 20, completedAt: null })).toEqual(refusal)
    expect(planWrite(857, airGear, { rewatchCount: 0 })).toEqual(refusal)
  })

  test('a progress or a score that is not a whole number is refused', () => {
    expect(planWrite(857, airGear, { progress: 1.5 })).toMatchObject({ error: inEnglish(expect.stringContaining('whole number')) })
    expect(planWrite(857, airGear, { score: 101 })).toMatchObject({ error: inEnglish(expect.stringContaining('0 to 100')) })
  })
})

describe('whether the list shows a save', () => {
  const before = row(HACK_SIGN)
  const at = (changes: Partial<MalListRow>): MalListRow => ({ ...before, ...changes })

  test('matching what was asked is no mismatch', () => {
    expect(mismatchOf({ status: 'COMPLETED', score: 8 }, at({ score: 8 }), before)).toBeUndefined()
  })

  test('says what MyAnimeList shows instead', () => {
    expect(mismatchOf({ status: 'WATCHING', progress: 3 }, at({ status: 3, progress: 2 }), before)).toEqual(inEnglish('MyAnimeList shows it as Paused, 2 episodes'))
    expect(mismatchOf({ status: 'COMPLETED', progress: 3 }, at({ progress: 1 }), before), 'one in the singular').toEqual(inEnglish('MyAnimeList shows 1 episode'))
    expect(mismatchOf({ status: 'COMPLETED', score: 8 }, at({ score: 0, progress: 25 }), before)).toEqual(inEnglish('MyAnimeList shows no score'))
    expect(mismatchOf({ status: 'WATCHING', progress: 3, score: 8 }, at({ status: 99, progress: 2, score: 7 }), before))
      .toEqual(inEnglish('MyAnimeList shows it as a status stub does not know, 2 episodes, a score of 7 / 10'))
  })

  test('an entry just as it was, or none at all, does not show the save yet', () => {
    expect(mismatchOf({ status: 'COMPLETED', score: 8 }, before, before)).toEqual(inEnglish("MyAnimeList's list does not show the save yet"))
    expect(showsNoChange(before, before)).toBe(true)
    expect(mismatchOf({ status: 'PLANNING' }, undefined, undefined)).toEqual(inEnglish("MyAnimeList's list does not show this entry after the save"))
    expect(showsNoChange(undefined, undefined)).toBe(true)
    expect(showsNoChange(at({ score: 8 }), before), 'the control').toBe(false)
  })

  test('a rewatch start MyAnimeList ignored says so', () => {
    expect(mismatchOf({ status: 'REWATCHING' }, before, before)).toEqual(inEnglish('MyAnimeList kept it as Completed, so the rewatch did not start'))
  })
})

describe('the rows the tracker holds', () => {
  const held = replaceLists(undefined, [7], ROWS.map(row))

  test('a whole read holds every row, and the newest updated_at', () => {
    expect([...held.rows.keys()]).toEqual([1, 21, 48, 2167, 269, 857, 9776])
    expect(held.watermark).toBe(1618868682)
  })

  test('rows read afresh replace their own and raise the watermark', () => {
    const next = upsertRows(held, [{ ...row(BLEACH), status: 2, updatedAt: 1790000000 }])
    expect(next.rows.get(269)!.status).toBe(2)
    expect(next.rows.size).toBe(7)
    expect(next.watermark).toBe(1790000000)
    expect(held.rows.get(269)!.status, 'the rows held before are left as they were').toBe(3)
  })

  test("a list read whole drops that list's rows it no longer serves, and no other list's", () => {
    const completed = replaceLists(held, [2], [row(COWBOY_BEBOP), row(HACK_SIGN)])
    expect(completed.rows.has(2167), 'Clannad left the completed list').toBe(false)
    expect(completed.rows.has(269), 'Bleach is paused, not read').toBe(true)
    expect(completed.rows.size).toBe(6)
  })

  test('a rewatch is dropped only once both lists that may serve it were read', () => {
    const withRewatch = upsertRows(held, [row(COWBOY_BEBOP_REWATCHING)])
    expect(replaceLists(withRewatch, [2], [row(HACK_SIGN), row(CLANNAD)]).rows.has(1)).toBe(true)
    expect(replaceLists(withRewatch, [1, 2], [row(HACK_SIGN), row(CLANNAD), row(ONE_PIECE)]).rows.has(1)).toBe(false)
  })

  test('the recorded A-Channel with no dates reads like any row', () => {
    expect(row(A_CHANNEL)).toMatchObject({ animeId: 9776, status: 6, progress: 0, episodes: 12 })
  })
})

// a row of the viewer's manga list, and the writes a save takes on it
describe('a manga', () => {
  const monster = rowOf(MONSTER, 'BOOK')! // COMPLETED, 162 of 162 chapters, 18 of 18 volumes, score 9
  const berserk = rowOf(BERSERK, 'BOOK')! // WATCHING, 380 chapters and 42 volumes, counts not known yet
  const rereading = rowOf(MONSTER_REREADING, 'BOOK')! // REWATCHING, 3 of 162

  // Mutation: read a manga row under the anime keys, and no row of the reading list reads at all.
  test("reads under the manga list's keys: its chapters, its volumes and its reread flag", () => {
    expect(monster).toMatchObject({
      medium: 'BOOK', animeId: 1, status: 2, score: 9, progress: 162, episodes: 162, volumes: 18, volumeCount: 18, title: 'Monster',
      url: 'https://myanimelist.net/manga/1/Monster', cover: MONSTER.manga_image_path, airing: 2, mediaType: 'Manga',
    })
    expect(berserk, 'a count of 0 is one MyAnimeList does not know yet').toMatchObject({ episodes: null, volumes: 42, volumeCount: null })
    expect(statusOf(rereading)).toBe('REWATCHING')
    expect(readListPage(answer(JSON.stringify(MANGA_ROWS)), 'BOOK')).toEqual({ kind: 'data', data: [monster, berserk] })
    expect(rowOf(MONSTER), 'the control: read as an anime row, it names no anime').toBeUndefined()
    expect(row(COWBOY_BEBOP), 'an anime row holds no medium and no volumes, as before books').not.toHaveProperty('medium')
    expect(row(COWBOY_BEBOP)).not.toHaveProperty('volumes')
  })

  // Mutation: key a manga's entry as an anime's, and Monster's entry and Cowboy Bebop's are one cache entity.
  test('as a stub entry under its own _id and its malmanga id, never those of the anime of the same number', () => {
    expect(listEntryOf('viewer', monster)).toEqual({
      _id: 'mal:viewer:manga:1',
      tracker: 'mal',
      mediaUri: 'malmanga:1',
      status: 'COMPLETED',
      progress: 162,
      score: 90,
      startedAt: null,
      completedAt: null,
      rewatchCount: null,
      updatedAt: new Date(1600000000 * 1_000).toISOString(),
      url: 'https://myanimelist.net/manga/1/Monster',
      title: 'Monster',
      cover: MONSTER.manga_image_path,
      episodeCount: 162,
      progressVolumes: 18,
    })
    expect(listEntryOf('viewer', row(COWBOY_BEBOP)), 'the control: anime 1').toMatchObject({ _id: 'mal:viewer:1', mediaUri: 'mal:1' })
    expect(listItemOf('viewer', berserk)).toEqual({
      entry: expect.objectContaining({ _id: 'mal:viewer:manga:2', mediaUri: 'malmanga:2', progressVolumes: 42 }),
      episodeCount: null,
      mediaStatus: 'RELEASING',
      type: 'MANGA',
      nextAiringEpisode: null,
      countryOfOrigin: null,
      volumeCount: null,
    })
    expect(listItemOf('viewer', monster).volumeCount, 'the volumes it counts, which stop a list\'s + at the last').toBe(18)
  })

  // My list reads a Korean or Chinese comic as a webtoon, as its page does
  test('a manhwa or a manhua names its country, a manga none, and an anime\'s item has no country at all', () => {
    expect(['Manhwa', 'Manhua', 'Manga'].map(type => listItemOf('viewer', { ...berserk, mediaType: type }))).toMatchObject([
      { type: 'MANGA', countryOfOrigin: 'KR' }, { type: 'MANGA', countryOfOrigin: 'CN' }, { type: 'MANGA', countryOfOrigin: null },
    ])
    expect(listItemOf('viewer', row(COWBOY_BEBOP))).not.toHaveProperty('countryOfOrigin')
  })

  // Mutation: fill every key as MyAnimeList's updateMangaEntry does, or name the fields the anime's way.
  test('a chapter edit sends the manga id, the status and the chapters alone, and a volume edit the volumes alone', () => {
    expect(planWrite(2, berserk, { progress: 381 }, 'BOOK')).toEqual({
      phases: [{ steps: [{ kind: 'edit', fields: { manga_id: 2, status: 1, num_read_chapters: 381 }, medium: 'BOOK' }], expect: { status: 'WATCHING', progress: 381 } }],
    })
    expect(planWrite(2, berserk, { progressVolumes: 43 }, 'BOOK')).toEqual({
      phases: [{ steps: [{ kind: 'edit', fields: { manga_id: 2, status: 1, num_read_volumes: 43 }, medium: 'BOOK' }], expect: { status: 'WATCHING', volumes: 43 } }],
    })
    expect(planWrite(2, berserk, { progressVolumes: 42 }, 'BOOK'), 'the volumes it holds already').toEqual({ noop: true })
  })

  // Mutation: send the volumes as named, and stub writes past MyAnimeList's count, which its own list page never does.
  test("volumes past MyAnimeList's count are clamped to it, and chapters past it are refused in a manga's words", () => {
    const reading = { ...monster, status: 1, progress: 100, volumes: 10 }
    expect(planWrite(1, reading, { progressVolumes: 25 }, 'BOOK')).toMatchObject({ phases: [{ steps: [{ fields: { num_read_volumes: 18 } }] }] })
    expect(planWrite(1, reading, { progress: 163 }, 'BOOK')).toEqual({ error: inEnglish('MyAnimeList counts 162 chapters for this manga') })
    expect(planWrite(2, berserk, { progressVolumes: 99 }, 'BOOK'), 'a count it does not know clamps nothing').toMatchObject({ phases: [{ steps: [{ fields: { num_read_volumes: 99 } }] }] })
    expect(planWrite(1, reading, { progressVolumes: 1.5 }, 'BOOK')).toMatchObject({ error: inEnglish(expect.stringContaining('whole number')) })
  })

  test("an add carries all five keys MyAnimeList's own addMangaEntry sends", () => {
    expect(planWrite(3, undefined, { status: 'PLANNING' }, 'BOOK')).toEqual({
      phases: [{
        steps: [{ kind: 'add', fields: { manga_id: 3, status: 6, score: 0, num_read_chapters: 0, num_read_volumes: 0 }, medium: 'BOOK' }],
        expect: { status: 'PLANNING', progress: 0, score: 0 },
      }],
    })
  })

  // Mutation: leave the medium off the finish, and a finished reread is posted as the rewatch of the anime of the
  // same number.
  test('a reread starts with its own flag alone, and ends through the finish of a reread', () => {
    expect(planWrite(1, monster, { status: 'REWATCHING' }, 'BOOK')).toEqual({
      phases: [{ steps: [{ kind: 'edit', fields: { manga_id: 1, status: 2, is_rereading: 1 }, medium: 'BOOK' }], expect: { status: 'REWATCHING' } }],
    })
    expect(planWrite(1, rereading, { status: 'COMPLETED', progress: 162 }, 'BOOK')).toEqual({
      phases: [{
        steps: [{ kind: 'finish-rewatch', animeId: 1, medium: 'BOOK' }, { kind: 'edit', fields: { manga_id: 1, status: 2, num_read_chapters: 162 }, medium: 'BOOK' }],
        expect: { status: 'COMPLETED', progress: 162 },
      }],
    })
  })

  test("what the list shows apart from a save is said in a reader's words", () => {
    expect(mismatchOf({ status: 'WATCHING', progress: 3 }, { ...berserk, status: 6, progress: 1 }, berserk)).toEqual(inEnglish('MyAnimeList shows it as Plan to read, 1 chapter'))
    expect(mismatchOf({ status: 'COMPLETED', progress: 3 }, { ...row(HACK_SIGN), progress: 1 }, row(HACK_SIGN)), 'the control').toEqual(inEnglish('MyAnimeList shows 1 episode'))
  })

  // Mutation: send volumes for every medium, and a video save gains a key no anime write ever had.
  test('the control: an anime save naming volumes sends exactly what it sent before books', () => {
    const airGear = row(AIR_GEAR)
    expect(planWrite(857, airGear, { progress: 20, progressVolumes: 3 })).toEqual(planWrite(857, airGear, { progress: 20 }))
    expect(planWrite(857, airGear, { progressVolumes: 3 }), 'and a volume alone changes nothing').toEqual({ noop: true })
  })

  // Mutation: read a manga's publishing status off the anime table, and a manga on hiatus shows no status.
  test("a manga's own publishing statuses: not yet published and on hiatus beside publishing and finished", () => {
    const page = readListPage(answer(JSON.stringify([
      { ...BERSERK, manga_id: 3, manga_title: 'Not yet', manga_publishing_status: 3 },
      { ...BERSERK, manga_id: 4, manga_title: 'Paused', manga_publishing_status: 4 },
      ...MANGA_ROWS,
    ])), 'BOOK')
    if (page.kind !== 'data') throw new Error(page.kind)
    expect(page.data.map(manga => [manga.animeId, listItemOf('viewer', manga).mediaStatus])).toEqual([
      [3, 'NOT_YET_RELEASED'], [4, 'HIATUS'], [1, 'FINISHED'], [2, 'RELEASING'],
    ])
    expect(listItemOf('viewer', row({ ...COWBOY_BEBOP, anime_airing_status: 4 })).mediaStatus, 'the control: an anime holds no such status').toBeNull()
  })

  // Mutation: carry no volumes in what a save expects, and a volume edit MyAnimeList dropped reads as saved.
  test('what a save expects carries the volumes it named, and other volumes on the list are a save it does not show yet', () => {
    const plan = planWrite(1, { ...monster, status: 1, progress: 100, volumes: 10 }, { progress: 101, progressVolumes: 25 }, 'BOOK')
    expect(plan).toMatchObject({ phases: [{ expect: { status: 'WATCHING', progress: 101, volumes: 18 } }] })
    expect(planWrite(3, undefined, { status: 'PLANNING', progressVolumes: 2 }, 'BOOK')).toMatchObject({ phases: [{ expect: { volumes: 2 } }] })
    const chapters = planWrite(2, berserk, { progress: 381 }, 'BOOK')
    expect('phases' in chapters && chapters.phases[0]!.expect, 'none named, none expected').toEqual({ status: 'WATCHING', progress: 381 })

    expect(mismatchOf({ status: 'WATCHING', volumes: 43 }, berserk, berserk)).toEqual(inEnglish("MyAnimeList's list does not show the save yet"))
    expect(mismatchOf({ status: 'WATCHING', volumes: 43 }, { ...berserk, volumes: 43 }, berserk), 'the control').toBeUndefined()
    expect(mismatchOf({ status: 'WATCHING' }, { ...berserk, volumes: 43 }, berserk), 'no volumes asked').toBeUndefined()
  })

  // Mutation: leave the volumes out of what counts as a change, and a volume edit the list shows is looked at again
  // as if nothing had moved.
  test('other volumes alone are a change on the list', () => {
    expect(showsNoChange({ ...berserk, volumes: 43 }, berserk)).toBe(false)
    expect(showsNoChange({ ...berserk }, berserk), 'the control').toBe(true)
  })

  // Mutation: give a book the video words, and a reader is told about a rewatch.
  test("a book's refusals speak of a reread, and an anime's still of a rewatch", () => {
    const reading = { ...monster, status: 1, progress: 100 }
    expect(planWrite(1, reading, { status: 'REWATCHING' }, 'BOOK')).toEqual({ error: inEnglish('MyAnimeList starts a reread on a completed entry: save it as Completed first') })
    expect(planWrite(3, undefined, { status: 'REWATCHING' }, 'BOOK')).toEqual({ error: inEnglish('MyAnimeList starts a reread on a completed entry: save it as Completed first') })
    expect(planWrite(1, { ...reading, rewatching: true }, { status: 'COMPLETED' }, 'BOOK')).toEqual({ error: inEnglish('MyAnimeList keeps a reread flag on this entry: change it on myanimelist.net') })
    expect(planWrite(1, rereading, { status: 'WATCHING' }, 'BOOK')).toEqual({ error: inEnglish('MyAnimeList ends a reread as Completed: save it as Completed, or change it on myanimelist.net') })
    expect(mismatchOf({ status: 'REWATCHING' }, monster, monster)).toEqual(inEnglish('MyAnimeList kept it as Completed, so the reread did not start'))

    const watching = row(ONE_PIECE)
    expect(planWrite(21, watching, { status: 'REWATCHING' })).toEqual({ error: inEnglish('MyAnimeList starts a rewatch on a completed entry: save it as Completed first') })
    expect(planWrite(9999, undefined, { status: 'REWATCHING' }, 'VIDEO')).toEqual({ error: inEnglish('MyAnimeList starts a rewatch on a completed entry: save it as Completed first') })
    expect(planWrite(21, { ...watching, rewatching: true }, { status: 'COMPLETED' })).toEqual({ error: inEnglish('MyAnimeList keeps a rewatch flag on this entry: change it on myanimelist.net') })
    expect(planWrite(1, row(COWBOY_BEBOP_REWATCHING), { status: 'WATCHING' })).toEqual({ error: inEnglish('MyAnimeList ends a rewatch as Completed: save it as Completed, or change it on myanimelist.net') })
    expect(mismatchOf({ status: 'REWATCHING' }, row(HACK_SIGN), row(HACK_SIGN))).toEqual(inEnglish('MyAnimeList kept it as Completed, so the rewatch did not start'))
  })
})
