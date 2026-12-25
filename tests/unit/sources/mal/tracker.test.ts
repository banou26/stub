// The MyAnimeList tracker served the way every provider is, over a fake session on a hand-made
// MyAnimeList (./fake-mal.ts) holding the recorded list rows, and asked the questions the app asks it.
import { afterEach, describe, expect, test, vi } from 'vite-plus/test'

import type { CatalogLookup } from '../../../../src/tracking/identity'

import { BLOCKED_PAUSE_MS, WRITE_GAP_MS } from '../../../../src/sources/mal/pacing'
import { CONFIRM_RETRY_MS, FULL_TTL_MS, INDEX_TTL_MS, malTrackerResolvers } from '../../../../src/sources/mal/tracker-resolvers'
import { RETRY_MS } from '../../../../src/tracking/collect'
import { DELETE_LIST_ENTRY_DOCUMENT, LISTS_DOCUMENT, SAVE_LIST_ENTRY_DOCUMENT, TRACKING_DOCUMENT } from '../../../../src/worker/tracking-document'
import { providerServer, subscribe, yogaClient } from '../../worker/yoga-client'
import { answerOf, fakeMal, type FakeMalOptions, type RawMangaRow, type RawRow } from './fake-mal'
import { AIR_GEAR, BERSERK, COWBOY_BEBOP, COWBOY_BEBOP_REWATCHING, ERRORS_400, MANGA_ROWS, MONSTER_REREADING, ROWS } from './list-fixtures'
import { inEnglish } from '../../in-english'

const CATALOGUE = [
  { mal: 1, anilist: 1, kitsu: 1, anidb: 23 },
  { mal: 48, anilist: 48, kitsu: 60, anidb: 1301 },
  { mal: 21, anilist: 21, kitsu: 12, anidb: 69 },
  { mal: 857, anilist: 857, kitsu: 1452, anidb: 4051 },
]
const catalog: CatalogLookup = { lookup: (origin, id) => CATALOGUE.find(row => row[origin] === id) }

const BEBOP = 'ag:(anilist:1)'
const HACK = 'ag:(mal:48)'
const AIR = 'ag:(mal:857)'
const UNLISTED = 'ag:(mal:9999)'

const setup = (options: FakeMalOptions = {}, catalogue = async () => catalog) => {
  let at = 1_790_000_000_000
  const waits: number[] = []
  let gate: Promise<void> | undefined
  const mal = fakeMal(options)
  const sites: string[] = []
  const resolvers = malTrackerResolvers({
    now: () => at,
    wait: async ms => {
      waits.push(ms)
      const held = gate
      gate = undefined
      await held
      at += ms
    },
  })
  const target = providerServer('mal', resolvers, { catalog: catalogue, session: (site: string) => { sites.push(site); return mal.session } })
  return {
    ...mal,
    target,
    waits,
    sites,
    advance: (ms: number) => { at += ms },
    /** The next wait ends only once the function handed back is called. */
    holdNextWait: () => {
      let release!: () => void
      gate = new Promise<void>(resolve => { release = resolve })
      return () => release()
    },
  }
}

type Target = ReturnType<typeof setup>['target']

const live: { close: () => void }[] = []
afterEach(() => { while (live.length) live.pop()!.close() })

const watch = (target: Target, uri: string) => {
  const subscription = subscribe(target, TRACKING_DOCUMENT, { input: { uri } })
  live.push(subscription)
  return subscription
}

const answerOfResult = (result: any) => result.data.tracking.answers[0]
const first = async (target: Target, uri: string) => answerOfResult(await watch(target, uri).next())

const save = async (target: Target, uri: string, entry: Record<string, unknown>) =>
  (await yogaClient(target).mutation(SAVE_LIST_ENTRY_DOCUMENT, { input: { uri, trackers: ['mal'], entry } }).toPromise()).data.saveListEntry[0]

const remove = async (target: Target, uri: string) =>
  (await yogaClient(target).mutation(DELETE_LIST_ENTRY_DOCUMENT, { input: { uri, trackers: ['mal'] } }).toPromise()).data.deleteListEntry[0]

const READ_ALL = ['whoami', 'list 7/1@0', 'list 7/1@7']

// 301 fillers beside the recorded rows: a list over one page, older than every recorded row
const LONG_LIST: RawRow[] = [
  ...ROWS,
  ...Array.from({ length: 301 }, (_, n) => ({ ...AIR_GEAR, anime_id: 100_000 + n, anime_title: `Filler ${String(n).padStart(3, '0')}`, updated_at: 1_000_000_000 + n })),
]

describe('what the MyAnimeList tracker answers', () => {
  test("LISTED with the viewer's own entry, their account, ten points and what a save does", async () => {
    const { target, sites } = setup()
    expect(await first(target, BEBOP)).toMatchObject({
      state: 'LISTED',
      tracker: { id: 'mal', name: 'MyAnimeList', signedIn: true, account: 'viewer', canWrite: true, scoreScale: 'POINT_10' },
      entry: { _id: 'mal:viewer:1', mediaUri: 'mal:1', status: 'COMPLETED', progress: 26, score: 100, episodeCount: 26, url: 'https://myanimelist.net/anime/1/Cowboy_Bebop' },
    })
    expect(new Set(sites)).toEqual(new Set(['mal']))
  })

  test('NOT_LISTED when the list has no entry for it', async () => {
    const { target } = setup()
    expect(await first(target, UNLISTED)).toMatchObject({ state: 'NOT_LISTED', entry: null, tracker: { signedIn: true, account: 'viewer' } })
  })

  test('SIGNED_OUT when MyAnimeList names nobody, and no list is asked', async () => {
    const { target, log } = setup({ user: null })
    expect(await first(target, BEBOP)).toMatchObject({ state: 'SIGNED_OUT', tracker: { signedIn: false, canWrite: false, account: null } })
    expect(log).toEqual(['whoami'])
  })

  test('SIGNED_OUT when the viewer never connected MyAnimeList here', async () => {
    const { target, state } = setup()
    state.connected = false
    expect((await first(target, BEBOP)).state).toBe('SIGNED_OUT')
  })

  test('finds the MyAnimeList entry of a media known by its AniList id alone', async () => {
    const { target } = setup()
    expect(await first(target, 'ag:(anilist:48)')).toMatchObject({ state: 'LISTED', entry: { mediaUri: 'mal:48', title: '.hack//Sign' } })
  })

  test('AMBIGUOUS with both ids when the media names two MyAnimeList ids, and asks and writes nothing', async () => {
    const { target, log } = setup()
    const uri = 'ag:(mal:1,mal:48)'
    expect(await first(target, uri)).toMatchObject({ state: 'AMBIGUOUS', candidates: ['mal:1', 'mal:48'] })
    expect(await save(target, uri, { progress: 1 })).toMatchObject({ outcome: 'REFUSED', error: inEnglish(expect.stringContaining('mal:1 and mal:48')) })
    expect(log).toEqual([])
  })

  // a cluster that welded one run's AniList id to another run's MyAnimeList id, which stub's own tracker
  // answers AMBIGUOUS: keyed on the MyAnimeList id, a save would land on the other run's entry
  test("AMBIGUOUS where stub's own tracker is, and asks and writes nothing", async () => {
    const { target, log } = setup()
    const uri = 'ag:(anilist:1,mal:48,cr:GG5H5XQX4)'
    expect(await first(target, uri)).toMatchObject({ state: 'AMBIGUOUS', candidates: ['anilist:1', 'mal:48'] })
    expect(await save(target, uri, { progress: 5 })).toMatchObject({ outcome: 'REFUSED' })
    expect(await remove(target, uri)).toMatchObject({ outcome: 'REFUSED' })
    expect(log).toEqual([])
  })

  test('the control: a MyAnimeList id beside an AniList id of the same run reads and writes', async () => {
    const { target, log } = setup()
    const uri = 'ag:(anilist:48,mal:48,cr:GG5H5XQX4)'
    expect((await first(target, uri)).state).toBe('LISTED')
    expect(await save(target, uri, { score: 80 })).toMatchObject({ outcome: 'SAVED' })
    expect(log).toContain('write edit')
  })

  test('NO_ID for a media no MyAnimeList id reaches', async () => {
    const { target, log } = setup()
    expect((await first(target, 'ag:(cr:GG5H5XQX4)')).state).toBe('NO_ID')
    expect(log).toEqual([])
  })

  test('NO_ID for a media that names no catalogue id, without waiting on the catalogue', async () => {
    const { target } = setup({}, () => new Promise<CatalogLookup>(() => {}))
    expect((await watch(target, 'ag:(jw:1)').next(1_000)).data.tracking.answers[0].state).toBe('NO_ID')
  })
})

describe('what reading the list costs', () => {
  test('two media opened in a row cost one read of the list, whole, and one it does not list its card', async () => {
    const { target, log } = setup()
    await first(target, BEBOP)
    await first(target, HACK)
    await first(target, UNLISTED)
    await vi.waitFor(() => expect(log).toContain('anime 9999'))
    expect(log).toEqual([...READ_ALL, 'anime 9999'])
  })

  test('the list is read again once INDEX_TTL_MS has passed, and after a sign in', async () => {
    const { target, log, advance, changed } = setup()
    const tracking = watch(target, BEBOP)
    await tracking.next()

    advance(INDEX_TTL_MS)
    await first(target, HACK)
    expect(log).toEqual([...READ_ALL, ...READ_ALL])

    changed()
    await tracking.next()
    expect(log).toEqual([...READ_ALL, ...READ_ALL, ...READ_ALL])
  })

  test('a signed-out answer is kept too, until INDEX_TTL_MS or a sign in', async () => {
    const { target, log, state, changed } = setup({ user: null })
    const tracking = watch(target, BEBOP)
    expect(answerOfResult(await tracking.next()).state).toBe('SIGNED_OUT')
    expect((await first(target, HACK)).state).toBe('SIGNED_OUT')
    expect(log).toEqual(['whoami'])

    state.user = 'viewer'
    changed()
    expect(answerOfResult(await tracking.next())).toMatchObject({ state: 'LISTED', tracker: { account: 'viewer' } })
    expect(log).toEqual(['whoami', ...READ_ALL])
  })

  test("pages the way MyAnimeList's list page does, by the rows each page held, to an empty one", async () => {
    const { target, log } = setup({ pageSize: 3 })
    expect((await first(target, AIR)).state, 'the sixth row by title').toBe('LISTED')
    expect(log).toEqual(['whoami', 'list 7/1@0', 'list 7/1@3', 'list 7/1@6', 'list 7/1@7'])
  })

  test('stops on a page that adds nothing new, where MyAnimeList ignored the offset', async () => {
    const { target, log } = setup({ pageSize: 3, ignoresOffset: true })
    expect((await first(target, BEBOP)).state, 'past the first page').toBe('NOT_LISTED')
    await vi.waitFor(() => expect(log).toContain('anime 1'))
    expect(log).toEqual(['whoami', 'list 7/1@0', 'list 7/1@3', 'anime 1'])
  })

  test('a list over one page is brought up to date by its recent page, and read whole after FULL_TTL_MS', async () => {
    const { target, log, advance, row, state } = setup({ rows: LONG_LIST })
    await first(target, BEBOP)
    const whole = ['whoami', 'list 7/1@0', 'list 7/1@300', 'list 7/1@308']
    expect(log).toEqual(whole)

    // changed on myanimelist.net meanwhile
    Object.assign(row(48)!, { score: 9, updated_at: ++state.clock })
    advance(INDEX_TTL_MS)
    expect(await first(target, HACK)).toMatchObject({ entry: { score: 90 } })
    expect(log).toEqual([...whole, 'whoami', 'list 7/5@0'])

    advance(FULL_TTL_MS)
    await first(target, HACK)
    expect(log).toEqual([...whole, 'whoami', 'list 7/5@0', ...whole])
  })

  test('the recent page is not enough when every row on it is newer than the list held', async () => {
    const { target, log, advance, state } = setup({ rows: LONG_LIST })
    await first(target, BEBOP)
    for (const raw of state.rows.values()) raw.updated_at = ++state.clock
    advance(INDEX_TTL_MS)
    await first(target, BEBOP)
    expect(log.slice(4)).toEqual(['whoami', 'list 7/5@0', 'list 7/1@0', 'list 7/1@300', 'list 7/1@308'])
  })

  test('a read the session changed under is never kept, and is made again', async () => {
    const { target, row, holdNext, changed, log } = setup()
    const release = holdNext('list')
    const tracking = watch(target, HACK)
    await vi.waitFor(() => expect(log).toContain('list 7/1@0'))

    // a sign in lands while the first page is on its way, holding what the list was before it
    row(48)!.score = 9
    changed()
    release()

    expect(answerOfResult(await tracking.next())).toMatchObject({ state: 'LISTED', entry: { score: 90 } })
    // the first read runs to its end, and is dropped
    expect(log).toEqual([...READ_ALL, ...READ_ALL])
  })
})

describe("MyAnimeList's episode count", () => {
  test('a listed entry answers with its own', async () => {
    const { target } = setup()
    expect(await first(target, BEBOP)).toMatchObject({ state: 'LISTED', episodeCount: 26, entry: { episodeCount: 26 } })
  })

  test('an anime the list does not hold is answered at once, then with the count its card shows, asked once', async () => {
    const { target, log } = setup({ episodes: { 9999: 24 } })
    const tracking = watch(target, UNLISTED)
    expect(answerOfResult(await tracking.next())).toMatchObject({ state: 'NOT_LISTED', episodeCount: null })
    expect(answerOfResult(await tracking.next())).toMatchObject({ state: 'NOT_LISTED', episodeCount: 24 })

    expect(await first(target, UNLISTED), 'known from the first answer on').toMatchObject({ episodeCount: 24 })
    expect(log.filter(line => line.startsWith('anime'))).toEqual(['anime 9999'])
  })

  test('a card that could not be read leaves the count unknown, and is asked again the next time', async () => {
    const { target, log, script } = setup({ episodes: { 9999: 24 } })
    let failed = false
    script.anime = () => failed ? undefined : (failed = true, answerOf('', { status: 500 }))
    expect(await first(target, UNLISTED)).toMatchObject({ episodeCount: null })
    await vi.waitFor(() => expect(log).toContain('anime 9999'))

    const tracking = watch(target, UNLISTED)
    expect(answerOfResult(await tracking.next())).toMatchObject({ episodeCount: null })
    expect(answerOfResult(await tracking.next())).toMatchObject({ episodeCount: 24 })
    expect(log.filter(line => line.startsWith('anime'))).toEqual(['anime 9999', 'anime 9999'])
  })

  test('a card MyAnimeList refused pauses the tracker, as any refusal does', async () => {
    const { target, script } = setup()
    script.anime = () => answerOf('', { status: 429, retryAfter: 60 })
    await first(target, UNLISTED)
    await vi.waitFor(async () => expect((await first(target, HACK)).state).toBe('PAUSED'))
  })
})

describe('what the MyAnimeList tracker writes', () => {
  test('a save goes as edit.json, is read back from the recent page, and the open answer updates with no read of its own', async () => {
    const { target, log, writes } = setup()
    const tracking = watch(target, HACK)
    await tracking.next()

    expect(await save(target, HACK, { status: 'COMPLETED', progress: 26, score: 85 })).toMatchObject({
      tracker: 'mal', outcome: 'SAVED', error: null, entry: { status: 'COMPLETED', score: 80 },
    })
    expect(writes()).toEqual([{ user: 'viewer', steps: [{ kind: 'edit', fields: { anime_id: 48, status: 2, num_watched_episodes: 26, score: 8 } }], options: { once: true } }])
    expect(answerOfResult(await tracking.next())).toMatchObject({ entry: { score: 80 } })
    expect(log).toEqual([...READ_ALL, 'write edit', 'list 7/5@0'])
  })

  test('a save of something not listed goes as add.json', async () => {
    const { target, row, writes } = setup()
    expect(await save(target, UNLISTED, { status: 'PLANNING' })).toMatchObject({ outcome: 'SAVED', entry: { status: 'PLANNING', mediaUri: 'mal:9999' } })
    expect(writes()[0]!.steps).toEqual([{ kind: 'add', fields: { anime_id: 9999, status: 6, score: 0, num_watched_episodes: 0 } }])
    expect(row(9999)).toMatchObject({ status: 6 })
  })

  test('a save that changes nothing sends nothing', async () => {
    const { target, log } = setup()
    expect(await save(target, HACK, { status: 'COMPLETED', score: 75 })).toMatchObject({ outcome: 'SAVED', entry: { score: 70 } })
    expect(log).toEqual(READ_ALL)
  })

  test.each(['save', 'remove'])('a %s cannot follow a change of viewer while identifying the account', async action => {
    const { target, state, log, changed, holdNext } = setup()
    const release = holdNext('whoami')
    const result = action === 'save' ? save(target, HACK, { score: 90 }) : remove(target, HACK)
    await vi.waitFor(() => expect(log).toContain('whoami'))
    state.user = 'second'
    changed()
    release()
    expect(await result).toMatchObject({ outcome: 'REFUSED', entry: null })
    expect(log.some(line => line.startsWith('write'))).toBe(false)
    expect((await first(target, HACK)).tracker.account).toBe('second')
  })

  test('a save while signed out is refused, saying so, and nothing is written', async () => {
    const { target, log } = setup({ user: null })
    expect(await save(target, HACK, { progress: 1 })).toMatchObject({ outcome: 'REFUSED', error: inEnglish('Sign in to MyAnimeList to save to it') })
    expect(log).toEqual(['whoami'])
  })

  test('a date is refused, and nothing is written', async () => {
    const { target, writes } = setup()
    expect(await save(target, HACK, { progress: 3, startedAt: { year: 2026 } })).toMatchObject({ outcome: 'REFUSED', error: inEnglish('MyAnimeList takes status, progress and score from stub') })
    expect(writes()).toEqual([])
  })

  test('a list older than FRESH_FOR_WRITE_MS is brought up to date before a save is planned on it', async () => {
    const { target, log, advance } = setup({ rows: LONG_LIST })
    await first(target, HACK)
    advance(61_000)
    await save(target, HACK, { score: 90 })
    expect(log.slice(4)).toEqual(['whoami', 'list 7/5@0', 'write edit', 'list 7/5@0'])
  })

  test('a mismatch says what MyAnimeList shows, and still wakes the open answer with it', async () => {
    const { target } = setup({ ignoresScore: true })
    const tracking = watch(target, HACK)
    await tracking.next()

    expect(await save(target, HACK, { progress: 25, score: 90 })).toMatchObject({ outcome: 'FAILED', error: inEnglish('MyAnimeList shows a score of 7 / 10') })
    expect(answerOfResult(await tracking.next())).toMatchObject({ entry: { progress: 25, score: 70 } })
  })

  test('a save the list shows nothing of is looked at once more before it is called failed', async () => {
    const { target, log, waits, script } = setup()
    // MyAnimeList answers the edit and changes nothing
    script.write = ({ steps }) => ({ kind: 'sent', answers: steps.map(() => answerOf('{}')) })
    expect(await save(target, HACK, { score: 90 })).toMatchObject({ outcome: 'FAILED', error: inEnglish("MyAnimeList's list does not show the save yet") })
    expect(waits).toEqual([CONFIRM_RETRY_MS])
    expect(log.slice(3)).toEqual(['write edit', 'list 7/5@0', 'list 7/5@0'])
  })

  test("a save the recent page does not lead with is looked for in its own list, read whole", async () => {
    // fillers changed after every recorded row, so .hack//Sign is past the recent page
    const rows = LONG_LIST.map(raw => raw.anime_id >= 100_000 ? { ...raw, updated_at: 1_700_000_000 + raw.anime_id } : raw)
    const { target, log } = setup({ rows, keepsUpdatedAt: true })
    await first(target, HACK)
    expect(await save(target, HACK, { score: 90 })).toMatchObject({ outcome: 'SAVED', entry: { score: 90 } })
    expect(log.slice(4)).toEqual(['write edit', 'list 7/5@0', 'list 2/1@0', 'list 2/1@3'])
  })

  test('a write the page lost is not sent again, and the list says whether it arrived', async () => {
    const arrived = setup()
    arrived.interrupt('after')
    expect(await save(arrived.target, HACK, { score: 90 })).toMatchObject({ outcome: 'SAVED', entry: { score: 90 } })
    expect(arrived.writes()).toHaveLength(1)

    const lost = setup()
    lost.interrupt('before')
    expect(await save(lost.target, HACK, { score: 90 })).toMatchObject({ outcome: 'FAILED', error: inEnglish("MyAnimeList's list does not show the save yet") })
    expect(lost.writes()).toHaveLength(1)
  })

  test('a rewatch starts with the flag alone, then the rest once the list shows the rewatch', async () => {
    const { target, writes, row } = setup()
    expect(await save(target, BEBOP, { status: 'REWATCHING', progress: 1 })).toMatchObject({ outcome: 'SAVED', entry: { status: 'REWATCHING', progress: 1 } })
    expect(writes().map(write => write.steps)).toEqual([
      [{ kind: 'edit', fields: { anime_id: 1, status: 2, is_rewatching: 1 } }],
      [{ kind: 'edit', fields: { anime_id: 1, status: 2, num_watched_episodes: 1 } }],
    ])
    expect(row(1)).toMatchObject({ is_rewatching: 1, num_watched_episodes: 1 })
  })

  test('a rewatch MyAnimeList did not start fails by name, and the rest of the save is not sent', async () => {
    const { target, writes, row } = setup({ ignoresRewatchFlag: true })
    expect(await save(target, BEBOP, { status: 'REWATCHING', progress: 1 })).toMatchObject({ outcome: 'FAILED', error: inEnglish('MyAnimeList kept it as Completed, so the rewatch did not start') })
    expect(writes()).toHaveLength(1)
    expect(row(1)).toMatchObject({ status: 2, num_watched_episodes: 26, score: 10 })
  })

  test("a rewatch ends as Completed through MyAnimeList's own finish, then the edit, in one call", async () => {
    const { target, writes, state } = setup({ rows: [COWBOY_BEBOP_REWATCHING as RawRow, ...ROWS.slice(1)] })
    expect(await first(target, BEBOP)).toMatchObject({ entry: { status: 'REWATCHING', progress: 3 } })
    expect(await save(target, BEBOP, { status: 'COMPLETED', progress: 26 })).toMatchObject({ outcome: 'SAVED', entry: { status: 'COMPLETED', progress: 26 } })
    expect(writes().map(write => write.steps.map(step => step.kind))).toEqual([['finish-rewatch', 'edit']])
    expect(state.finishedRewatches).toBe(1)
  })

  test('a save when somebody else signed in writes nothing, and every answer is read again for them', async () => {
    const { target, state, log } = setup()
    const tracking = watch(target, HACK)
    await tracking.next()

    state.user = 'someone'
    expect(await save(target, HACK, { score: 90 })).toMatchObject({ outcome: 'REFUSED', error: inEnglish('MyAnimeList is signed in to another account now') })
    expect(answerOfResult(await tracking.next())).toMatchObject({ tracker: { account: 'someone' } })
    expect(log.filter(line => line.startsWith('write'))).toEqual(['write edit'])
  })

  test("MyAnimeList's refusal of a save is said in its words, and nothing is read back", async () => {
    const { target, script, log } = setup()
    script.write = () => ({ kind: 'sent', answers: [answerOf(ERRORS_400, { status: 400 })] })
    expect(await save(target, HACK, { score: 90 })).toMatchObject({ outcome: 'FAILED', error: inEnglish('MyAnimeList answered 400: invalid request') })
    expect(log.slice(3)).toEqual(['write edit'])
  })

  test('saves are spaced WRITE_GAP_MS apart, and the steps of one are not', async () => {
    const { target, waits } = setup({ rows: [COWBOY_BEBOP_REWATCHING as RawRow, ...ROWS.slice(1)] })
    await save(target, BEBOP, { status: 'COMPLETED', progress: 26 })
    expect(waits).toEqual([])
    await save(target, HACK, { score: 90 })
    expect(waits).toEqual([WRITE_GAP_MS])
  })

  // a list read that another reader started in the save's write gap reads its first page before the write
  // and is stored after the save's own check: the save's epoch is what keeps it out of the index
  test('a list read begun before a save wrote is never kept after it, and the open answer shows the save', async () => {
    const { target, log, waits, advance, holdNext, holdNextWait } = setup({ rows: LONG_LIST })
    const tracking = watch(target, HACK)
    expect(answerOfResult(await tracking.next())).toMatchObject({ entry: { score: 70 } })
    expect(await save(target, BEBOP, { score: 90 })).toMatchObject({ outcome: 'SAVED' })
    await tracking.next()

    const gapEnds = holdNextWait()
    const saving = save(target, HACK, { score: 90 })
    await vi.waitFor(() => expect(waits).toEqual([WRITE_GAP_MS]))

    const firstPage = holdNext('list')
    const secondPage = holdNext('list')
    const from = log.length
    advance(FULL_TTL_MS)
    const concurrent = watch(target, HACK)
    await vi.waitFor(() => expect(log.slice(from)).toEqual(['whoami', 'list 7/1@0']))
    gapEnds()
    await new Promise(resolve => setTimeout(resolve, 0))
    firstPage()
    await vi.waitFor(() => expect(log.slice(from)).toEqual(['whoami', 'list 7/1@0', 'write edit', 'list 7/1@300']))
    // the save's check is queued behind the second page, so the read in flight ends after it
    await new Promise(resolve => setTimeout(resolve, 0))
    secondPage()

    expect(await saving).toMatchObject({ outcome: 'SAVED', entry: { score: 90 } })
    expect(log.slice(from, from + 5)).toEqual(['whoami', 'list 7/1@0', 'write edit', 'list 7/1@300', 'list 7/5@0'])
    expect(answerOfResult(await tracking.next())).toMatchObject({ entry: { score: 90 } })
    expect(answerOfResult(await concurrent.next())).toMatchObject({ entry: { score: 90 } })
    expect(await first(target, HACK)).toMatchObject({ entry: { score: 90 } })
  })

  test("a delete posts MyAnimeList's delete and reads the entry's list whole to see it gone", async () => {
    const { target, log, row } = setup()
    expect(await remove(target, HACK)).toMatchObject({ tracker: 'mal', outcome: 'SAVED' })
    expect(log.slice(3)).toEqual(['write delete', 'list 2/1@0', 'list 2/1@2'])
    expect(row(48)).toBeUndefined()
  })

  test('a delete of nothing listed is done, and sends nothing', async () => {
    const { target, writes } = setup()
    expect(await remove(target, UNLISTED)).toMatchObject({ outcome: 'SAVED' })
    expect(writes()).toEqual([])
  })

  test('a delete MyAnimeList answered and did not do fails, saying so', async () => {
    const { target } = setup({ ignoresDelete: true })
    expect(await remove(target, HACK)).toMatchObject({ outcome: 'FAILED', error: inEnglish('MyAnimeList still lists it') })
  })
})

describe('when MyAnimeList refuses stub', () => {
  test('a refused read answers PAUSED, and is read again only once the pause is over', async () => {
    const { target, script, waits, log } = setup()
    let refused = false
    script.list = () => refused ? undefined : (refused = true, answerOf('', { status: 429, retryAfter: 90 }))
    const tracking = watch(target, HACK)

    const until = new Date(1_790_000_090_000).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
    expect(answerOfResult(await tracking.next())).toMatchObject({ state: 'PAUSED', error: inEnglish(`MyAnimeList asked stub to wait until ${until}`) })
    expect(answerOfResult(await tracking.next()).state).toBe('LISTED')
    expect(waits).toEqual([90_000])
    expect(log).toEqual(['whoami', 'list 7/1@0', 'whoami', 'list 7/1@0', 'list 7/1@7'])
  })

  test('a block page with no Retry-After pauses BLOCKED_PAUSE_MS', async () => {
    const { target, script, waits } = setup()
    let refused = false
    script.whoami = () => refused ? undefined : (refused = true, { kind: 'whoami', status: 403, url: 'https://myanimelist.net/about.php', page: false, user: null, token: false, blocked: true, retryAfter: null })
    const tracking = watch(target, HACK)
    expect(answerOfResult(await tracking.next()).state).toBe('PAUSED')
    expect(answerOfResult(await tracking.next()).state).toBe('LISTED')
    expect(waits).toEqual([BLOCKED_PAUSE_MS])
  })

  test('a refused save fails, saying why, and is not sent again', async () => {
    const { target, script, writes } = setup()
    script.write = () => ({ kind: 'sent', answers: [answerOf('', { status: 429, retryAfter: 60 })] })
    expect(await save(target, HACK, { score: 90 })).toMatchObject({ outcome: 'FAILED', error: inEnglish(expect.stringContaining('asked stub to wait')) })
    expect(writes()).toHaveLength(1)
    expect(await save(target, HACK, { score: 90 }), 'nor while the pause holds').toMatchObject({ outcome: 'FAILED', error: inEnglish(expect.stringContaining('asked stub to wait')) })
    expect(writes()).toHaveLength(1)
  })

  test('a save MyAnimeList took and then refused to show is saved, and the list read after the pause', async () => {
    const { target, script } = setup()
    const tracking = watch(target, HACK)
    await tracking.next()
    script.list = ({ order }) => order === 5 ? answerOf('', { status: 429 }) : undefined

    expect(await save(target, HACK, { score: 90 })).toMatchObject({ outcome: 'SAVED', entry: null })
    expect(answerOfResult(await tracking.next()).state).toBe('PAUSED')
  })

  test('an answer after a write MyAnimeList did not confirm still names the account', async () => {
    const saved = setup()
    const savedTracking = watch(saved.target, HACK)
    await savedTracking.next()
    saved.script.list = ({ order }) => order === 5 ? answerOf('', { status: 429 }) : undefined
    expect(await save(saved.target, HACK, { score: 90 })).toMatchObject({ outcome: 'SAVED' })
    expect(answerOfResult(await savedTracking.next())).toMatchObject({ state: 'PAUSED', tracker: { account: 'viewer', canWrite: true } })

    const removed = setup()
    const removedTracking = watch(removed.target, HACK)
    await removedTracking.next()
    let refused = false
    removed.script.list = ({ status }) => status === 2 && !refused ? (refused = true, answerOf('', { status: 429 })) : undefined
    expect(await remove(removed.target, HACK)).toMatchObject({ outcome: 'FAILED' })
    expect(answerOfResult(await removedTracking.next())).toMatchObject({ state: 'PAUSED', tracker: { account: 'viewer', canWrite: true } })
  })

  test('a read whose fetch got no answer says MyAnimeList could not be reached, and any other throw keeps its words', async () => {
    const unreached = setup()
    unreached.script.whoami = () => { throw new TypeError('Load failed') }
    unreached.holdNextWait()
    expect(answerOfResult(await watch(unreached.target, HACK).next())).toMatchObject({ state: 'ERROR', error: inEnglish('Could not reach MyAnimeList, retrying') })
    const broken = setup()
    broken.script.whoami = () => { throw new Error('myanimelist.net did not answer within 30 s') }
    broken.holdNextWait()
    expect(answerOfResult(await watch(broken.target, HACK).next())).toMatchObject({ state: 'ERROR', error: 'myanimelist.net did not answer within 30 s' })
  })

  test('a read that failed is read again on its own after RETRY_MS, through the same read, and nothing is asked before', async () => {
    const { target, script, waits, log, holdNextWait } = setup()
    let failed = false
    script.whoami = () => failed ? undefined : (failed = true, { kind: 'whoami', status: 502, url: 'https://myanimelist.net/about.php', page: false, user: null, token: false, blocked: false, retryAfter: null })
    const release = holdNextWait()
    const tracking = watch(target, HACK)

    expect(answerOfResult(await tracking.next())).toMatchObject({ state: 'ERROR', error: inEnglish('MyAnimeList answered 502 with a page stub could not read') })
    await expect(tracking.next(100)).rejects.toThrow('no payload')
    expect(waits).toEqual([RETRY_MS])
    expect(log).toEqual(['whoami'])

    release()
    expect(answerOfResult(await tracking.next())).toMatchObject({ state: 'LISTED', tracker: { account: 'viewer', canWrite: true } })
    expect(log).toEqual(['whoami', ...READ_ALL])
  })

  // the pause a later step of the save drew is reported, never waited out: the save and every save
  // queued behind it would otherwise be held for the whole of it
  test('a save whose later step MyAnimeList refused fails at once, and nothing waits out the pause', async () => {
    const { target, script, waits, log } = setup({ rows: [COWBOY_BEBOP_REWATCHING as RawRow, ...ROWS.slice(1)] })
    await first(target, BEBOP)
    script.write = () => ({ kind: 'sent', answers: [answerOf('{}'), answerOf('', { status: 429 })] })

    const saved = await save(target, BEBOP, { status: 'COMPLETED', progress: 26 })
    expect(waits, 'the pause is not waited out').toEqual([])
    expect(log.slice(3)).toEqual(['write finish-rewatch+edit'])
    expect(saved).toMatchObject({ outcome: 'FAILED', error: inEnglish('MyAnimeList did not confirm the save: check again in a few minutes') })
  })

  test('a lost write whose check was refused fails, as nothing says it arrived', async () => {
    const { target, script, interrupt } = setup()
    await first(target, HACK)
    interrupt('after')
    script.list = ({ order }) => order === 5 ? answerOf('', { status: 429 }) : undefined
    expect(await save(target, HACK, { score: 90 })).toMatchObject({ outcome: 'FAILED', error: inEnglish('MyAnimeList did not confirm the save: check again in a few minutes') })
  })
})

// HOR-1064 (a My list page): the whole list, off the index every media is answered from
describe('the whole list', () => {
  const lists = (target: Target) => {
    const subscription = subscribe(target, LISTS_DOCUMENT, {})
    live.push(subscription)
    return subscription
  }
  const listOf = (result: any) => result.data.viewerLists.lists[0]

  test('Calendar refreshes a stale list on return even if a second reader renewed the index', async () => {
    const { target, log, row, advance, returned } = setup()
    const calendar = lists(target)
    const score = (result: any) => listOf(result).items.find((item: any) => item.entry.mediaUri === 'mal:48').entry.score
    expect(score(await calendar.next())).toBe(70)
    row(48)!.score = 9
    advance(INDEX_TTL_MS - 1)
    returned()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(log).toEqual(READ_ALL)
    advance(1)
    expect(score(await lists(target).next())).toBe(90)
    returned()
    returned()
    expect(score(await calendar.next(1000))).toBe(90)
    expect(log).toEqual([...READ_ALL, ...READ_ALL])
  })

  test('a change of account clears Calendar while a previous refresh is still pending', async () => {
    const { target, state, changed, advance, returned, holdNext, log } = setup()
    const calendar = lists(target)
    expect(listOf(await calendar.next()).tracker.account).toBe('viewer')
    const release = holdNext('list')
    try {
      advance(INDEX_TTL_MS)
      returned()
      await vi.waitFor(() => expect(log.filter(line => line === 'list 7/1@0')).toHaveLength(2))
      state.user = 'second'
      changed()
      expect(listOf(await calendar.next(1000))).toMatchObject({ state: 'LOADING', items: [], tracker: { account: null } })
    } finally { release() }
    expect(listOf(await calendar.next()).tracker.account).toBe('second')
  })

  test('is every row of the index the media are answered from, with no read of its own', async () => {
    const { target, log } = setup()
    await first(target, BEBOP)

    const list = listOf(await lists(target).next())
    expect(list).toMatchObject({ state: 'LISTED', tracker: { id: 'mal', account: 'viewer' } })
    expect(list.items.map((item: any) => item.entry.mediaUri).sort()).toEqual(ROWS.map(raw => `mal:${raw.anime_id}`).sort())
    expect(list.items.find((item: any) => item.entry.mediaUri === 'mal:21')).toMatchObject({ mediaStatus: 'RELEASING', type: 'TV', entry: { status: 'WATCHING' } })
    expect(log, 'the index the media read is the one the list reads').toEqual(READ_ALL)
  })

  test('is SIGNED_OUT with nothing in it when MyAnimeList names nobody', async () => {
    const { target } = setup({ user: null })
    expect(listOf(await lists(target).next())).toMatchObject({ state: 'SIGNED_OUT', items: [], tracker: { signedIn: false } })
  })

  test('comes again after a save through the tracker, holding it', async () => {
    const { target } = setup()
    const list = lists(target)
    await list.next()

    await save(target, HACK, { status: 'COMPLETED', progress: 26, score: 85 })
    const after = listOf(await list.next())
    expect(after.items.find((item: any) => item.entry.mediaUri === 'mal:48').entry).toMatchObject({ score: 80 })
  })
})

// the viewer's manga list beside their anime list, reached only by a BOOK question
describe('a BOOK question', () => {
  const MONSTER_URI = 'ag:(anilist:30001,malmanga:1)'
  const BERSERK_URI = 'ag:(malmanga:2)'
  // the two hand-made manga rows, by title, then the empty page that ends the list
  const READ_MANGA = ['whoami', 'manga list 7/1@0', 'manga list 7/1@2']

  const watchAs = (target: Target, uri: string, medium?: string) => {
    const subscription = subscribe(target, TRACKING_DOCUMENT, { input: { uri, medium } })
    live.push(subscription)
    return subscription
  }
  const firstAs = async (target: Target, uri: string, medium?: string) => answerOfResult(await watchAs(target, uri, medium).next())
  const listsAs = async (target: Target, medium?: string) => {
    const subscription = subscribe(target, LISTS_DOCUMENT, { medium })
    live.push(subscription)
    return (await subscription.next()).data.viewerLists
  }
  const saveAs = async (target: Target, uri: string, entry: Record<string, unknown>, medium?: string) =>
    (await yogaClient(target).mutation(SAVE_LIST_ENTRY_DOCUMENT, { input: { uri, trackers: ['mal'], entry, medium } }).toPromise()).data.saveListEntry[0]
  const removeAs = async (target: Target, uri: string, medium?: string) =>
    (await yogaClient(target).mutation(DELETE_LIST_ENTRY_DOCUMENT, { input: { uri, trackers: ['mal'], medium } }).toPromise()).data.deleteListEntry[0]

  // Mutations: read every medium off the anime list (Monster's page reads Cowboy Bebop's list), or key the book on
  // its anime id (it names none, so it is NO_ID).
  test('reads the manga list and never the anime list, and answers under the book ids; a VIDEO one keeps its own', async () => {
    const { target, log } = setup()
    const tracking = (await watchAs(target, MONSTER_URI, 'BOOK').next()).data.tracking
    expect(tracking).toMatchObject({
      _id: `tracking:book:${MONSTER_URI}`,
      answers: [{
        _id: `answer:mal:book:${MONSTER_URI}`,
        state: 'LISTED',
        episodeCount: 162,
        entry: { _id: 'mal:viewer:manga:1', mediaUri: 'malmanga:1', status: 'COMPLETED', progress: 162, progressVolumes: 18, episodeCount: 162, url: 'https://myanimelist.net/manga/1/Monster' },
      }],
    })
    expect(log).toEqual(READ_MANGA)

    const video = setup()
    const anime = (await watchAs(video.target, BEBOP).next()).data.tracking
    expect(anime, 'the control').toMatchObject({ _id: `tracking:${BEBOP}`, answers: [{ _id: `answer:mal:${BEBOP}`, entry: { _id: 'mal:viewer:1', mediaUri: 'mal:1', progressVolumes: null } }] })
    expect(video.log).toEqual(READ_ALL)
  })

  // Mutation: key a manga's entry on its number alone, and Monster and Cowboy Bebop share one cache entity.
  test('manga 1 and anime 1 are two entries under distinct ids, each read off its own list once', async () => {
    const { target, log } = setup()
    const anime = await firstAs(target, 'ag:(mal:1)', 'VIDEO')
    const manga = await firstAs(target, 'ag:(malmanga:1)', 'BOOK')
    expect(anime.entry).toMatchObject({ _id: 'mal:viewer:1', mediaUri: 'mal:1', title: 'Cowboy Bebop' })
    expect(manga.entry).toMatchObject({ _id: 'mal:viewer:manga:1', mediaUri: 'malmanga:1', title: 'Monster' })
    await firstAs(target, 'ag:(mal:48)')
    await firstAs(target, BERSERK_URI, 'BOOK')
    expect(log, 'each list kept apart, and read once').toEqual([...READ_ALL, ...READ_MANGA])
  })

  test("a book named by no MyAnimeList manga id is NO_ID and asks nothing: an anime's id or an AniList id never stands in", async () => {
    const { target, log } = setup()
    expect(await firstAs(target, 'ag:(anilist:30001)', 'BOOK')).toMatchObject({ _id: 'answer:mal:book:ag:(anilist:30001)', state: 'NO_ID' })
    expect((await firstAs(target, 'ag:(mal:1)', 'BOOK')).state).toBe('NO_ID')
    expect(await saveAs(target, 'ag:(mal:1)', { progress: 1 }, 'BOOK')).toMatchObject({ outcome: 'REFUSED', error: inEnglish('This media names no MyAnimeList id') })
    expect((await firstAs(target, 'ag:(malmanga:1)')).state, 'nor a manga id an anime question').toBe('NO_ID')
    expect(log).toEqual([])
  })

  // Mutations: read the lists of no medium as a book's (a home visit reads the manga list), or a book's as a
  // video's (My list's books are anime).
  test('a VIDEO viewerLists, or one that names no medium, reads no manga list; a BOOK one reads the manga list alone', async () => {
    const { target, log } = setup()
    for (const medium of [undefined, 'VIDEO']) {
      const video = await listsAs(target, medium)
      expect(video).toMatchObject({ _id: 'viewerLists', lists: [{ _id: 'list:mal', state: 'LISTED' }] })
      expect(video.lists[0].items.map((item: any) => item.entry.mediaUri)).toContain('mal:1')
    }
    expect(log, 'a home visit reads no manga list').toEqual(READ_ALL)

    const book = await listsAs(target, 'BOOK')
    expect(book).toMatchObject({ _id: 'book:viewerLists', lists: [{ _id: 'list:book:mal', state: 'LISTED', tracker: { id: 'mal', account: 'viewer' } }] })
    expect(book.lists[0].items.map((item: any) => [item.entry._id, item.entry.mediaUri, item.episodeCount, item.mediaStatus, item.type, item.entry.progressVolumes])).toEqual([
      ['mal:viewer:manga:2', 'malmanga:2', null, 'RELEASING', 'MANGA', 42],
      ['mal:viewer:manga:1', 'malmanga:1', 162, 'FINISHED', 'MANGA', 18],
    ])
    expect(log).toEqual([...READ_ALL, ...READ_MANGA])
  })

  // Mutation: name the fields the anime's way, or send the book's step with no medium, and the chapters land on
  // the anime of the same number.
  test('a chapter edit sends the manga id, its status and its chapters alone, on the manga list, and reads it back', async () => {
    const { target, writes, mangaRow, row, log } = setup()
    expect(await saveAs(target, BERSERK_URI, { progress: 381 }, 'BOOK')).toMatchObject({
      tracker: 'mal', outcome: 'SAVED', error: null, entry: { _id: 'mal:viewer:manga:2', mediaUri: 'malmanga:2', progress: 381, progressVolumes: 42 },
    })
    expect(writes()).toEqual([{ user: 'viewer', steps: [{ kind: 'edit', fields: { manga_id: 2, status: 1, num_read_chapters: 381 }, medium: 'BOOK' }], options: { once: true } }])
    expect(mangaRow(2)).toMatchObject({ num_read_chapters: 381, num_read_volumes: 42 })
    expect(row(48), 'no anime moved').toMatchObject({ num_watched_episodes: 26, score: 7 })
    expect(log).toEqual([...READ_MANGA, 'write edit', 'manga list 7/5@0'])
  })

  // Mutation: leave the medium off the finish, and the anime's t=59 finishes the rewatch of Cowboy Bebop instead.
  test('a reread ends through the finish of a reread, then the edit, in one call, and the anime of the same number is untouched', async () => {
    const { target, writes, state, row } = setup({ manga: [MONSTER_REREADING as RawMangaRow, BERSERK as RawMangaRow] })
    expect(await firstAs(target, MONSTER_URI, 'BOOK')).toMatchObject({ entry: { status: 'REWATCHING', progress: 3 } })
    expect(await saveAs(target, MONSTER_URI, { status: 'COMPLETED', progress: 162 }, 'BOOK')).toMatchObject({ outcome: 'SAVED', entry: { status: 'COMPLETED', progress: 162 } })
    expect(writes().map(write => write.steps)).toEqual([[
      { kind: 'finish-rewatch', animeId: 1, medium: 'BOOK' },
      { kind: 'edit', fields: { manga_id: 1, status: 2, num_read_chapters: 162 }, medium: 'BOOK' },
    ]])
    expect(state.finishedRewatches).toBe(1)
    expect(row(1)).toMatchObject({ status: 2, num_watched_episodes: 26 })
  })

  // Mutation: ask the hover card for a book too, and an unlisted manga 1 is answered with Cowboy Bebop's 26 episodes.
  test('a manga the list does not hold is NOT_LISTED with no count, and no hover card is asked for it', async () => {
    const { target, log } = setup({ manga: [BERSERK as RawMangaRow] })
    const tracking = watchAs(target, 'ag:(malmanga:1)', 'BOOK')
    expect(answerOfResult(await tracking.next())).toMatchObject({ state: 'NOT_LISTED', episodeCount: null })
    await expect(tracking.next(100)).rejects.toThrow('no payload')
    expect(log).toEqual(['whoami', 'manga list 7/1@0', 'manga list 7/1@1'])
  })

  // its keys are inferred: read as an empty list, Monster would show as not listed, and a save would add it over the
  // entry the viewer holds there
  test('a manga list whose rows it cannot read is an error on the chip and on My list, and a save sends nothing', async () => {
    const { target, script, log } = setup()
    const renamed = JSON.stringify(MANGA_ROWS.map(({ manga_id, ...rest }) => ({ ...rest, id: manga_id })))
    script.list = ({ medium }) => medium === 'BOOK' ? answerOf(renamed) : undefined
    const unread = inEnglish('MyAnimeList answered 200 with a list it could not read')
    expect(await firstAs(target, MONSTER_URI, 'BOOK')).toMatchObject({ state: 'ERROR', entry: null, error: unread })
    expect((await listsAs(target, 'BOOK')).lists).toMatchObject([{ state: 'ERROR', items: [] }])
    expect(await saveAs(target, MONSTER_URI, { status: 'WATCHING', progress: 98 }, 'BOOK')).not.toMatchObject({ outcome: 'SAVED' })
    expect(log.filter(call => call.startsWith('write'))).toEqual([])

    const control = setup()
    expect(await firstAs(control.target, MONSTER_URI, 'BOOK')).toMatchObject({ state: 'LISTED' })
  })

  test("a delete posts the manga's delete and reads its list whole to see it gone", async () => {
    const { target, log, writes, mangaRow } = setup()
    expect(await removeAs(target, BERSERK_URI, 'BOOK')).toMatchObject({ tracker: 'mal', outcome: 'SAVED' })
    expect(writes().map(write => write.steps)).toEqual([[{ kind: 'delete', animeId: 2, medium: 'BOOK' }]])
    expect(log.slice(3)).toEqual(['write delete', 'manga list 1/1@0'])
    expect(mangaRow(2)).toBeUndefined()
  })

  // Mutation: give each list a save queue of its own, and a book save and an anime save go out back to back.
  test('saves to both lists go through one queue, WRITE_GAP_MS apart', async () => {
    const { target, waits } = setup()
    await saveAs(target, BERSERK_URI, { progress: 381 }, 'BOOK')
    expect(waits).toEqual([])
    await save(target, HACK, { score: 90 })
    expect(waits).toEqual([WRITE_GAP_MS])
  })

  // Mutation: confirm a save on its status, chapters and score alone, and a volume edit MyAnimeList dropped reads as saved.
  test('a volumes-only save MyAnimeList did not apply is not saved, after one more look', async () => {
    const { target, mangaRow, waits } = setup({ ignoresVolumes: true })
    expect(await saveAs(target, BERSERK_URI, { progressVolumes: 43 }, 'BOOK')).toMatchObject({ outcome: 'FAILED', error: inEnglish("MyAnimeList's list does not show the save yet") })
    expect(waits).toEqual([CONFIRM_RETRY_MS])
    expect(mangaRow(2)).toMatchObject({ num_read_volumes: 42 })

    const control = setup()
    expect(await saveAs(control.target, BERSERK_URI, { progressVolumes: 43 }, 'BOOK')).toMatchObject({ outcome: 'SAVED', entry: { progressVolumes: 43 } })
  })

  // Mutations: bump both lists' epochs on a save, or on a removal, and a book write that lands while the anime list
  // loads throws that load away and reads the whole anime list again.
  test.each([
    ['save', (target: Target) => saveAs(target, BERSERK_URI, { progress: 382 }, 'BOOK'), ['write edit', 'list 7/1@300', 'manga list 7/5@0']],
    ['removal', (target: Target) => removeAs(target, MONSTER_URI, 'BOOK'), ['write delete', 'list 7/1@300', 'manga list 2/1@0']],
  ] as const)('a book %s that lands while the anime list loads leaves that load to be kept: the anime list is read once', async (_write, write, during) => {
    const { target, log, waits, holdNext, holdNextWait } = setup({ rows: LONG_LIST })
    expect(await saveAs(target, BERSERK_URI, { progress: 381 }, 'BOOK')).toMatchObject({ outcome: 'SAVED' })
    const gapEnds = holdNextWait()
    const writing = write(target)
    await vi.waitFor(() => expect(waits).toEqual([WRITE_GAP_MS]))

    const firstPage = holdNext('list')
    const from = log.length
    const tracking = watch(target, HACK)
    await vi.waitFor(() => expect(log.slice(from)).toEqual(['whoami', 'list 7/1@0']))
    gapEnds()
    firstPage()

    expect(await writing).toMatchObject({ outcome: 'SAVED' })
    expect(answerOfResult(await tracking.next())).toMatchObject({ state: 'LISTED', entry: { mediaUri: 'mal:48' } })
    expect(log.slice(from)).toEqual(['whoami', 'list 7/1@0', ...during, 'list 7/1@308'])

    const kept = log.length
    expect((await first(target, BEBOP)).entry).toMatchObject({ mediaUri: 'mal:1' })
    expect(log.slice(kept), 'the load was kept, so another anime reads no list').toEqual([])
  })

  // Mutations: bump both lists' epochs on an anime save, or on an anime removal, and an anime write that lands while the
  // manga list loads throws that load away and reads the whole manga list again.
  test.each([
    ['save', (target: Target) => save(target, HACK, { score: 80 }), { outcome: 'SAVED', entry: { score: 80 } },
      ['whoami', 'manga list 7/1@0', 'write edit', 'manga list 7/1@1', 'list 7/5@0', 'manga list 7/1@2']],
    ['removal', (target: Target) => remove(target, HACK), { outcome: 'SAVED', entry: null },
      ['whoami', 'manga list 7/1@0', 'write delete', 'manga list 7/1@1', 'list 2/1@0', 'manga list 7/1@2', 'list 2/1@1', 'list 2/1@2']],
  ] as const)('an anime %s that lands while the manga list loads leaves that load to be kept: the manga list is read once', async (_write, write, answered, read) => {
    const { target, log, waits, holdNext, holdNextWait } = setup({ pageSize: 1 })
    expect(await save(target, HACK, { score: 90 })).toMatchObject({ outcome: 'SAVED' })
    const gapEnds = holdNextWait()
    const writing = write(target)
    await vi.waitFor(() => expect(waits).toEqual([WRITE_GAP_MS]))

    const firstPage = holdNext('list')
    const from = log.length
    const tracking = watchAs(target, BERSERK_URI, 'BOOK')
    await vi.waitFor(() => expect(log.slice(from)).toEqual(['whoami', 'manga list 7/1@0']))
    gapEnds()
    firstPage()

    expect(await writing).toMatchObject(answered)
    expect(answerOfResult(await tracking.next())).toMatchObject({ state: 'LISTED', entry: { mediaUri: 'malmanga:2' } })
    expect(log.slice(from)).toEqual(read)

    const kept = log.length
    expect((await firstAs(target, MONSTER_URI, 'BOOK')).entry).toMatchObject({ mediaUri: 'malmanga:1' })
    expect(log.slice(kept), 'the load was kept, so another book reads no list').toEqual([])
  })

  // Mutation: judge a load by the other list's epoch, and an anime load an anime save landed in is kept whenever both
  // lists have taken as many writes, so the open answer shows the list from before the save.
  test('an anime load an anime save landed in is dropped, with both lists at as many writes', async () => {
    const { target, log, waits, advance, holdNext, holdNextWait } = setup()
    expect(await saveAs(target, BERSERK_URI, { progress: 381 }, 'BOOK')).toMatchObject({ outcome: 'SAVED' })
    expect(await save(target, HACK, { score: 90 })).toMatchObject({ outcome: 'SAVED' })
    const gapEnds = holdNextWait()
    const saving = save(target, HACK, { score: 80 })
    await vi.waitFor(() => expect(waits).toEqual([WRITE_GAP_MS, WRITE_GAP_MS]))

    advance(INDEX_TTL_MS)
    const firstPage = holdNext('list')
    const from = log.length
    const tracking = watch(target, HACK)
    await vi.waitFor(() => expect(log.slice(from)).toEqual(['whoami', 'list 7/1@0']))
    gapEnds()
    firstPage()

    expect(await saving).toMatchObject({ outcome: 'SAVED', entry: { score: 80 } })
    expect(answerOfResult(await tracking.next())).toMatchObject({ state: 'LISTED', entry: { score: 80 } })
    expect(log.slice(from)).toEqual(['whoami', 'list 7/1@0', 'write edit', 'list 7/1@7', 'list 7/5@0', ...READ_ALL])
  })

  // Mutation: judge whether the load on its way serves a question by the other list's epoch, and after any book write
  // each anime question asked while the anime list loads starts a whole read of it of its own.
  test('after a book save, two anime questions asked while the anime list loads share that one load', async () => {
    const { target, log, sites, holdNext } = setup()
    expect(await saveAs(target, BERSERK_URI, { progress: 381 }, 'BOOK')).toMatchObject({ outcome: 'SAVED' })
    const firstPage = holdNext('list')
    const from = log.length
    const hack = watch(target, HACK)
    await vi.waitFor(() => expect(log.slice(from)).toEqual(['whoami', 'list 7/1@0']))
    // a question asks for the session, then reaches the load on its way with nothing to wait on between
    const before = sites.length
    const bebop = watch(target, BEBOP)
    await vi.waitFor(() => expect(sites.length).toBeGreaterThan(before))
    firstPage()

    expect(answerOfResult(await hack.next()).entry).toMatchObject({ mediaUri: 'mal:48' })
    expect(answerOfResult(await bebop.next()).entry).toMatchObject({ mediaUri: 'mal:1' })
    expect(log.slice(from), 'one load for both').toEqual(READ_ALL)
  })

  // Mutation: keep a signed-out answer by the other list's epoch, and after any book write each anime question asks
  // MyAnimeList again who is signed in.
  test('after a book save, a signed-out anime answer is kept for the next anime question', async () => {
    const { target, log, state } = setup()
    expect(await saveAs(target, BERSERK_URI, { progress: 381 }, 'BOOK')).toMatchObject({ outcome: 'SAVED' })
    state.user = null
    const from = log.length
    expect((await first(target, HACK)).state).toBe('SIGNED_OUT')
    expect((await first(target, BEBOP)).state).toBe('SIGNED_OUT')
    expect(log.slice(from), 'asked once for both').toEqual(['whoami'])
  })

  // Mutations: let a book save, or a book removal, bump no epoch, or the anime list's, and a manga read begun before
  // its write is kept, holding the list as it was before it.
  test.each([
    ['save', BERSERK_URI, (target: Target) => saveAs(target, BERSERK_URI, { progress: 381 }, 'BOOK'), { state: 'LISTED', entry: { progress: 381 } },
      ['write edit', 'manga list 7/1@2', 'manga list 7/5@0', ...READ_MANGA]],
    ['removal', MONSTER_URI, (target: Target) => removeAs(target, MONSTER_URI, 'BOOK'), { state: 'NOT_LISTED' },
      ['write delete', 'manga list 7/1@2', 'manga list 2/1@0', 'whoami', 'manga list 7/1@0', 'manga list 7/1@1']],
  ] as const)('a manga read begun before a book %s wrote is never kept after it, and the open answer shows the write', async (_write, uri, write, shown, after) => {
    const { target, log, waits, advance, holdNext, holdNextWait } = setup()
    const tracking = watchAs(target, uri, 'BOOK')
    expect(answerOfResult(await tracking.next()).state).toBe('LISTED')
    expect(await saveAs(target, MONSTER_URI, { score: 80 }, 'BOOK')).toMatchObject({ outcome: 'SAVED' })
    await tracking.next()

    const gapEnds = holdNextWait()
    const writing = write(target)
    await vi.waitFor(() => expect(waits).toEqual([WRITE_GAP_MS]))
    const firstPage = holdNext('list')
    const from = log.length
    advance(FULL_TTL_MS)
    const concurrent = watchAs(target, uri, 'BOOK')
    await vi.waitFor(() => expect(log.slice(from)).toEqual(['whoami', 'manga list 7/1@0']))
    gapEnds()
    firstPage()

    expect(await writing).toMatchObject({ outcome: 'SAVED' })
    expect(answerOfResult(await tracking.next())).toMatchObject(shown)
    expect(answerOfResult(await concurrent.next())).toMatchObject(shown)
    expect(log.slice(from), 'the read begun before the write ends, is dropped, and is made again').toEqual(['whoami', 'manga list 7/1@0', ...after])
  })

  // Mutation: let a book save, or a book removal, wake the anime answers alone, and an open book answer shows the entry
  // from before it.
  test('a book save, and a book removal, are followed by a fresh read of the open book answer', async () => {
    const { target, log } = setup()
    const open = watchAs(target, BERSERK_URI, 'BOOK')
    expect(answerOfResult(await open.next()).entry).toMatchObject({ progress: 380 })

    expect(await saveAs(target, BERSERK_URI, { progress: 381 }, 'BOOK')).toMatchObject({ outcome: 'SAVED' })
    expect(answerOfResult(await open.next()).entry).toMatchObject({ progress: 381 })
    expect(await removeAs(target, BERSERK_URI, 'BOOK')).toMatchObject({ outcome: 'SAVED' })
    expect(answerOfResult(await open.next())).toMatchObject({ state: 'NOT_LISTED', entry: null })
    expect(log, 'each read off the index the write brought up to date').toEqual([...READ_MANGA, 'write edit', 'manga list 7/5@0', 'write delete', 'manga list 1/1@0'])
  })

  // Mutation: let a book save that finds somebody else, or nobody, signed in wake the anime answers alone, and a book's
  // row keeps showing the first account's entry, whose index is already gone.
  test.each([
    ['somebody else', 'other', 'MyAnimeList is signed in to another account now', { state: 'LISTED', tracker: { account: 'other' } }],
    ['nobody', null, 'Sign in to MyAnimeList to save to it', { state: 'SIGNED_OUT', tracker: { account: null } }],
  ] as const)('a book save that finds %s signed in writes nothing, and the open answers of both lists are read again', async (_who, user, error, shown) => {
    const { target, state, log } = setup()
    const anime = watch(target, HACK)
    const book = watchAs(target, BERSERK_URI, 'BOOK')
    expect(answerOfResult(await anime.next()).tracker.account).toBe('viewer')
    expect(answerOfResult(await book.next()).tracker.account).toBe('viewer')

    state.user = user
    expect(await saveAs(target, BERSERK_URI, { progress: 381 }, 'BOOK')).toMatchObject({ outcome: 'REFUSED', error: inEnglish(error) })
    expect(answerOfResult(await book.next())).toMatchObject(shown)
    expect(answerOfResult(await anime.next())).toMatchObject(shown)
    expect(log.filter(line => line.startsWith('write'))).toEqual(['write edit'])
  })

  // Mutation: let a sign in bump the anime list's epoch alone, and a manga read the session changed under is kept.
  test('a manga read the session changed under is never kept, and is made again', async () => {
    const { target, mangaRow, holdNext, changed, log } = setup()
    const release = holdNext('list')
    const tracking = watchAs(target, BERSERK_URI, 'BOOK')
    await vi.waitFor(() => expect(log).toContain('manga list 7/1@0'))

    mangaRow(2)!.score = 9
    changed()
    release()

    expect(answerOfResult(await tracking.next())).toMatchObject({ state: 'LISTED', entry: { score: 90 } })
    expect(log).toEqual([...READ_MANGA, ...READ_MANGA])
  })

  // Mutation: forget the anime index alone on a sign in, and a book question answers for the account signed in before.
  test('a sign in forgets the manga index too', async () => {
    const { target, state, changed, log } = setup()
    expect((await firstAs(target, MONSTER_URI, 'BOOK')).tracker.account).toBe('viewer')
    state.user = 'other'
    changed()
    expect((await firstAs(target, MONSTER_URI, 'BOOK')).tracker.account).toBe('other')
    expect(log).toEqual([...READ_MANGA, ...READ_MANGA])
  })

  // Mutations: bring a book save's rows, or a book removal's, into the anime index, and an anime question answers the
  // manga of the same number, or loses the anime.
  test('an anime read after a book save, or a book removal, of the same number still answers the anime', async () => {
    const { target } = setup()
    const anime = async () => (await firstAs(target, 'ag:(mal:1)')).entry
    expect(await anime()).toMatchObject({ _id: 'mal:viewer:1', title: 'Cowboy Bebop', score: 100 })
    // an anime write before each book write, so both lists have taken as many writes when the book's lands
    expect(await save(target, HACK, { score: 90 })).toMatchObject({ outcome: 'SAVED' })
    expect(await saveAs(target, 'ag:(malmanga:1)', { score: 70 }, 'BOOK')).toMatchObject({ outcome: 'SAVED', entry: { _id: 'mal:viewer:manga:1', score: 70 } })
    expect(await anime()).toMatchObject({ _id: 'mal:viewer:1', title: 'Cowboy Bebop', score: 100 })
    expect(await save(target, HACK, { score: 80 })).toMatchObject({ outcome: 'SAVED' })
    expect(await removeAs(target, 'ag:(malmanga:1)', 'BOOK')).toMatchObject({ outcome: 'SAVED' })
    expect(await anime()).toMatchObject({ _id: 'mal:viewer:1', title: 'Cowboy Bebop', score: 100 })
  })

  // Mutations: mark the anime index stale after a book save, or a book removal, MyAnimeList did not confirm, and the
  // manga index keeps serving what it held before the write.
  test('a book save or removal MyAnimeList did not confirm has the manga list read whole again, and leaves the anime list be', async () => {
    const { target, log, script } = setup()
    // closed once answered, so no open answer reads the list again behind the test's back
    const once = async (uri: string, medium?: string) => {
      const tracking = watchAs(target, uri, medium)
      const answer = answerOfResult(await tracking.next())
      tracking.close()
      return answer
    }
    await once(HACK)
    await once(MONSTER_URI, 'BOOK')

    script.list = ({ medium, order }) => medium === 'BOOK' && order === 5 ? answerOf('', { status: 500 }) : undefined
    expect(await saveAs(target, BERSERK_URI, { progress: 381 }, 'BOOK')).toMatchObject({ outcome: 'SAVED', entry: null })
    let from = log.length
    expect((await once(BERSERK_URI, 'BOOK')).entry).toMatchObject({ progress: 381 })
    await once(HACK)
    expect(log.slice(from)).toEqual(READ_MANGA)

    script.list = ({ medium, status }) => medium === 'BOOK' && status === 2 ? answerOf('', { status: 500 }) : undefined
    expect(await removeAs(target, MONSTER_URI, 'BOOK')).toMatchObject({ outcome: 'FAILED' })
    delete script.list
    from = log.length
    expect((await once(MONSTER_URI, 'BOOK')).state).toBe('NOT_LISTED')
    await once(HACK)
    expect(log.slice(from)).toEqual(['whoami', 'manga list 7/1@0', 'manga list 7/1@1'])
  })

  // Mutations: look for a book add the recent page does not show in the anime list (the add reads as failed), or bring
  // what that whole read found into the anime index (the manga index never holds the add).
  test('a book add the recent page does not show is looked for in its own list on the manga list, read whole, and no anime list is read', async () => {
    const { target, log } = setup({ pageSize: 2, keepsUpdatedAt: true })
    expect(await saveAs(target, 'ag:(malmanga:3)', { status: 'PLANNING' }, 'BOOK'))
      .toMatchObject({ outcome: 'SAVED', entry: { _id: 'mal:viewer:manga:3', status: 'PLANNING' } })
    expect(log).toEqual([...READ_MANGA, 'write add', 'manga list 7/5@0', 'manga list 6/1@0', 'manga list 6/1@1'])

    const from = log.length
    expect(await firstAs(target, 'ag:(malmanga:3)', 'BOOK')).toMatchObject({ state: 'LISTED', entry: { _id: 'mal:viewer:manga:3', status: 'PLANNING' } })
    expect(log.slice(from), 'the manga index holds the add').toEqual([])
  })

  // Mutation: wake every open list and answer on every write, and a write to one list has a list or answer of the other
  // open past INDEX_TTL_MS read that whole list again.
  test.each([
    ['a book save', 'VIDEO', 'BOOK', 'save'],
    ['an anime save', 'BOOK', 'VIDEO', 'save'],
    ['a book removal', 'VIDEO', 'BOOK', 'removal'],
    ['an anime removal', 'BOOK', 'VIDEO', 'removal'],
  ] as const)('%s wakes no list or answer of the other medium, however long ago it was read', async (_write, open, other, kind) => {
    const { target, log, advance } = setup()
    // what each write sends, its list read first since nothing read it yet, and the removal's read of the lists that held it
    const sides = {
      VIDEO: {
        uri: HACK, medium: undefined, entry: { score: 90 }, mediaUri: 'mal:48', shows: { score: 90 },
        save: [...READ_ALL, 'write edit', 'list 7/5@0'], removal: [...READ_ALL, 'write delete', 'list 2/1@0', 'list 2/1@2'],
      },
      BOOK: {
        uri: BERSERK_URI, medium: 'BOOK', entry: { progress: 381 }, mediaUri: 'malmanga:2', shows: { progress: 381 },
        save: [...READ_MANGA, 'write edit', 'manga list 7/5@0'], removal: [...READ_MANGA, 'write delete', 'manga list 1/1@0'],
      },
    }
    const list = subscribe(target, LISTS_DOCUMENT, { medium: sides[open].medium })
    live.push(list)
    const answer = watchAs(target, sides[open].uri, sides[open].medium)
    await list.next()
    await answer.next()
    advance(INDEX_TTL_MS)

    let from = log.length
    const written = kind === 'save'
      ? await saveAs(target, sides[other].uri, sides[other].entry, sides[other].medium)
      : await removeAs(target, sides[other].uri, sides[other].medium)
    expect(written).toMatchObject({ outcome: 'SAVED' })
    expect(log.slice(from), `no ${open === 'BOOK' ? 'manga' : 'anime'} list read again`).toEqual(sides[other][kind])

    from = log.length
    expect(await saveAs(target, sides[open].uri, sides[open].entry, sides[open].medium)).toMatchObject({ outcome: 'SAVED' })
    const item = (await list.next()).data.viewerLists.lists[0].items.find((each: any) => each.entry.mediaUri === sides[open].mediaUri)
    expect(item.entry, "the first read since is the one after its own list's save").toMatchObject(sides[open].shows)
    expect(answerOfResult(await answer.next()).entry).toMatchObject(sides[open].shows)
    expect(log.slice(from)).toEqual(sides[open].save)
  })

  // Mutations: leave the medium out of the answer to an address no id can be read off, or out of its tracking.
  test.each(['malmanga:1,', 'ag:(,)', 'ag:(,malmanga:1)'])('an address no id can be read off, %s, answers ERROR under the book ids', async uri => {
    const { target, log } = setup()
    expect((await watchAs(target, uri, 'BOOK').next()).data.tracking)
      .toMatchObject({ _id: `tracking:book:${uri}`, answers: [{ _id: `answer:mal:book:${uri}`, state: 'ERROR' }] })
    expect(log).toEqual([])
  })

  // Mutation: name the account an answer gets off the anime index whatever the medium.
  test('an answer names the account its own list was read for', async () => {
    const { target } = setup()
    await firstAs(target, MONSTER_URI, 'BOOK')
    expect(await firstAs(target, 'ag:(anilist:30001)', 'BOOK'), 'the manga list was read for viewer').toMatchObject({ state: 'NO_ID', tracker: { account: 'viewer' } })
    expect(await firstAs(target, 'ag:(cr:GG5H5XQX4)'), 'the anime list never was').toMatchObject({ state: 'NO_ID', tracker: { account: null } })
  })

  const BAD_GATEWAY = { kind: 'whoami', status: 502, url: 'https://myanimelist.net/about.php', page: false, user: null, token: false, blocked: false, retryAfter: null } as const
  const unanswered: [string, FakeMalOptions, (mal: ReturnType<typeof setup>) => void, string][] = [
    ['signed out', { user: null }, () => {}, 'SIGNED_OUT'],
    ['a fault', {}, mal => { mal.script.whoami = () => BAD_GATEWAY }, 'ERROR'],
    ['a read that threw', {}, mal => { mal.script.whoami = () => { throw new TypeError('Load failed') } }, 'ERROR'],
    ['a refusal', {}, mal => { mal.script.list = () => answerOf('', { status: 429, retryAfter: 90 }) }, 'PAUSED'],
  ]

  // Mutations: leave the medium out of any one of these answers, and a book's state lands on the video row's cache
  // entity.
  test.each(unanswered)('answers %s under the book ids', async (_what, options, arrange, state) => {
    const mal = setup(options)
    arrange(mal)
    mal.holdNextWait()
    expect((await watchAs(mal.target, MONSTER_URI, 'BOOK').next()).data.tracking)
      .toMatchObject({ _id: `tracking:book:${MONSTER_URI}`, answers: [{ _id: `answer:mal:book:${MONSTER_URI}`, state }] })
  })

  test.each(unanswered)('a BOOK list answers %s under the book ids', async (_what, options, arrange, state) => {
    const mal = setup(options)
    arrange(mal)
    mal.holdNextWait()
    expect(await listsAs(mal.target, 'BOOK')).toMatchObject({ _id: 'book:viewerLists', lists: [{ _id: 'list:book:mal', state }] })
  })

  test('the PAUSED said before a read the pause holds back keeps the book ids, for a media and for the list', async () => {
    const { target, script, holdNextWait } = setup()
    script.list = () => answerOf('', { status: 429, retryAfter: 90 })
    holdNextWait()
    expect((await firstAs(target, MONSTER_URI, 'BOOK')).state).toBe('PAUSED')

    expect((await watchAs(target, BERSERK_URI, 'BOOK').next()).data.tracking)
      .toMatchObject({ _id: `tracking:book:${BERSERK_URI}`, answers: [{ _id: `answer:mal:book:${BERSERK_URI}`, state: 'PAUSED' }] })
    expect(await listsAs(target, 'BOOK')).toMatchObject({ _id: 'book:viewerLists', lists: [{ _id: 'list:book:mal', state: 'PAUSED' }] })
  })
})

test('an automatic pause checks the live Watching list and refuses a deleted, edited or moved entry', async () => {
  const row = { ...AIR_GEAR, anime_id: 857, status: 1, updated_at: 1_600_000_000, is_rewatching: 0, num_watched_episodes: 2 }
  for (const change of ['removed', 'edited', 'completed', 'unchanged']) {
    const { target, state, writes } = setup({ rows: [row] })
    const entry = (await first(target, AIR)).entry
    if (change === 'removed') state.rows.delete(857)
    if (change === 'edited') state.rows.set(857, { ...row, num_watched_episodes: 3 })
    if (change === 'completed') state.rows.set(857, { ...row, status: 2 })
    const result = await yogaClient(target).mutation(SAVE_LIST_ENTRY_DOCUMENT, {
      input: { uri: AIR, trackers: ['mal'], entry: { status: 'PAUSED' }, autoPause: {
        id: entry._id, updatedAt: entry.updatedAt, progress: entry.progress,
      } },
    }).toPromise()
    expect(result.data.saveListEntry[0].outcome).toBe(change === 'unchanged' ? 'SAVED' : 'REFUSED')
    if (change === 'unchanged') expect(writes()[0]?.steps).toEqual([{ kind: 'edit', fields: { anime_id: 857, status: 3 } }])
    else expect(writes()).toEqual([])
  }
})

test('an automatic pause rechecks Watching after waiting for a previous save', async () => {
  const row = { ...AIR_GEAR, anime_id: 857, status: 1, updated_at: 1_600_000_000, is_rewatching: 0, num_watched_episodes: 2 }
  const { target, state, waits, holdNextWait, writes } = setup({ rows: [row, COWBOY_BEBOP] })
  const entry = (await first(target, AIR)).entry
  expect(await save(target, BEBOP, { score: 80 })).toMatchObject({ outcome: 'SAVED' })
  const release = holdNextWait()
  const pending = yogaClient(target).mutation(SAVE_LIST_ENTRY_DOCUMENT, {
    input: { uri: AIR, trackers: ['mal'], entry: { status: 'PAUSED' }, autoPause: {
      id: entry._id, updatedAt: entry.updatedAt, progress: entry.progress,
    } },
  }).toPromise()
  try {
    await vi.waitFor(() => expect(waits).toContain(WRITE_GAP_MS))
    state.rows.set(857, { ...row, num_watched_episodes: 3 })
  } finally { release() }
  expect((await pending).data.saveListEntry[0].outcome).toBe('REFUSED')
  expect(writes()).toHaveLength(1)
})
