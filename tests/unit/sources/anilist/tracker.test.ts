// The AniList tracker served the way every provider is, over a fake session that answers with AniList's
// own answers (./list-fixtures.ts says which were recorded), and asked the questions the app asks it.
import { afterEach, describe, expect, test, vi } from 'vite-plus/test'

import type { AnilistEntry } from '../../../../src/sources/anilist/list-api'
import type { SessionRateLimit, SessionRequest, SessionResponse } from '../../../../src/sources/anilist/session-page'
import type { CatalogLookup } from '../../../../src/tracking/identity'
import type { SiteSessionResult } from '../../../../src/tracking/site-session'

import { TIMEOUT_AFTER_429_MS } from '../../../../src/sources/anilist/pacing'
import { LIST_MEMORY_MS, READ_MEMORY_MS, anilistTrackerResolvers } from '../../../../src/sources/anilist/tracker-resolvers'
import { RETRY_MS } from '../../../../src/tracking/collect'
import { DELETE_LIST_ENTRY_DOCUMENT, ENTRY_DETAILS_DOCUMENT, LISTS_DOCUMENT, SAVE_LIST_ENTRY_DOCUMENT, TRACKING_DOCUMENT } from '../../../../src/worker/tracking-document'
import { providerServer, subscribe, yogaClient } from '../../worker/yoga-client'
import {
  AIRING_LIST_ENTRY, FINISHED_LIST_ENTRY, FRIEREN, FRIEREN_ENTRY, GATE_REFUSED_BODY, LISTED_BODY, MONSTER, MONSTER_ENTRY, MONSTER_LIST_MEDIA, NOT_LISTED_BODY,
  NO_MEDIA_ENTRY, NO_MEDIA_RECORDED, NO_MEDIA_TRACKING, SIGNED_OUT_BODY, VIEWER, listBody,
} from './list-fixtures'
import { inEnglish } from '../../in-english'

const ROWS = [
  { mal: 52991, anilist: 154587, kitsu: 46474, anidb: 17617 },
  { mal: 59978, anilist: 182255, kitsu: 49240, anidb: 19018 },
]
const catalog: CatalogLookup = { lookup: (origin, id) => ROWS.find(row => row[origin] === id) }

const NO_LIMIT: SessionRateLimit = { limit: null, remaining: null, reset: null, retryAfter: null }
const response = (body: unknown, status = 200, rateLimit: Partial<SessionRateLimit> = {}): SessionResponse =>
  ({ status, body: body as SessionResponse['body'], rateLimit: { ...NO_LIMIT, ...rateLimit } })

type Answer = (variables: Record<string, unknown>) => SessionResponse | 'not-connected' | Promise<SessionResponse | 'not-connected'>

/** A session answering each operation from `script`, recording what it was asked. */
const fakeSession = (script: Record<string, Answer>) => {
  const asked: { operation: string, variables: Record<string, unknown>, query: string }[] = []
  const listeners = new Set<() => void>()
  const returns = new Set<() => void>()
  const call = vi.fn(async (method: string, { query, variables = {} }: SessionRequest): Promise<SiteSessionResult<SessionResponse>> => {
    if (method !== 'graphql') throw new Error(`anilist.co's page serves no ${method}`)
    const operation = /(?:query|mutation) (\w+)/.exec(query)?.[1] ?? 'anonymous'
    asked.push({ operation, variables, query })
    const answer = await script[operation]?.(variables) ?? response({ errors: [{ message: `no answer scripted for ${operation}`, status: 500 }] }, 500)
    return answer === 'not-connected' ? { kind: 'not-connected' } : { kind: 'response', response: answer }
  })
  // the page attached again on the next call, as the session frame's reattach does
  const reattach = vi.fn(async () => {})
  return {
    session: {
      call, reattach,
      onChange: (listener: () => void, returned?: () => void) => {
        listeners.add(listener)
        if (returned) returns.add(returned)
        return () => {
          listeners.delete(listener)
          if (returned) returns.delete(returned)
        }
      },
    },
    returned: () => { for (const listener of returns) listener() },
    reattach,
    script,
    asked,
    operations: () => asked.map(({ operation }) => operation),
    /** the session changed under the tracker: a sign in */
    changed: () => { for (const listener of listeners) listener() },
  }
}

/**
 * `holdWaits` keeps every pacer wait pending until `release`, as real time would; `drift` moves the
 * clock on by that much each time the tracker reads it.
 */
const setup = (script: Record<string, Answer>, { holdWaits = false, drift = 0, catalogue = async () => catalog } = {}) => {
  let at = 1_790_000_000_000
  const waits: number[] = []
  const held: (() => void)[] = []
  const fake = fakeSession(script)
  const resolvers = anilistTrackerResolvers({
    now: () => (at += drift) - drift,
    wait: async ms => {
      waits.push(ms)
      if (holdWaits) await new Promise<void>(resolve => held.push(resolve))
      at += ms
    },
  })
  const target = providerServer('anilist', resolvers, { catalog: catalogue, session: () => fake.session })
  return { ...fake, target, waits, now: () => at, advance: (ms: number) => { at += ms }, release: () => held.shift()?.() }
}

const live: { close: () => void }[] = []
afterEach(() => { while (live.length) live.pop()!.close() })

const watch = (target: ReturnType<typeof setup>['target'], uri: string) => {
  const subscription = subscribe(target, TRACKING_DOCUMENT, { input: { uri } })
  live.push(subscription)
  return subscription
}

const answerOf = (result: any) => result.data.tracking.answers[0]

const save = (target: ReturnType<typeof setup>['target'], uri: string, entry: Record<string, unknown>) =>
  yogaClient(target).mutation(SAVE_LIST_ENTRY_DOCUMENT, { input: { uri, trackers: ['anilist'], entry } }).toPromise()

const remove = (target: ReturnType<typeof setup>['target'], uri: string) =>
  yogaClient(target).mutation(DELETE_LIST_ENTRY_DOCUMENT, { input: { uri, trackers: ['anilist'] } }).toPromise()

describe('what the AniList tracker answers', () => {
  test("LISTED with the viewer's own entry, their account and their score format", async () => {
    const { target, asked } = setup({ StubTracking: () => response(LISTED_BODY) })

    const answer = answerOf(await watch(target, 'ag:(anilist:154587,cr:GG5H5XQX4)').next())

    expect(asked).toMatchObject([{ operation: 'StubTracking', variables: { mediaId: 154587 } }])
    expect(answer).toMatchObject({
      state: 'LISTED',
      tracker: { id: 'anilist', name: 'AniList', signedIn: true, account: 'viewer', canWrite: true, scoreScale: 'POINT_10_DECIMAL' },
      entry: { _id: 'anilist:398761234', mediaUri: 'anilist:154587', status: 'WATCHING', progress: 12, score: 85, episodeCount: 28 },
    })
  })

  test("NOT_LISTED when the viewer has no entry for it, with AniList's own episode count", async () => {
    const { target } = setup({ StubTracking: () => response(NOT_LISTED_BODY) })
    expect(answerOf(await watch(target, 'ag:(anilist:154587)').next()))
      .toMatchObject({ state: 'NOT_LISTED', entry: null, episodeCount: 28, tracker: { signedIn: true } })
  })

  test('SIGNED_OUT, and takes no writes, when anilist.co answers the session 401', async () => {
    const { target } = setup({ StubTracking: () => response(SIGNED_OUT_BODY, 401) })
    expect(answerOf(await watch(target, 'ag:(anilist:154587)').next()))
      .toMatchObject({ state: 'SIGNED_OUT', entry: null, tracker: { signedIn: false, canWrite: false, account: null } })
  })

  // APP-1221: the owner's tracker showed "AniList answered 403: Forbidden. (Use graphql subdomain); Forbidden. (Use
  // graphql subdomain)", the gate's words for a session cookie gone from the page. Mutation: drop the reattach.
  test('a session the gate refused gets the page attached again and is asked once more: LISTED when the new copy holds', async () => {
    const events: string[] = []
    const { target, reattach } = setup({
      StubTracking: () => {
        events.push('ask')
        return events.includes('reattach') ? response(LISTED_BODY) : response(GATE_REFUSED_BODY, 403)
      },
    })
    reattach.mockImplementation(async () => { events.push('reattach') })

    expect(answerOf(await watch(target, 'ag:(anilist:154587)').next())).toMatchObject({ state: 'LISTED', tracker: { signedIn: true } })
    expect(events).toEqual(['ask', 'reattach', 'ask'])
  })

  // Mutation: let the gate's 403 through as an error, which is what the owner saw.
  test("SIGNED_OUT, not AniList's 403, when the gate refuses the session after the page is attached again", async () => {
    const { target, reattach, operations } = setup({ StubTracking: () => response(GATE_REFUSED_BODY, 403) })

    const answer = answerOf(await watch(target, 'ag:(anilist:154587)').next())
    expect(answer).toMatchObject({ state: 'SIGNED_OUT', error: null, tracker: { signedIn: false, canWrite: false } })
    expect(reattach).toHaveBeenCalledTimes(1)
    expect(operations()).toEqual(['StubTracking', 'StubTracking'])
  })

  // Mutation: reattach on every refusal, and a page of titles loads the frame once per title.
  test('the page is not attached again until an answer shows the session back', async () => {
    let gate = true
    const { target, reattach, operations } = setup({ StubTracking: () => gate ? response(GATE_REFUSED_BODY, 403) : response(LISTED_BODY) })

    expect(answerOf(await watch(target, 'ag:(anilist:154587)').next()).state).toBe('SIGNED_OUT')
    expect(answerOf(await watch(target, 'ag:(anilist:182255)').next()).state).toBe('SIGNED_OUT')
    expect(reattach, 'one reattach for the lapse').toHaveBeenCalledTimes(1)
    expect(operations(), 'the first read asked twice, the second once and signed out at once').toEqual(['StubTracking', 'StubTracking', 'StubTracking'])

    gate = false
    expect(answerOf(await watch(target, 'ag:(anilist:182255,mal:59978)').next()).state).toBe('LISTED')
    gate = true
    expect(answerOf(await watch(target, 'ag:(anilist:154587,cr:GG5H5XQX4)').next()).state).toBe('SIGNED_OUT')
    expect(reattach, 'a lapse after the session came back is attached again').toHaveBeenCalledTimes(2)
  })

  // Mutations: sign out a read whose refusal was sent before the reattach ended and read after it, as if it were a
  // second lapse (sent before it ended); start a reattach per refused read rather than share the one on its way
  // (read while it runs).
  test.each([
    ['sent before it ended and read after it', false],
    ['read while it runs', true],
  ])('reads refused at the same time share one reattach and are each asked again: the second refusal %s', async (_timing, whileItRuns) => {
    let gate = true
    let firstSends = 0
    let bothSent!: () => void
    let ended!: () => void
    const sent = new Promise<void>(resolve => { bothSent = resolve })
    const reattachEnded = new Promise<void>(resolve => { ended = resolve })
    const { target, reattach, operations } = setup({
      StubTracking: async () => {
        if (!gate) return response(LISTED_BODY)
        if (++firstSends === 2) {
          bothSent()
          if (!whileItRuns) {
            await reattachEnded
            await new Promise(resolve => setTimeout(resolve))
          }
        }
        return response(GATE_REFUSED_BODY, 403)
      },
    })
    reattach.mockImplementation(async () => {
      await sent
      if (whileItRuns) await new Promise(resolve => setTimeout(resolve, 20))
      gate = false
      ended()
    })

    const answers = await Promise.all([watch(target, 'ag:(anilist:154587)').next(), watch(target, 'ag:(anilist:182255)').next()])
    expect(answers.map(answer => answerOf(answer).state)).toEqual(['LISTED', 'LISTED'])
    expect(reattach).toHaveBeenCalledTimes(1)
    expect(operations()).toHaveLength(4)
  })

  // Mutation: end the lapse on any answer, and a 429 between two refusals buys a second reattach of the same cookies.
  test('a rate limit says nothing of the session: one reattach for a lapse with a 429 inside it', async () => {
    let calls = 0
    const { target, reattach } = setup({
      StubTracking: () => ++calls === 2
        ? response({ errors: [{ message: 'Too Many Requests.', status: 429 }], data: null }, 429)
        : response(GATE_REFUSED_BODY, 403),
    })

    expect(answerOf(await watch(target, 'ag:(anilist:154587)').next()).state).toBe('PAUSED')
    expect(answerOf(await watch(target, 'ag:(anilist:182255)').next()).state).toBe('SIGNED_OUT')
    expect(reattach).toHaveBeenCalledTimes(1)
  })

  // Mutation: keep the lapse past a sign in, and the next lapse of the new copy is signed out with no reattach.
  test('a sign in ends a lapse: the next refusal gets the page attached again', async () => {
    let gate = true
    const { target, reattach, changed } = setup({ StubTracking: () => gate ? response(GATE_REFUSED_BODY, 403) : response(LISTED_BODY) })
    reattach.mockImplementation(async () => { if (reattach.mock.calls.length === 2) gate = false })

    expect(answerOf(await watch(target, 'ag:(anilist:154587)').next()).state).toBe('SIGNED_OUT')
    changed()
    expect(answerOf(await watch(target, 'ag:(anilist:182255)').next()).state).toBe('LISTED')
    expect(reattach).toHaveBeenCalledTimes(2)
  })

  // Mutation: let a failed reattach reject the read, and a page that could not attach again ends in ERROR.
  test('a reattach that failed still has the read asked again', async () => {
    let calls = 0
    const { target, reattach } = setup({ StubTracking: () => ++calls === 1 ? response(GATE_REFUSED_BODY, 403) : response(LISTED_BODY) })
    reattach.mockRejectedValueOnce(new Error('FKN is not reachable'))

    expect(answerOf(await watch(target, 'ag:(anilist:154587)').next()).state).toBe('LISTED')
    expect(reattach).toHaveBeenCalledTimes(1)
  })

  test('SIGNED_OUT when the viewer never connected AniList here', async () => {
    const { target } = setup({ StubTracking: () => 'not-connected' })
    expect(answerOf(await watch(target, 'ag:(anilist:154587)').next()).state).toBe('SIGNED_OUT')
  })

  test('finds the AniList entry of a media known by its MyAnimeList id alone', async () => {
    const { target, asked } = setup({ StubTracking: () => response(LISTED_BODY) })
    expect(answerOf(await watch(target, 'ag:(mal:52991)').next()).state).toBe('LISTED')
    expect(asked[0]!.variables).toEqual({ mediaId: 154587 })
  })

  test('AMBIGUOUS with both ids when the media names two AniList ids, and asks and writes nothing', async () => {
    const { target, asked } = setup({ StubTracking: () => response(LISTED_BODY) })
    const uri = 'ag:(anilist:154587,anilist:182255)'

    expect(answerOf(await watch(target, uri).next())).toMatchObject({ state: 'AMBIGUOUS', candidates: ['anilist:154587', 'anilist:182255'] })
    const saved = await save(target, uri, { progress: 1 })
    expect(saved.data.saveListEntry).toMatchObject([{ tracker: 'anilist', outcome: 'REFUSED' }])
    expect(saved.data.saveListEntry[0].error).toEqual(inEnglish(expect.stringContaining('anilist:154587 and anilist:182255')))
    expect(asked).toEqual([])
  })

  // a cluster that welded season 1's AniList id to season 2's MyAnimeList id, which stub's own tracker
  // answers AMBIGUOUS: keyed on its own AniList id, a save would land on the other season's entry
  test('AMBIGUOUS where stub\'s own tracker is, even with an AniList id of its own, and asks and writes nothing', async () => {
    const { target, asked } = setup({ StubTracking: () => response(LISTED_BODY) })
    const uri = 'ag:(anilist:154587,mal:59978,cr:GG5H5XQX4)'

    expect(answerOf(await watch(target, uri).next())).toMatchObject({ state: 'AMBIGUOUS', candidates: ['anilist:154587', 'mal:59978'] })
    expect((await save(target, uri, { progress: 5 })).data.saveListEntry).toMatchObject([{ tracker: 'anilist', outcome: 'REFUSED' }])
    expect((await remove(target, uri)).data.deleteListEntry).toMatchObject([{ tracker: 'anilist', outcome: 'REFUSED' }])
    expect(asked).toEqual([])
  })

  test('the control: an AniList id beside a MyAnimeList id of the same run reads and writes', async () => {
    const saved = { ...FRIEREN_ENTRY, progress: 5, media: FRIEREN }
    const { target, asked } = setup({
      StubTracking: () => response(LISTED_BODY),
      StubSaveListEntry: () => response({ data: { SaveMediaListEntry: saved } }),
    })
    const uri = 'ag:(anilist:154587,mal:52991,cr:GG5H5XQX4)'

    expect(answerOf(await watch(target, uri).next()).state).toBe('LISTED')
    expect((await save(target, uri, { progress: 5 })).data.saveListEntry).toMatchObject([{ tracker: 'anilist', outcome: 'SAVED' }])
    expect(asked.slice(0, 2).map(({ operation, variables }) => [operation, variables])).toEqual([
      ['StubTracking', { mediaId: 154587 }],
      ['StubSaveListEntry', { mediaId: 154587, progress: 5 }],
    ])
  })

  test('NO_ID for a media no AniList id reaches', async () => {
    const { target, asked } = setup({})
    expect(answerOf(await watch(target, 'ag:(cr:GG5H5XQX4)').next()).state).toBe('NO_ID')
    expect(asked).toEqual([])
  })

  test('NO_ID for a media that names no catalogue id, without waiting on the catalogue', async () => {
    const { target } = setup({}, { catalogue: () => new Promise<CatalogLookup>(() => {}) })
    expect(answerOf(await watch(target, 'ag:(jw:1)').next(1_000)).state).toBe('NO_ID')
  })

  test('a read whose fetch got no answer says AniList could not be reached, and any other throw keeps its words', async () => {
    const unreached = setup({ StubTracking: () => { throw new TypeError('Failed to fetch') } }, { holdWaits: true })
    expect(answerOf(await watch(unreached.target, 'ag:(anilist:154587)').next())).toMatchObject({ state: 'ERROR', error: inEnglish('Could not reach AniList, retrying') })
    const broken = setup({ StubTracking: () => { throw new Error('anilist.co did not answer within 30 s') } }, { holdWaits: true })
    expect(answerOf(await watch(broken.target, 'ag:(anilist:154587)').next())).toMatchObject({ state: 'ERROR', error: 'anilist.co did not answer within 30 s' })
  })

  test('a read that failed is read again on its own after RETRY_MS, and nothing is asked before', async () => {
    let calls = 0
    const { target, waits, release } = setup({
      StubTracking: () => ++calls === 1 ? response({ errors: [{ message: 'Bad Gateway', status: 502 }] }, 502) : response(LISTED_BODY),
    }, { holdWaits: true })
    const tracking = watch(target, 'ag:(anilist:154587)')

    expect(answerOf(await tracking.next())).toMatchObject({ state: 'ERROR', tracker: { canWrite: false } })
    await expect(tracking.next(100)).rejects.toThrow('no payload')
    expect(waits).toEqual([RETRY_MS])
    expect(calls).toBe(1)

    release()
    expect(answerOf(await tracking.next())).toMatchObject({ state: 'LISTED', tracker: { account: 'viewer', canWrite: true } })
    expect(calls).toBe(2)
  })

  test('reads again once the viewer signed in', async () => {
    const { target, script, changed } = setup({ StubTracking: () => response(SIGNED_OUT_BODY, 401) })
    const tracking = watch(target, 'ag:(anilist:154587)')
    expect(answerOf(await tracking.next()).state).toBe('SIGNED_OUT')

    script.StubTracking = () => response(LISTED_BODY)
    changed()
    expect(answerOf(await tracking.next())).toMatchObject({ state: 'LISTED', tracker: { account: 'viewer' } })
  })

  test('a late title answer cannot restore the previous viewer or their progress', async () => {
    const pending = Promise.withResolvers<SessionResponse>()
    const { target, script, changed, operations } = setup({ StubTracking: () => pending.promise })
    const tracking = watch(target, 'anilist:154587')
    await vi.waitFor(() => expect(operations()).toEqual(['StubTracking']))
    script.StubTracking = () => 'not-connected'
    changed()
    pending.resolve(response(LISTED_BODY))
    expect(answerOf(await tracking.next())).toMatchObject({
      state: 'SIGNED_OUT', tracker: { account: null, signedIn: false, canWrite: false }, entry: null,
    })
    expect(operations()).toEqual(['StubTracking', 'StubTracking'])
  })
})

describe('what the AniList tracker writes', () => {
  test('only the lookup can be repeated if an attached page changes during an edit', async () => {
    const { target, session, operations } = setup({
      StubSaveListEntry: () => response({ data: { SaveMediaListEntry: FRIEREN_ENTRY } }),
      StubListEntryId: () => response({ data: { Media: { id: 154587, mediaListEntry: { id: FRIEREN_ENTRY.id } } } }),
      StubDeleteListEntry: () => response({ data: { DeleteMediaListEntry: { deleted: true } } }),
    })
    await save(target, 'anilist:154587', { progress: 1 })
    await remove(target, 'anilist:154587')
    expect(operations()).toEqual(['StubSaveListEntry', 'StubListEntryId', 'StubDeleteListEntry'])
    expect(session.call).toHaveBeenNthCalledWith(1, 'graphql', expect.anything(), { once: true })
    expect(session.call).not.toHaveBeenNthCalledWith(2, 'graphql', expect.anything(), { once: true })
    expect(session.call).toHaveBeenNthCalledWith(3, 'graphql', expect.anything(), { once: true })
  })

  test('a save goes as SaveMediaListEntry, mapped, and the open answer reads again', async () => {
    const saved = { ...FRIEREN_ENTRY, status: 'COMPLETED', progress: 28, scoreRaw: 90, media: FRIEREN }
    const { target, asked, operations } = setup({
      StubTracking: () => response(LISTED_BODY),
      StubSaveListEntry: () => response({ data: { SaveMediaListEntry: saved } }),
    })
    const tracking = watch(target, 'ag:(anilist:154587)')
    await tracking.next()

    const result = await save(target, 'ag:(anilist:154587)', { status: 'COMPLETED', progress: 28, score: 90 })

    expect(asked.find(({ operation }) => operation === 'StubSaveListEntry')!.variables)
      .toEqual({ mediaId: 154587, status: 'COMPLETED', progress: 28, scoreRaw: 90 })
    expect(result.data.saveListEntry).toMatchObject([{ tracker: 'anilist', outcome: 'SAVED', entry: { status: 'COMPLETED', progress: 28, score: 90 } }])
    await tracking.next()
    expect(operations()).toEqual(['StubTracking', 'StubSaveListEntry', 'StubTracking'])
  })

  test('a save while signed out is refused, saying so', async () => {
    const { target } = setup({ StubSaveListEntry: () => response(SIGNED_OUT_BODY, 401) })
    expect((await save(target, 'ag:(anilist:154587)', { progress: 1 })).data.saveListEntry)
      .toMatchObject([{ outcome: 'REFUSED', error: inEnglish('Sign in to AniList to save to it') }])
  })

  test('a save waiting for the catalogue cannot run on the next session', async () => {
    const lookup = Promise.withResolvers<typeof catalog>()
    const catalogue = vi.fn(() => lookup.promise)
    const { target, changed, operations } = setup({
      StubSaveListEntry: () => response({ data: { SaveMediaListEntry: FRIEREN_ENTRY } }),
    }, { catalogue })
    const saving = save(target, 'mal:52991', { progress: 1 })
    await vi.waitFor(() => expect(catalogue).toHaveBeenCalledOnce())
    changed()
    lookup.resolve(catalog)
    expect((await saving).data.saveListEntry).toMatchObject([{ outcome: 'REFUSED' }])
    expect(operations()).toEqual([])
  })

  test('a save waiting for AniList’s rate limit stays with the session that queued it', async () => {
    const { target, changed, waits, release, operations } = setup({
      StubTracking: () => response(LISTED_BODY, 200, { remaining: 1 }),
      StubSaveListEntry: () => response({ data: { SaveMediaListEntry: FRIEREN_ENTRY } }),
    }, { holdWaits: true })
    const open = watch(target, 'anilist:154587')
    expect(answerOf(await open.next()).state).toBe('LISTED')
    open.close()
    const saving = save(target, 'anilist:154587', { progress: 1 })
    await vi.waitFor(() => expect(waits).toHaveLength(1))
    changed()
    release()
    expect((await saving).data.saveListEntry).toMatchObject([{ outcome: 'REFUSED' }])
    expect(operations()).toEqual(['StubTracking'])
    expect((await save(target, 'anilist:154587', { progress: 2 })).data.saveListEntry).toMatchObject([{ outcome: 'SAVED' }])
  })

  test('a delete never carries an entry id from a previous viewer into a new session', async () => {
    const lookup = Promise.withResolvers<SessionResponse>()
    const { target, changed, operations } = setup({
      StubListEntryId: () => lookup.promise,
      StubDeleteListEntry: () => response({ data: { DeleteMediaListEntry: { deleted: true } } }),
    })
    const removing = remove(target, 'anilist:154587')
    await vi.waitFor(() => expect(operations()).toEqual(['StubListEntryId']))
    changed()
    lookup.resolve(response({ data: { Media: { id: 154587, mediaListEntry: { id: 398761234 } } } }))
    expect((await removing).data.deleteListEntry).toMatchObject([{ outcome: 'REFUSED' }])
    expect(operations()).toEqual(['StubListEntryId'])
  })

  test("a delete looks the entry's own id up and deletes that", async () => {
    const { target, asked } = setup({
      StubListEntryId: () => response({ data: { Media: { id: 154587, mediaListEntry: { id: 398761234 } } } }),
      StubDeleteListEntry: () => response({ data: { DeleteMediaListEntry: { deleted: true } } }),
    })
    expect((await remove(target, 'ag:(anilist:154587)')).data.deleteListEntry).toMatchObject([{ tracker: 'anilist', outcome: 'SAVED' }])
    expect(asked.map(({ operation, variables }) => [operation, variables])).toEqual([
      ['StubListEntryId', { mediaId: 154587 }],
      ['StubDeleteListEntry', { id: 398761234 }],
    ])
  })

  test('a delete of nothing listed is done, and deletes nothing', async () => {
    const { target, operations } = setup({ StubListEntryId: () => response({ data: { Media: { id: 154587, mediaListEntry: null } } }) })
    expect((await remove(target, 'ag:(anilist:154587)')).data.deleteListEntry).toMatchObject([{ outcome: 'SAVED' }])
    expect(operations()).toEqual(['StubListEntryId'])
  })
})

describe('one AniList entry editor', () => {
  const Viewer = {
    ...VIEWER, mediaListOptions: {
      ...VIEWER.mediaListOptions, animeList: { customLists: ['Revisit', 'Weekend'] }, mangaList: { customLists: ['Books'] },
    },
  }
  const entry = { ...FRIEREN_ENTRY, userId: VIEWER.id, mediaId: FRIEREN.id, private: true, notes: 'Personal', customLists: { Weekend: true, Revisit: false } }
  const Media = { ...FRIEREN, type: 'ANIME', mediaListEntry: entry, isFavourite: false, isFavouriteBlocked: false }
  const listed = { data: { Viewer, Media } }
  const saved = { data: { SaveMediaListEntry: { ...entry, media: Media } } }
  const toggled = { data: { ToggleFavourite: { __typename: 'Favourites' } } }
  const video = { uri: 'anilist:154587', trackers: ['anilist'] }
  const editId = 'anilist:' + entry.id
  type Target = ReturnType<typeof setup>['target']
  const details = async (target: Target, input: Record<string, unknown> = {}) => {
    const opened = subscribe(target, ENTRY_DETAILS_DOCUMENT, { input: { ...video, details: true, ...input } })
    try {
      return answerOf(await opened.next())
    } finally {
      opened.close()
    }
  }
  const edit = async (target: Target, change: Record<string, unknown>, input: Record<string, unknown> = {}) => {
    const reply = await yogaClient(target).mutation(SAVE_LIST_ENTRY_DOCUMENT, {
      input: { ...video, editId, entry: change, ...input },
    }).toPromise()
    expect(reply.error).toBeUndefined()
    return reply.data.saveListEntry[0].outcome
  }

  test('only a single selected provider receives a fresh editor read, isolated from ordinary reads', async () => {
    const { target, asked } = setup({ StubTracking: () => response(listed) })
    const hidden = { notes: null, isPrivate: null, customLists: null, availableLists: null, favorite: null }
    for (const input of [{ details: false }, { trackers: null }, { trackers: ['mal'] }, { trackers: ['anilist', 'mal'] }]) {
      expect((await details(target, input)).entry).toMatchObject(hidden)
    }
    expect(asked).toHaveLength(1)
    expect(asked[0]!.query).not.toMatch(/\b(notes|customLists|isFavourite)\b/)
    expect((await details(target)).entry).toMatchObject({
      notes: 'Personal', isPrivate: true, customLists: ['Weekend'], availableLists: ['Revisit', 'Weekend'], favorite: false,
    })
    expect(asked[1]!.query).toContain('animeList { customLists }')
    expect((await details(target, { details: false })).entry).toMatchObject(hidden)
    expect(asked).toHaveLength(2)
  })

  const book = { uri: 'anilist:30001', medium: 'BOOK', editId: 'anilist:' + MONSTER_ENTRY.id }
  const manga = {
    ...MONSTER, isFavourite: true, isFavouriteBlocked: false,
    mediaListEntry: { ...MONSTER_ENTRY, mediaId: MONSTER.id, userId: VIEWER.id, notes: null, customLists: { Books: false } },
  }

  test('a book uses manga choices and distinguishes a known empty note and list from unavailable fields', async () => {
    const { target, asked } = setup({ StubTracking: () => response({ data: { Viewer, Media: manga } }) })
    expect((await details(target, { uri: book.uri, medium: book.medium })).entry).toMatchObject({
      notes: '', isPrivate: false, customLists: [], availableLists: ['Books'], favorite: true, progressVolumes: 5,
    })
    expect(asked[0]!.query).toContain('mangaList { customLists }')
  })

  test.each([{ Revisit: 1 }, { Missing: true }, ['Revisit']])('unknown membership stays unavailable %#', async customLists => {
    const media = { ...Media, isFavouriteBlocked: true, mediaListEntry: { ...entry, private: null, customLists } }
    const { target } = setup({ StubTracking: () => response({ data: { Viewer, Media: media } }) })
    expect((await details(target)).entry).toMatchObject({ customLists: null, favorite: null, isPrivate: null, notes: 'Personal' })
  })

  test('a mismatched title, medium or account never supplies editor fields', async () => {
    for (const media of [{ ...Media, id: 7 }, { ...Media, type: 'MANGA' }, { ...Media, mediaListEntry: { ...entry, userId: 7 } }]) {
      const { target } = setup({ StubTracking: () => response({ data: { Viewer, Media: media } }) }, { holdWaits: true })
      expect(await details(target)).toMatchObject({ state: 'ERROR', entry: null })
    }
  })

  test('notes and lists only use the entry id, and omit untouched fields and other personal data', async () => {
    const { target, asked, session } = setup({
      StubEditCheck: () => response(listed),
      StubSaveListEntry: () => response(saved),
    })
    const notes = '  raw note\n  '
    expect(await edit(target, { notes, customLists: ['Revisit'] }, { previousLists: ['Weekend'] })).toBe('SAVED')
    expect(asked.map(a => a.variables)).toEqual([{ mediaId: FRIEREN.id }, { id: entry.id, notes, customLists: ['Revisit'] }])
    expect(asked[0]!.query).toContain('animeList { customLists }')
    expect(asked[0]!.query).not.toContain('notes')
    expect(asked[1]!.query).not.toContain(notes)
    expect(session.call).toHaveBeenLastCalledWith('graphql', expect.objectContaining({ noRetry: true }), { once: true })
  })

  test('the checkboxes change only the chosen lists when a second tab has edited membership', async () => {
    const { target, asked } = setup({
      StubEditCheck: () => response(listed),
      StubSaveListEntry: () => response(saved),
    })
    // Weekend was selected elsewhere after the form opened without any memberships.
    expect(await edit(target, { customLists: ['Revisit'] }, { previousLists: [] })).toBe('SAVED')
    expect(asked[1]?.variables).toEqual({ id: entry.id, customLists: ['Weekend', 'Revisit'] })
    // Revisit was removed elsewhere while the viewer unchecked Weekend.
    expect(await edit(target, { customLists: ['Revisit'] }, { previousLists: ['Weekend', 'Revisit'] })).toBe('SAVED')
    expect(asked[3]?.variables).toEqual({ id: entry.id, customLists: [] })
    expect(await edit(target, { customLists: [] })).toBe('REFUSED')
  })

  test('never falls back to adding by title for missing, mismatched or retired list entries', async () => {
    for (const data of [
      { Viewer: null, Media }, { Viewer: { ...Viewer, id: 1 }, Media },
      { Viewer, Media: { ...Media, id: 7 } }, { Viewer, Media: { ...Media, type: 'MANGA' } },
      ...[null, { ...entry, id: 9 }, { ...entry, userId: 1 }, { ...entry, mediaId: 7 }].map(mediaListEntry =>
        ({ Viewer, Media: { ...Media, mediaListEntry } })),
    ]) {
      const { target, operations } = setup({ StubEditCheck: () => response({ data }), StubSaveListEntry: () => response(saved) })
      expect(await edit(target, { rewatchCount: 3 })).toBe('REFUSED')
      expect(operations()).toEqual(['StubEditCheck'])
    }
  })

  test('refuses a change to another viewer even if the entry ids agree', async () => {
    const { target, operations } = setup({
      StubTracking: () => response(listed),
      StubEditCheck: () => response({ data: {
        Viewer: { ...Viewer, id: 1234 }, Media: { ...Media, mediaListEntry: { ...entry, userId: 1234 } },
      } }),
    })
    await details(target)
    expect(await edit(target, { notes: 'edit' })).toBe('REFUSED')
    expect(operations()).toEqual(['StubTracking', 'StubEditCheck'])
  })

  test('an unknown choice, an invalid flag or an edit not targeting one listed entry sends no mutation', async () => {
    const { target, asked } = setup({ StubEditCheck: () => response(listed), StubSaveListEntry: () => response(saved) })
    for (const change of [
      { customLists: ['Books'] }, { customLists: ['Weekend', 'Weekend'] }, { customLists: null },
      { favorite: true, notes: 'x' }, { favorite: null }, { isPrivate: null }, {},
    ]) expect(await edit(target, change)).toBe('REFUSED')
    for (const input of [{ editId: null }, { editId: 'mal:1' }, { trackers: ['mal', 'anilist'] }]) {
      expect(await edit(target, { notes: 'x' }, input)).toBe('REFUSED')
    }
    expect(asked.every(call => call.operation === 'StubEditCheck')).toBe(true)
  })

  test('a session change while checking the entry retires an edit before it can write', async () => {
    const lookup = Promise.withResolvers<SessionResponse>()
    const { target, changed, operations } = setup({ StubEditCheck: () => lookup.promise, StubSaveListEntry: () => response(saved) })
    const saving = edit(target, { isPrivate: false })
    await vi.waitFor(() => expect(operations()).toEqual(['StubEditCheck']))
    changed()
    lookup.resolve(response(listed))
    expect(await saving).toBe('REFUSED')
    expect(operations()).toEqual(['StubEditCheck'])
  })

  test('an HTTP failure cannot authorize an edit even when accompanied by data', async () => {
    const { target, operations } = setup({ StubEditCheck: () => response(listed, 503), StubSaveListEntry: () => response(saved) })
    expect(await edit(target, { isPrivate: false })).toBe('FAILED')
    expect(operations()).toEqual(['StubEditCheck'])
  })

  test('a mismatched save response or an interrupted write cannot confirm an edit', async () => {
    for (const result of [response({ data: { SaveMediaListEntry: { ...saved.data.SaveMediaListEntry, userId: 42 } } }), response(GATE_REFUSED_BODY, 403)]) {
      const { target, operations, reattach } = setup({ StubEditCheck: () => response(listed), StubSaveListEntry: () => result })
      expect(await edit(target, { isPrivate: false })).not.toBe('SAVED')
      expect(operations()).toEqual(['StubEditCheck', 'StubSaveListEntry'])
      expect(reattach).not.toHaveBeenCalled()
    }
  })

  test.each([false, true])('a favorite toggle uses the right medium and confirms the desired state, book=%s', async isBook => {
    const media = isBook ? manga : Media
    let isFavourite = media.isFavourite
    const { target, asked, operations, session } = setup({
      StubEditCheck: () => response({ data: { Viewer, Media: { ...media, isFavourite } } }),
      StubToggleFavourite: () => { isFavourite = !isFavourite; return response(toggled) },
    })
    const change = { favorite: !isFavourite }
    const input = isBook ? book : {}
    expect(await edit(target, change, input)).toBe('SAVED')
    expect(asked[1]!.variables).toEqual(isBook ? { mangaId: MONSTER.id } : { animeId: FRIEREN.id })
    expect(session.call).toHaveBeenNthCalledWith(2, 'graphql', expect.objectContaining({ noRetry: true }), { once: true })
    expect(await edit(target, change, input)).toBe('SAVED')
    expect(operations()).toEqual(['StubEditCheck', 'StubToggleFavourite', 'StubEditCheck', 'StubEditCheck'])
  })

  test('a second favorite request during the first cannot flip the title back', async () => {
    const pending = Promise.withResolvers<SessionResponse>()
    let isFavourite = false
    const { target, operations } = setup({
      StubEditCheck: () => response({ data: { Viewer, Media: { ...Media, isFavourite } } }),
      StubToggleFavourite: async () => { const reply = await pending.promise; isFavourite = !isFavourite; return reply },
    })
    const saving = edit(target, { favorite: true })
    const next = edit(target, { favorite: true })
    await vi.waitFor(() => expect(operations()).toContain('StubToggleFavourite'))
    pending.resolve(response(toggled))
    await Promise.all([saving, next])
    expect(operations().filter(name => name === 'StubToggleFavourite')).toHaveLength(1)
    expect(isFavourite).toBe(true)
  })

  test('a favorite toggle needs a fresh, readable and writable state', async () => {
    for (const fields of [{ isFavourite: null }, { isFavouriteBlocked: true }]) {
      const { target, operations } = setup({ StubEditCheck: () => response({ data: { Viewer, Media: { ...Media, ...fields } } }) })
      expect(await edit(target, { favorite: true })).toBe('REFUSED')
      expect(operations()).toEqual(['StubEditCheck'])
    }
  })

  test('an uncertain toggle or a failed confirmation never sends a second mutation', async () => {
    for (const reply of [response(GATE_REFUSED_BODY, 403), response({ data: { ToggleFavourite: null } }), response(toggled), response(null, 429)]) {
      const { target, operations, reattach } = setup({ StubEditCheck: () => response(listed), StubToggleFavourite: () => reply })
      expect(await edit(target, { favorite: true })).not.toBe('SAVED')
      expect(operations().filter(name => name === 'StubToggleFavourite')).toHaveLength(1)
      expect(reattach).not.toHaveBeenCalled()
    }
  })
})

describe("AniList's rate limit", () => {
  test('a 429 answers PAUSED, and the answer is read again only once the reset has passed', async () => {
    let calls = 0
    const { target, waits, now } = setup({
      StubTracking: () => ++calls === 1
        ? response({ errors: [{ message: 'Too Many Requests.', status: 429 }] }, 429, { reset: Math.floor(now() / 1_000) + 40, remaining: 0 })
        : response(LISTED_BODY),
    })
    const tracking = watch(target, 'ag:(anilist:154587)')

    const paused = answerOf(await tracking.next())
    expect(paused.state).toBe('PAUSED')
    expect(paused.error).toEqual(inEnglish(`AniList asked stub to wait until ${new Date(now() + 40_000).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`))
    expect(answerOf(await tracking.next()).state).toBe('LISTED')
    expect(waits).toEqual([40_000])
    expect(calls).toBe(2)
  })

  // AniList's usual way to report a failure: an HTTP 200 whose body carries the status
  const BODY_429 = { data: null, errors: [{ message: 'Too Many Requests.', status: 429 }] }
  // a loop that does spin stops at the cap, so the test fails rather than never yielding
  const rateLimitedUpTo = (cap: number, counted: { calls: number }) => () =>
    ++counted.calls <= cap ? response(BODY_429) : response(LISTED_BODY)

  test('a 429 only in the body pauses the same way: each read after it waits the pause out first', async () => {
    const counted = { calls: 0 }
    const { target, waits, release } = setup({ StubTracking: rateLimitedUpTo(20, counted) }, { holdWaits: true })
    const tracking = watch(target, 'ag:(anilist:154587)')

    expect(answerOf(await tracking.next())).toMatchObject({ state: 'PAUSED', error: inEnglish(expect.stringContaining('asked stub to wait until')) })
    await expect(tracking.next(100), 'nothing is asked while the pause holds').rejects.toThrow('no payload')
    expect(counted.calls).toBe(1)
    expect(waits).toEqual([TIMEOUT_AFTER_429_MS])

    release()
    expect(answerOf(await tracking.next()).state).toBe('PAUSED')
    await expect(tracking.next(100)).rejects.toThrow('no payload')
    expect(counted.calls).toBe(2)
    expect(waits).toEqual([TIMEOUT_AFTER_429_MS, TIMEOUT_AFTER_429_MS])
  })

  test('a PAUSED read with no pause left to wait out is asked again like a failed one, never at once', async () => {
    const counted = { calls: 0 }
    // a clock past every pause by the time the tracker looks at it again
    const { target, waits, release } = setup({ StubTracking: rateLimitedUpTo(20, counted) }, { holdWaits: true, drift: TIMEOUT_AFTER_429_MS + 1_000 })
    const tracking = watch(target, 'ag:(anilist:154587)')

    expect(answerOf(await tracking.next()).state).toBe('PAUSED')
    await expect(tracking.next(100)).rejects.toThrow('no payload')
    expect(counted.calls).toBe(1)
    expect(waits).toEqual([RETRY_MS])

    release()
    expect(answerOf(await tracking.next()).state).toBe('PAUSED')
    expect(counted.calls).toBe(2)
    await vi.waitFor(() => expect(waits).toEqual([RETRY_MS, 2 * RETRY_MS]))
  })

  test('a save refused with a 429 fails, saying why, and is not sent again', async () => {
    const { target, operations } = setup({
      StubSaveListEntry: () => response({ errors: [{ message: 'Too Many Requests.', status: 429 }] }, 429, { retryAfter: 60 }),
    })
    const result = await save(target, 'ag:(anilist:154587)', { progress: 3 })
    expect(result.data.saveListEntry).toMatchObject([{ outcome: 'FAILED' }])
    expect(result.data.saveListEntry[0].error).toEqual(inEnglish(expect.stringContaining('asked stub to wait')))
    expect(operations()).toEqual(['StubSaveListEntry'])
  })

  test('with 2 or fewer calls left, the next one waits a minute', async () => {
    const { target, waits } = setup({ StubTracking: () => response(LISTED_BODY, 200, { remaining: 2, limit: 30 }) })
    await watch(target, 'ag:(anilist:154587)').next()
    await watch(target, 'ag:(anilist:182255)').until(result => answerOf(result).state === 'LISTED')
    expect(waits).toEqual([60_000])
  })
})

describe('one read of a media serves every ask for it a short while', () => {
  // one title's address as its modal's sources answer, each growth a new subscription
  const GROWTH = [
    'ag:(anilist:154587)',
    'ag:(anilist:154587,cr:GG5H5XQX4)',
    'ag:(anilist:154587,mal:52991,cr:GG5H5XQX4)',
    'ag:(anilist:154587,mal:52991,cr:GG5H5XQX4,anidb:17617)',
  ]

  const listed = (entry: AnilistEntry | null) => response({ data: { Viewer: VIEWER, Media: { ...FRIEREN, mediaListEntry: entry } } })

  const readOnce = async (target: ReturnType<typeof setup>['target'], uri: string) => {
    const tracking = watch(target, uri)
    const answer = answerOf(await tracking.next())
    tracking.close()
    return answer
  }

  test('one modal whose address grows 3 times reads AniList once, the first growth coming while that read is on its way', async () => {
    let answer!: () => void
    const answered = new Promise<void>(resolve => { answer = resolve })
    const catalogue = vi.fn(async () => catalog)
    const { target, operations } = setup({ StubTracking: async () => { await answered; return response(LISTED_BODY) } }, { catalogue })

    const first = watch(target, GROWTH[0]!)
    await vi.waitFor(() => expect(operations()).toEqual(['StubTracking']))
    first.close()
    const grown = watch(target, GROWTH[1]!)
    // the grown subscription is waiting on the first read before AniList answers it
    await vi.waitFor(() => expect(catalogue).toHaveBeenCalledTimes(2))
    await new Promise(resolve => setTimeout(resolve, 20))
    answer()
    expect(answerOf(await grown.next())).toMatchObject({ state: 'LISTED', entry: { progress: 12 } })
    grown.close()

    for (const uri of GROWTH.slice(2)) expect(await readOnce(target, uri)).toMatchObject({ state: 'LISTED', entry: { progress: 12 } })
    expect(operations()).toEqual(['StubTracking'])
  })

  test('a read answers for READ_MEMORY_MS, then the media is read again', async () => {
    const { target, operations, advance } = setup({ StubTracking: () => response(LISTED_BODY) })

    await readOnce(target, GROWTH[0]!)
    advance(READ_MEMORY_MS - 1)
    await readOnce(target, GROWTH[1]!)
    expect(operations()).toEqual(['StubTracking'])

    advance(1)
    expect((await readOnce(target, GROWTH[2]!)).state).toBe('LISTED')
    expect(operations()).toEqual(['StubTracking', 'StubTracking'])
  })

  test('the asks left waiting on a read that failed share the one read sent again', async () => {
    let fail!: () => void
    const failed = new Promise<void>(resolve => { fail = resolve })
    const catalogue = vi.fn(async () => catalog)
    let calls = 0
    const { target, operations } = setup({
      StubTracking: async () => {
        if (++calls > 1) return response(LISTED_BODY)
        await failed
        throw new Error('frame.evaluate: the code did not settle within 30000ms')
      },
    }, { catalogue, holdWaits: true })

    const first = watch(target, GROWTH[0]!)
    await vi.waitFor(() => expect(operations()).toEqual(['StubTracking']))
    const grown = GROWTH.slice(1, 3).map(uri => watch(target, uri))
    await vi.waitFor(() => expect(catalogue).toHaveBeenCalledTimes(3))
    await new Promise(resolve => setTimeout(resolve, 20))
    fail()
    expect(answerOf(await first.next()).state).toBe('ERROR')
    for (const tracking of grown) expect(answerOf(await tracking.next()).state).toBe('LISTED')
    expect(operations()).toEqual(['StubTracking', 'StubTracking'])
  })

  test('an answer that names no viewer is not remembered', async () => {
    let calls = 0
    const { target, operations } = setup({
      StubTracking: () => ++calls === 1 ? response({ data: { Viewer: null, Media: FRIEREN } }) : response(LISTED_BODY),
    })

    expect((await readOnce(target, GROWTH[0]!)).state).toBe('SIGNED_OUT')
    expect((await readOnce(target, GROWTH[1]!)).state).toBe('LISTED')
    expect(operations()).toEqual(['StubTracking', 'StubTracking'])
  })

  test('a read that failed is not remembered, so the next ask reads again', async () => {
    let calls = 0
    const { target } = setup({
      StubTracking: () => ++calls === 1 ? response({ errors: [{ message: 'Bad Gateway', status: 502 }] }, 502) : response(LISTED_BODY),
    }, { holdWaits: true })

    expect((await readOnce(target, GROWTH[0]!)).state).toBe('ERROR')
    expect((await readOnce(target, GROWTH[1]!)).state).toBe('LISTED')
    expect(calls).toBe(2)
  })

  test('a save is followed by a fresh read, for the open answer and for one opened after it', async () => {
    let entry: AnilistEntry = FRIEREN_ENTRY
    const { target, operations } = setup({
      StubTracking: () => listed(entry),
      StubSaveListEntry: () => {
        entry = { ...entry, progress: 13 }
        return response({ data: { SaveMediaListEntry: { ...entry, media: FRIEREN } } })
      },
    })
    const open = watch(target, GROWTH[0]!)
    expect(answerOf(await open.next()).entry.progress).toBe(12)

    expect((await save(target, GROWTH[0]!, { progress: 13 })).data.saveListEntry).toMatchObject([{ outcome: 'SAVED' }])
    expect(answerOf(await open.next()).entry.progress).toBe(13)
    expect((await readOnce(target, GROWTH[1]!)).entry.progress).toBe(13)
    expect(operations()).toEqual(['StubTracking', 'StubSaveListEntry', 'StubTracking'])
  })

  test('a delete is followed by a fresh read', async () => {
    let entry: AnilistEntry | null = FRIEREN_ENTRY
    const { target } = setup({
      StubTracking: () => listed(entry),
      StubListEntryId: () => response({ data: { Media: { id: 154587, mediaListEntry: entry && { id: entry.id } } } }),
      StubDeleteListEntry: () => {
        entry = null
        return response({ data: { DeleteMediaListEntry: { deleted: true } } })
      },
    })
    expect((await readOnce(target, GROWTH[0]!)).state).toBe('LISTED')

    expect((await remove(target, GROWTH[0]!)).data.deleteListEntry).toMatchObject([{ outcome: 'SAVED' }])
    expect((await readOnce(target, GROWTH[1]!)).state).toBe('NOT_LISTED')
  })

  test('an answer opened while a save is on its way reads after it, even when the save never answered', async () => {
    let entry: AnilistEntry = FRIEREN_ENTRY
    let land!: () => void
    const landed = new Promise<void>(resolve => { land = resolve })
    const catalogue = vi.fn(async () => catalog)
    const { target, operations } = setup({
      StubTracking: () => listed(entry),
      StubSaveListEntry: async () => {
        entry = { ...entry, progress: 13 }
        await landed
        throw new Error("anilist.co changed while stub's call was running")
      },
    }, { catalogue })
    expect((await readOnce(target, GROWTH[0]!)).entry.progress).toBe(12)

    const saving = save(target, GROWTH[0]!, { progress: 13 })
    await vi.waitFor(() => expect(operations()).toEqual(['StubTracking', 'StubSaveListEntry']))
    const grown = watch(target, GROWTH[1]!)
    const first = grown.next()
    await vi.waitFor(() => expect(catalogue).toHaveBeenCalledTimes(3))
    await new Promise(resolve => setTimeout(resolve, 20))
    land()
    expect((await saving).data.saveListEntry).toMatchObject([{ outcome: 'FAILED' }])
    expect(answerOf(await first).entry.progress).toBe(13)
  })

  test('a sign out forgets every read, with no answer open at the time', async () => {
    const { target, script, operations, changed } = setup({ StubTracking: () => response(LISTED_BODY) })
    expect((await readOnce(target, GROWTH[0]!)).state).toBe('LISTED')

    script.StubTracking = () => 'not-connected'
    changed()
    expect((await readOnce(target, GROWTH[1]!)).state).toBe('SIGNED_OUT')
    expect(operations()).toEqual(['StubTracking', 'StubTracking'])
  })

  test('a read that finds the viewer signed out forgets every other read', async () => {
    const { target, script } = setup({ StubTracking: () => response(LISTED_BODY) })
    expect((await readOnce(target, GROWTH[0]!)).state).toBe('LISTED')

    script.StubTracking = () => response(SIGNED_OUT_BODY, 401)
    expect((await readOnce(target, 'ag:(anilist:182255)')).state).toBe('SIGNED_OUT')
    expect((await readOnce(target, GROWTH[1]!)).state).toBe('SIGNED_OUT')
  })

  test('a read given up before it was sent is sent again for the subscription still waiting on it', async () => {
    let calls = 0
    const { target, operations, release } = setup({
      StubTracking: () => ++calls === 1 ? response({ errors: [{ message: 'Too Many Requests.', status: 429 }] }, 429) : response(LISTED_BODY),
    }, { holdWaits: true })
    // the 429's pause holds the next read in the pacer
    const first = watch(target, GROWTH[0]!)
    expect(answerOf(await first.next()).state).toBe('PAUSED')
    const grown = watch(target, GROWTH[1]!)
    expect(answerOf(await grown.next()).state).toBe('PAUSED')
    first.close()

    release()
    expect(answerOf(await grown.next())).toMatchObject({ state: 'LISTED', entry: { progress: 12 } })
    expect(operations()).toEqual(['StubTracking', 'StubTracking'])
  })
})

// HOR-1064 (a My list page) and HOR-1074 (new episodes of shows being watched): the whole list in one read
describe('the whole list', () => {
  const lists = (target: ReturnType<typeof setup>['target']) => {
    const subscription = subscribe(target, LISTS_DOCUMENT, {})
    live.push(subscription)
    return subscription
  }
  const listOf = (result: any) => result.data.viewerLists.lists[0]
  const VIEWER_BODY = { data: { Viewer: VIEWER } }

  test('the existing list read delivers both portrait sizes and the animation studios', async () => {
    const coverImage = { extraLarge: 'https://s4.anilist.co/large/show.jpg', large: 'https://s4.anilist.co/medium/show.jpg' }
    const media = { ...AIRING_LIST_ENTRY.media, coverImage, studios: { nodes: [{ name: 'Shaft' }, null, { name: 'Sunrise' }] } }
    const { target, operations } = setup({
      StubViewer: () => response(VIEWER_BODY),
      StubList: () => response(listBody([{ ...AIRING_LIST_ENTRY, media }])),
    })
    const { items } = listOf(await lists(target).next())
    expect(items[0]).toMatchObject({ poster: coverImage.extraLarge, studios: ['Shaft', 'Sunrise'], entry: { cover: coverImage.large } })
    expect(operations()).toEqual(['StubViewer', 'StubList'])
  })

  test('a new Calendar read cannot inherit the previous viewer when AniList is unavailable', async () => {
    const { target, script, changed } = setup({
      StubViewer: () => response(VIEWER_BODY),
      StubList: () => response(listBody([AIRING_LIST_ENTRY])),
    }, { holdWaits: true })
    const first = lists(target)
    expect(listOf(await first.next()).tracker.account).toBe('viewer')
    first.close()
    changed()
    script.StubViewer = () => response(null, 503)
    expect(listOf(await lists(target).next())).toMatchObject({
      state: 'ERROR', items: [], tracker: { account: null, signedIn: false, canWrite: false },
    })
  })

  test('a changed session drops the old list and name before a slow or failed viewer read', async () => {
    const { target, script, changed } = setup({
      StubViewer: () => response(VIEWER_BODY),
      StubList: () => response(listBody([AIRING_LIST_ENTRY])),
    }, { holdWaits: true })
    const list = lists(target)
    expect(listOf(await list.next()).tracker.account).toBe('viewer')
    const pending = Promise.withResolvers<SessionResponse>()
    script.StubViewer = () => pending.promise
    changed()
    const empty = { items: [], tracker: { account: null, signedIn: false, canWrite: false } }
    try {
      expect(listOf(await list.next(800))).toMatchObject({ ...empty, state: 'LOADING' })
    } finally {
      pending.resolve(response(null, 503))
    }
    expect(listOf(await list.next())).toMatchObject({ ...empty, state: 'ERROR' })
  })

  test('a late list chunk cannot appear or request the old viewer’s next chunk after switching', async () => {
    const pending = Promise.withResolvers<SessionResponse>()
    const { target, script, changed, operations, asked } = setup({
      StubViewer: () => response(VIEWER_BODY),
      StubList: () => pending.promise,
    })
    const list = lists(target)
    await vi.waitFor(() => expect(operations()).toEqual(['StubViewer', 'StubList']))
    script.StubViewer = () => response({ data: { Viewer: { ...VIEWER, id: 778, name: 'next' } } })
    script.StubList = () => response(listBody([FINISHED_LIST_ENTRY]))
    changed()
    pending.resolve(response(listBody([AIRING_LIST_ENTRY], true)))
    const shown = listOf(await list.next())
    expect(shown).toMatchObject({ state: 'LISTED', tracker: { account: 'next' } })
    expect(shown.items.map((item: any) => item.entry.mediaUri)).toEqual(['anilist:159559'])
    expect(asked.filter(item => item.operation === 'StubList').map(item => item.variables.userId)).toEqual([VIEWER.id, 778])
  })

  test('a visible list clears even while a refresh for the old viewer is still unanswered', async () => {
    const pending = Promise.withResolvers<SessionResponse>()
    const { target, script, changed, operations } = setup({
      StubViewer: () => response(VIEWER_BODY),
      StubList: () => response(listBody([AIRING_LIST_ENTRY])),
      StubSaveListEntry: () => response({ data: { SaveMediaListEntry: AIRING_LIST_ENTRY } }),
    })
    const list = lists(target)
    expect(listOf(await list.next()).tracker.account).toBe('viewer')
    script.StubList = () => pending.promise
    await save(target, 'anilist:212888', { progress: 6 })
    await vi.waitFor(() => expect(operations().filter(name => name === 'StubList')).toHaveLength(2))
    script.StubViewer = () => 'not-connected'
    changed()
    try {
      expect(listOf(await list.next(800))).toMatchObject({
        state: 'LOADING', items: [], tracker: { account: null, signedIn: false },
      })
    } finally {
      pending.resolve(response(listBody([AIRING_LIST_ENTRY])))
    }
    expect(listOf(await list.next())).toMatchObject({ state: 'SIGNED_OUT', items: [], tracker: { account: null } })
  })

  test("is the viewer's whole list in one read after the viewer, each item with its media's airing status, format and schedule", async () => {
    const { target, asked } = setup({ StubViewer: () => response(VIEWER_BODY), StubList: () => response(listBody([AIRING_LIST_ENTRY, FINISHED_LIST_ENTRY])) })

    const list = listOf(await lists(target).next())

    expect(asked.map(({ operation, variables }) => [operation, variables])).toEqual([['StubViewer', {}], ['StubList', { userId: VIEWER.id, chunk: 1, perChunk: 500 }]])
    expect(list).toMatchObject({ state: 'LISTED', tracker: { id: 'anilist', account: 'viewer', scoreScale: 'POINT_10_DECIMAL' } })
    expect(list.items).toMatchObject([
      {
        entry: { _id: 'anilist:501212888', mediaUri: 'anilist:212888', status: 'WATCHING', progress: 5, episodeCount: 12 },
        mediaStatus: 'RELEASING',
        type: 'ONA',
        nextAiringEpisode: { episodeNumber: 6, airingAt: new Date(1793543400 * 1_000).toISOString() },
      },
      { entry: { mediaUri: 'anilist:159559', progress: 0 }, mediaStatus: 'FINISHED', type: 'TV', nextAiringEpisode: null },
    ])
  })

  test('is read once for LIST_MEMORY_MS, then read again', async () => {
    const { target, operations, advance } = setup({ StubViewer: () => response(VIEWER_BODY), StubList: () => response(listBody([AIRING_LIST_ENTRY])) })
    const once = async () => {
      const list = lists(target)
      const answer = listOf(await list.next())
      list.close()
      return answer
    }

    await once()
    advance(LIST_MEMORY_MS - 1)
    await once()
    expect(operations()).toEqual(['StubViewer', 'StubList'])

    advance(1)
    expect((await once()).state).toBe('LISTED')
    expect(operations()).toEqual(['StubViewer', 'StubList', 'StubViewer', 'StubList'])
  })

  test('an open Calendar refreshes an expired list on return without restarting the session or title', async () => {
    let progress = 5
    const { target, operations, advance, returned, reattach } = setup({
      StubViewer: () => response(VIEWER_BODY),
      StubList: () => response(listBody([{ ...AIRING_LIST_ENTRY, progress }])),
      StubTracking: () => response(LISTED_BODY),
    })
    const calendar = lists(target)
    expect(listOf(await calendar.next()).items[0].entry.progress).toBe(5)
    const title = watch(target, 'ag:(anilist:154587)')
    expect(answerOf(await title.next()).state).toBe('LISTED')
    progress = 6
    advance(LIST_MEMORY_MS - 1)
    returned()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(operations()).toEqual(['StubViewer', 'StubList', 'StubTracking'])
    advance(1)
    returned()
    returned()
    expect(listOf(await calendar.next(1500)).items[0].entry.progress).toBe(6)
    expect(operations()).toEqual(['StubViewer', 'StubList', 'StubTracking', 'StubViewer', 'StubList'])
    expect(reattach).not.toHaveBeenCalled()
  })

  test('a second list reader cannot make stale Calendar rows look fresh', async () => {
    let progress = 5
    const { target, operations, advance, returned } = setup({
      StubViewer: () => response(VIEWER_BODY),
      StubList: () => response(listBody([{ ...AIRING_LIST_ENTRY, progress }])),
    })
    const calendar = lists(target)
    expect(listOf(await calendar.next()).items[0].entry.progress).toBe(5)
    advance(LIST_MEMORY_MS)
    progress = 6
    const second = lists(target)
    expect(listOf(await second.next()).items[0].entry.progress).toBe(6)
    second.close()
    returned()
    expect(listOf(await calendar.next(1500)).items[0].entry.progress).toBe(6)
    expect(operations()).toEqual(['StubViewer', 'StubList', 'StubViewer', 'StubList'])
  })

  test('is read again after a save, and comes again holding it', async () => {
    let progress = 5
    const { target, operations } = setup({
      StubViewer: () => response(VIEWER_BODY),
      StubList: () => response(listBody([{ ...AIRING_LIST_ENTRY, progress }])),
      StubSaveListEntry: () => { progress = 6; return response({ data: { SaveMediaListEntry: { ...AIRING_LIST_ENTRY, progress } } }) },
    })
    const list = lists(target)
    await list.next()

    await save(target, 'anilist:212888', { progress: 6 })

    expect(listOf(await list.next()).items[0].entry.progress).toBe(6)
    expect(operations()).toEqual(['StubViewer', 'StubList', 'StubSaveListEntry', 'StubViewer', 'StubList'])
  })

  test('is SIGNED_OUT, and nothing more is asked, when anilist.co answers the viewer 401', async () => {
    const { target, operations } = setup({ StubViewer: () => response(SIGNED_OUT_BODY, 401) })
    expect(listOf(await lists(target).next())).toMatchObject({ state: 'SIGNED_OUT', items: [], tracker: { signedIn: false } })
    expect(operations()).toEqual(['StubViewer'])
  })

  test('reads every chunk AniList says there is, and an entry a custom list holds again is one item', async () => {
    const { target, asked } = setup({
      StubViewer: () => response(VIEWER_BODY),
      StubList: ({ chunk }) => response(chunk === 1 ? listBody([AIRING_LIST_ENTRY, AIRING_LIST_ENTRY], true) : listBody([FINISHED_LIST_ENTRY])),
    })

    const list = listOf(await lists(target).next())

    expect(asked.filter(({ operation }) => operation === 'StubList').map(({ variables }) => variables.chunk)).toEqual([1, 2])
    expect(list.items.map((item: any) => item.entry.mediaUri)).toEqual(['anilist:212888', 'anilist:159559'])
  })
})

// the viewer's MANGA list beside their ANIME list, reached only by a BOOK question
describe('a BOOK question', () => {
  const BOOK_URI = 'ag:(anilist:30001,malmanga:1)'
  const MONSTER_LISTED = { data: { Viewer: VIEWER, Media: { ...MONSTER, mediaListEntry: MONSTER_ENTRY } } }
  const VIEWER_BODY = { data: { Viewer: VIEWER } }
  const typeOf = (query: string) => /type: (ANIME|MANGA)/.exec(query)?.[1]

  const watchAs = (target: ReturnType<typeof setup>['target'], uri: string, medium?: string) => {
    const subscription = subscribe(target, TRACKING_DOCUMENT, { input: { uri, medium } })
    live.push(subscription)
    return subscription
  }
  const listsAs = (target: ReturnType<typeof setup>['target'], medium?: string) => {
    const subscription = subscribe(target, LISTS_DOCUMENT, { medium })
    live.push(subscription)
    return subscription
  }
  const readOnceAs = async (target: ReturnType<typeof setup>['target'], uri: string, medium?: string) => {
    const tracking = watchAs(target, uri, medium)
    const result = await tracking.next()
    tracking.close()
    return result.data.tracking
  }
  const saveAs = (target: ReturnType<typeof setup>['target'], uri: string, entry: Record<string, unknown>, medium?: string) =>
    yogaClient(target).mutation(SAVE_LIST_ENTRY_DOCUMENT, { input: { uri, trackers: ['anilist'], entry, medium } }).toPromise()

  // Mutation: send every read with type ANIME, and a book's page reads the anime list.
  test('reads the media as a MANGA, and answers its chapters and volumes under the book ids; a VIDEO one reads an ANIME', async () => {
    const { target, asked } = setup({ StubTracking: () => response(MONSTER_LISTED) })

    const tracking = await readOnceAs(target, BOOK_URI, 'BOOK')

    expect(asked.map(({ operation, variables, query }) => [operation, variables, typeOf(query)])).toEqual([['StubTracking', { mediaId: 30001 }, 'MANGA']])
    expect(tracking).toMatchObject({
      _id: `tracking:book:${BOOK_URI}`,
      answers: [{
        _id: `answer:anilist:book:${BOOK_URI}`,
        state: 'LISTED',
        episodeCount: 162,
        entry: { _id: 'anilist:398730001', mediaUri: 'anilist:30001', progress: 40, progressVolumes: 5, episodeCount: 162, url: 'https://anilist.co/manga/30001' },
      }],
    })

    const video = setup({ StubTracking: () => response(LISTED_BODY) })
    for (const medium of ['VIDEO', undefined]) {
      expect((await readOnceAs(video.target, 'ag:(anilist:154587)', medium)).answers[0]._id, 'the control').toBe('answer:anilist:ag:(anilist:154587)')
    }
    expect(video.asked.map(({ query }) => typeOf(query))).toEqual(['ANIME'])
  })

  test("NOT_LISTED with AniList's own chapter count", async () => {
    const { target } = setup({ StubTracking: () => response({ data: { Viewer: VIEWER, Media: MONSTER } }) })
    expect((await readOnceAs(target, BOOK_URI, 'BOOK')).answers[0]).toMatchObject({ state: 'NOT_LISTED', episodeCount: 162, entry: null })
  })

  // Mutation: key the memory on the AniList id alone, and a book's page answers with the anime read before it.
  test('a book and an anime of the same number never share a remembered read', async () => {
    const anime = { data: { Viewer: VIEWER, Media: { ...FRIEREN, id: 30001, mediaListEntry: FRIEREN_ENTRY } } }
    const { target, asked, operations } = setup({ StubTracking: () => response(typeOf(asked.at(-1)!.query) === 'MANGA' ? MONSTER_LISTED : anime) })

    expect((await readOnceAs(target, 'ag:(anilist:30001)', 'VIDEO')).answers[0].entry).toMatchObject({ progress: 12, episodeCount: 28 })
    expect((await readOnceAs(target, 'ag:(anilist:30001)', 'BOOK')).answers[0].entry).toMatchObject({ progress: 40, episodeCount: 162 })
    expect(operations()).toEqual(['StubTracking', 'StubTracking'])
    expect(asked.map(({ query }) => typeOf(query))).toEqual(['ANIME', 'MANGA'])

    expect((await readOnceAs(target, 'ag:(anilist:30001)')).answers[0].entry, 'each read still answers its own medium a while').toMatchObject({ progress: 12 })
    expect((await readOnceAs(target, 'ag:(anilist:30001,malmanga:1)', 'BOOK')).answers[0].entry).toMatchObject({ progress: 40 })
    expect(operations()).toEqual(['StubTracking', 'StubTracking'])
  })

  // Mutations: ask the catalogue for a book (the anime table loads), or key the book as a video (two MyAnimeList
  // manga ids go unseen, and the AniList id is read and written as if it were the one book).
  test('is never answered through the anime table, and two MyAnimeList manga ids are AMBIGUOUS', async () => {
    const catalogue = vi.fn(async () => catalog)
    const { target, asked } = setup({ StubTracking: () => response(MONSTER_LISTED) }, { catalogue })
    expect((await readOnceAs(target, 'ag:(mal:52991)', 'BOOK')).answers[0]).toMatchObject({ _id: 'answer:anilist:book:ag:(mal:52991)', state: 'NO_ID' })
    expect(catalogue).not.toHaveBeenCalled()

    const welded = 'ag:(anilist:30001,malmanga:1,malmanga:2)'
    expect((await readOnceAs(target, welded, 'BOOK')).answers[0]).toMatchObject({ state: 'AMBIGUOUS', candidates: ['malmanga:1', 'malmanga:2'] })
    expect((await saveAs(target, welded, { progress: 1 }, 'BOOK')).data.saveListEntry).toMatchObject([{ tracker: 'anilist', outcome: 'REFUSED' }])
    expect(asked).toEqual([])
  })

  // Mutation: say "no anime" whatever was asked, and a missing manga is called an anime.
  test("names a manga AniList does not have as a manga, under the book's id", async () => {
    const { target } = setup({ StubTracking: () => response({ data: { Viewer: VIEWER, Media: null } }) })
    expect((await readOnceAs(target, BOOK_URI, 'BOOK')).answers[0])
      .toMatchObject({ _id: `answer:anilist:book:${BOOK_URI}`, state: 'ERROR', error: inEnglish('AniList has no manga 30001') })
    const video = setup({ StubTracking: () => response({ data: { Viewer: VIEWER, Media: null } }) })
    expect((await readOnceAs(video.target, 'ag:(anilist:154587)')).answers[0].error, 'the control').toEqual(inEnglish('AniList has no anime 154587'))
  })

  // Mutation: leave the medium out of a read that threw, and its answer lands on the video row's cache entity.
  test("a read that threw answers under the book's id", async () => {
    const { target } = setup({ StubTracking: () => { throw new TypeError('Failed to fetch') } }, { holdWaits: true })
    expect((await readOnceAs(target, BOOK_URI, 'BOOK')).answers[0])
      .toMatchObject({ _id: `answer:anilist:book:${BOOK_URI}`, state: 'ERROR', error: inEnglish('Could not reach AniList, retrying') })
  })

  // Mutation: send progressVolumes whatever the entry names, and a chapter raise clears the volumes on AniList.
  test('a save sends progressVolumes only when named, and reads the book back with its chapters and volumes', async () => {
    const { target, asked } = setup({
      StubListEntryId: () => response({ data: { Media: { id: 30001, mediaListEntry: { id: 398730001 } } } }),
      StubSaveListEntry: () => response({ data: { SaveMediaListEntry: { ...MONSTER_ENTRY, media: MONSTER } } }),
    })

    const chapters = await saveAs(target, BOOK_URI, { progress: 41 }, 'BOOK')
    const volumes = await saveAs(target, BOOK_URI, { progressVolumes: 6 }, 'BOOK')

    const saves = asked.filter(({ operation }) => operation === 'StubSaveListEntry')
    expect(saves.map(({ variables }) => variables)).toEqual([{ mediaId: 30001, progress: 41 }, { mediaId: 30001, progressVolumes: 6 }])
    expect(saves[0]!.query).not.toContain('$progressVolumes')
    for (const { query } of saves) {
      for (const field of ['progressVolumes', 'type', 'chapters']) expect(query, `the save reads back ${field}`).toMatch(new RegExp(`^\\s*${field}$`, 'm'))
    }
    for (const result of [chapters, volumes]) {
      expect(result.data.saveListEntry).toMatchObject([{ tracker: 'anilist', outcome: 'SAVED', entry: { mediaUri: 'anilist:30001', progressVolumes: 5, episodeCount: 162 } }])
    }
  })

  test("a delete looks the entry up as a MANGA", async () => {
    const { target, asked } = setup({
      StubListEntryId: () => response({ data: { Media: { id: 30001, mediaListEntry: { id: 398730001 } } } }),
      StubDeleteListEntry: () => response({ data: { DeleteMediaListEntry: { deleted: true } } }),
    })
    const removed = await yogaClient(target).mutation(DELETE_LIST_ENTRY_DOCUMENT, { input: { uri: BOOK_URI, trackers: ['anilist'], medium: 'BOOK' } }).toPromise()
    expect(removed.data.deleteListEntry).toMatchObject([{ outcome: 'SAVED' }])
    expect(asked.map(({ operation, variables, query }) => [operation, variables, typeOf(query)]))
      .toEqual([['StubListEntryId', { mediaId: 30001 }, 'MANGA'], ['StubDeleteListEntry', { id: 398730001 }, undefined]])
  })

  // Mutations: read the ANIME list for every medium (a book list of anime), or one memory for both lists (the
  // book list answers with the anime one).
  test('the MANGA list is read for a BOOK list alone, each list remembered apart, each item naming its manga ids', async () => {
    const { target, asked, operations } = setup({
      StubViewer: () => response(VIEWER_BODY),
      StubList: () => response(typeOf(asked.at(-1)!.query) === 'MANGA'
        ? listBody([{ ...MONSTER_ENTRY, media: MONSTER_LIST_MEDIA }])
        : listBody([AIRING_LIST_ENTRY])),
    })
    const once = async (medium?: string) => {
      const subscription = listsAs(target, medium)
      const result = (await subscription.next()).data.viewerLists
      subscription.close()
      return result
    }

    const video = await once()
    expect(asked.filter(({ operation }) => operation === 'StubList').map(({ query }) => typeOf(query)), 'a home visit reads no manga list').toEqual(['ANIME'])
    expect(video).toMatchObject({ _id: 'viewerLists', lists: [{ _id: 'list:anilist', items: [{ entry: { mediaUri: 'anilist:212888' }, ids: null }] }] })

    const book = await once('BOOK')
    expect(asked.filter(({ operation }) => operation === 'StubList').map(({ query }) => typeOf(query))).toEqual(['ANIME', 'MANGA'])
    expect(book).toMatchObject({
      _id: 'book:viewerLists',
      lists: [{
        _id: 'list:book:anilist',
        state: 'LISTED',
        items: [{ entry: { mediaUri: 'anilist:30001', progress: 40, progressVolumes: 5, episodeCount: 162 }, episodeCount: 162, type: 'MANGA', ids: ['anilist:30001', 'malmanga:1'] }],
      }],
    })
    expect(book.lists[0].items[0].ids.some((id: string) => id.startsWith('mal:'))).toBe(false)

    expect((await once('VIDEO')).lists[0].items[0].entry.mediaUri).toBe('anilist:212888')
    expect((await once('BOOK')).lists[0].items[0].entry.mediaUri).toBe('anilist:30001')
    expect(operations()).toEqual(['StubViewer', 'StubList', 'StubViewer', 'StubList'])
  })

  const removeAs = (target: ReturnType<typeof setup>['target'], uri: string, medium?: string) =>
    yogaClient(target).mutation(DELETE_LIST_ENTRY_DOCUMENT, { input: { uri, trackers: ['anilist'], medium } }).toPromise()
  const listOf = (result: any) => result.data.viewerLists.lists[0]
  const BODY_429 = { errors: [{ message: 'Too Many Requests.', status: 429 }] }

  // Mutation: forget both types on every write, and each book save reads the viewer's whole anime list again.
  test("a write forgets its own type's reads alone: a book save reads no anime list again, and a video save no manga list", async () => {
    const savedAt = (mediaId: unknown) => mediaId === 30001 ? { ...MONSTER_ENTRY, media: MONSTER } : { ...AIRING_LIST_ENTRY, progress: 6 }
    const { target, asked } = setup({
      StubViewer: () => response(VIEWER_BODY),
      StubList: () => response(typeOf(asked.at(-1)!.query) === 'MANGA' ? listBody([{ ...MONSTER_ENTRY, media: MONSTER_LIST_MEDIA }]) : listBody([AIRING_LIST_ENTRY])),
      StubSaveListEntry: ({ mediaId }) => response({ data: { SaveMediaListEntry: savedAt(mediaId) } }),
    })
    const sent = () => asked.splice(0).map(({ operation, query }) => [operation, typeOf(query)])
    const once = async (medium?: string) => {
      const subscription = listsAs(target, medium)
      const list = listOf(await subscription.next())
      subscription.close()
      return list
    }
    const video = listsAs(target)
    const book = listsAs(target, 'BOOK')
    await video.next()
    await book.next()
    sent()

    expect((await saveAs(target, BOOK_URI, { progress: 41 }, 'BOOK')).data.saveListEntry).toMatchObject([{ outcome: 'SAVED' }])
    expect(listOf(await book.next()).items[0].entry.mediaUri).toBe('anilist:30001')
    expect((await once()).items[0].entry.mediaUri, 'the anime list answers from memory').toBe('anilist:212888')
    expect(sent()).toEqual([['StubSaveListEntry', undefined], ['StubViewer', undefined], ['StubList', 'MANGA']])

    expect((await saveAs(target, 'anilist:212888', { progress: 6 })).data.saveListEntry).toMatchObject([{ outcome: 'SAVED' }])
    expect(listOf(await video.next()).items[0].entry.mediaUri).toBe('anilist:212888')
    expect((await once('BOOK')).items[0].entry.mediaUri, 'the manga list answers from memory').toBe('anilist:30001')
    expect(sent()).toEqual([['StubSaveListEntry', undefined], ['StubViewer', undefined], ['StubList', 'ANIME']])
  })

  // an anime at 212888 and Monster, each listed, read as a list or as a media under its own type; a save moves the
  // progress of its id's type, and a delete takes the entry's id, which the lookup always finds
  const bothTypes = () => {
    const progress = { ANIME: 5, MANGA: 40 }
    const { target, asked, advance } = setup({
      StubViewer: () => response(VIEWER_BODY),
      StubList: () => response(listBody([typeOf(asked.at(-1)!.query) === 'MANGA'
        ? { ...MONSTER_ENTRY, progress: progress.MANGA, media: MONSTER_LIST_MEDIA }
        : { ...AIRING_LIST_ENTRY, progress: progress.ANIME }])),
      StubTracking: () => response(typeOf(asked.at(-1)!.query) === 'MANGA'
        ? { data: { Viewer: VIEWER, Media: { ...MONSTER, mediaListEntry: { ...MONSTER_ENTRY, progress: progress.MANGA } } } }
        : { data: { Viewer: VIEWER, Media: { ...FRIEREN, id: 212888, mediaListEntry: { ...FRIEREN_ENTRY, progress: progress.ANIME } } } }),
      StubListEntryId: ({ mediaId }) => response({ data: { Media: { id: mediaId, mediaListEntry: { id: mediaId === 30001 ? MONSTER_ENTRY.id : AIRING_LIST_ENTRY.id } } } }),
      StubSaveListEntry: ({ mediaId, progress: saved }) => {
        const type = mediaId === 30001 ? 'MANGA' : 'ANIME'
        progress[type] = saved as number
        return response({ data: { SaveMediaListEntry: type === 'MANGA' ? { ...MONSTER_ENTRY, progress: saved, media: MONSTER } : { ...AIRING_LIST_ENTRY, progress: saved } } })
      },
      StubDeleteListEntry: () => response({ data: { DeleteMediaListEntry: { deleted: true } } }),
    })
    const sides = { ANIME: { uri: 'ag:(anilist:212888)', medium: undefined }, MANGA: { uri: BOOK_URI, medium: 'BOOK' } }
    const write = async (type: 'ANIME' | 'MANGA', kind: 'save' | 'delete') => kind === 'save'
      ? (await saveAs(target, sides[type].uri, { progress: progress[type] + 1 }, sides[type].medium)).data.saveListEntry
      : (await removeAs(target, sides[type].uri, sides[type].medium)).data.deleteListEntry
    return { target, asked, advance, progress, sides, write }
  }

  // Mutations: let a write keep only the remembered lists of the other type (each book write has the next anime page
  // read the anime again), or a delete forget both types (and read the viewer's whole anime list again too).
  test.each([
    ['a book save', 'ANIME', 'MANGA', 'save'],
    ['a video save', 'MANGA', 'ANIME', 'save'],
    ['a book delete', 'ANIME', 'MANGA', 'delete'],
    ['a video delete', 'MANGA', 'ANIME', 'delete'],
  ] as const)("%s keeps every read of the other type: its list and its media opened after it ask AniList nothing", async (_write, kept, written, kind) => {
    const { target, asked, sides, write } = bothTypes()
    const reopen = async () => {
      const list = listsAs(target, sides[kept].medium)
      await list.next()
      list.close()
      await readOnceAs(target, sides[kept].uri, sides[kept].medium)
      return asked.splice(0).map(({ operation, query }) => [operation, typeOf(query)])
    }
    const READ = [['StubViewer', undefined], ['StubList', kept], ['StubTracking', kept]]
    expect(await reopen()).toEqual(READ)

    expect(await write(written, kind)).toMatchObject([{ outcome: 'SAVED' }])
    asked.splice(0)
    expect(await reopen(), 'both answer from memory').toEqual([])

    expect(await write(kept, 'save')).toMatchObject([{ outcome: 'SAVED' }])
    asked.splice(0)
    expect(await reopen(), 'the control: a write of its own type has both read again').toEqual(READ)
  })

  // Mutation: wake every open list and answer on every write, and a book write has an anime list or answer open past
  // its memory read the viewer's whole anime list, or the anime, again (and a video write the manga ones).
  test.each([
    ['a book save', 'ANIME', 'MANGA', 'save'],
    ['a video save', 'MANGA', 'ANIME', 'save'],
    ['a book delete', 'ANIME', 'MANGA', 'delete'],
    ['a video delete', 'MANGA', 'ANIME', 'delete'],
  ] as const)('%s wakes no list or answer of the other type, however long ago it was read', async (_write, open, other, kind) => {
    const { target, asked, advance, progress, sides, write } = bothTypes()
    const list = listsAs(target, sides[open].medium)
    const answer = watchAs(target, sides[open].uri, sides[open].medium)
    await list.next()
    await answer.next()
    advance(LIST_MEMORY_MS)
    asked.splice(0)

    expect(await write(other, kind)).toMatchObject([{ outcome: 'SAVED' }])
    // a delete looks the entry's id up first, and so does a book save at a manga no read answered
    const written = kind === 'delete' ? [['StubListEntryId', other], ['StubDeleteListEntry', undefined]]
      : other === 'MANGA' ? [['StubListEntryId', 'MANGA'], ['StubSaveListEntry', undefined]]
      : [['StubSaveListEntry', undefined]]
    expect(asked.map(({ operation, query }) => [operation, typeOf(query)]), `no ${open} read again`).toEqual(written)

    expect(await write(open, 'save')).toMatchObject([{ outcome: 'SAVED' }])
    expect(listOf(await list.next()).items[0].entry.progress, 'the first read since is the one after its own type\'s save').toBe(progress[open])
    expect(answerOf(await answer.next()).entry.progress).toBe(progress[open])
  })

  // Mutation: let a book write forget the anime reads alone, and an open book answer shows the entry from before it.
  test('a book save, and a book delete, are followed by a fresh read of the open book answer', async () => {
    let entry: AnilistEntry | null = MONSTER_ENTRY
    const { target, operations } = setup({
      StubTracking: () => response({ data: { Viewer: VIEWER, Media: { ...MONSTER, mediaListEntry: entry } } }),
      StubSaveListEntry: () => {
        entry = { ...MONSTER_ENTRY, progress: 41 }
        return response({ data: { SaveMediaListEntry: { ...entry, media: MONSTER } } })
      },
      StubListEntryId: () => response({ data: { Media: { id: 30001, mediaListEntry: entry && { id: entry.id } } } }),
      StubDeleteListEntry: () => {
        entry = null
        return response({ data: { DeleteMediaListEntry: { deleted: true } } })
      },
    })
    const open = watchAs(target, BOOK_URI, 'BOOK')
    expect(answerOf(await open.next()).entry.progress).toBe(40)

    expect((await saveAs(target, BOOK_URI, { progress: 41 }, 'BOOK')).data.saveListEntry).toMatchObject([{ outcome: 'SAVED' }])
    expect(answerOf(await open.next()).entry.progress).toBe(41)
    expect((await removeAs(target, BOOK_URI, 'BOOK')).data.deleteListEntry).toMatchObject([{ outcome: 'SAVED' }])
    expect(answerOf(await open.next())).toMatchObject({ state: 'NOT_LISTED', entry: null })
    expect(operations()).toEqual(['StubTracking', 'StubSaveListEntry', 'StubTracking', 'StubListEntryId', 'StubDeleteListEntry', 'StubTracking'])
  })

  // Mutations: forget the anime reads alone on a sign in or a signed-out answer, and a book's page keeps answering
  // for the account that was there before; or keep the whole lists through either, and a list opened after it
  // still shows that account's.
  test('a sign in, or a read finding the viewer signed out, forgets the reads and the lists of both types', async () => {
    const { target, asked, script, changed } = setup({
      StubViewer: () => response(VIEWER_BODY),
      StubList: () => response(listBody([typeOf(asked.at(-1)!.query) === 'MANGA' ? { ...MONSTER_ENTRY, media: MONSTER_LIST_MEDIA } : AIRING_LIST_ENTRY])),
      StubTracking: () => response(typeOf(asked.at(-1)!.query) === 'MANGA' ? MONSTER_LISTED : LISTED_BODY),
    })
    const both = async () => [
      (await readOnceAs(target, 'ag:(anilist:154587)')).answers[0].state,
      (await readOnceAs(target, BOOK_URI, 'BOOK')).answers[0].state,
    ]
    const lists = async () => {
      const states: string[] = []
      for (const medium of [undefined, 'BOOK']) {
        const list = listsAs(target, medium)
        states.push(listOf(await list.next()).state)
        list.close()
      }
      return states
    }
    const sent = () => asked.splice(0).map(({ operation, query }) => [operation, typeOf(query)])
    const READ = [['StubTracking', 'ANIME'], ['StubTracking', 'MANGA'], ['StubViewer', undefined], ['StubList', 'ANIME'], ['StubViewer', undefined], ['StubList', 'MANGA']]
    expect(await both()).toEqual(['LISTED', 'LISTED'])
    const listed = await lists()
    expect(sent()).toEqual(READ)
    expect([await both(), await lists()]).toEqual([['LISTED', 'LISTED'], listed])
    expect(sent(), 'the control: all four answer from memory').toEqual([])
    changed()
    expect([await both(), await lists()]).toEqual([['LISTED', 'LISTED'], listed])
    expect(sent(), 'a sign in has all four read again').toEqual(READ)

    script.StubTracking = script.StubViewer = () => response(SIGNED_OUT_BODY, 401)
    expect((await readOnceAs(target, 'ag:(anilist:182255)')).answers[0].state).toBe('SIGNED_OUT')
    expect([await both(), await lists()]).toEqual([['SIGNED_OUT', 'SIGNED_OUT'], ['SIGNED_OUT', 'SIGNED_OUT']])
  })

  // Mutation: send a BOOK save at any id, and a book's save at an anime's id overwrites the viewer's anime entry.
  test('a BOOK save at an id AniList holds as no manga sends no mutation, and is refused by name', async () => {
    for (const lookup of [() => response(NO_MEDIA_ENTRY, 404), () => response({ data: { Media: null } })]) {
      const { target, asked } = setup({
        StubListEntryId: lookup,
        StubSaveListEntry: () => response({ data: { SaveMediaListEntry: { ...FRIEREN_ENTRY, media: FRIEREN } } }),
      })
      expect((await saveAs(target, 'ag:(anilist:154587)', { progress: 41 }, 'BOOK')).data.saveListEntry)
        .toMatchObject([{ tracker: 'anilist', outcome: 'REFUSED', entry: null, error: inEnglish('AniList has no manga 154587') }])
      expect(asked.map(({ operation, variables, query }) => [operation, variables, typeOf(query)])).toEqual([['StubListEntryId', { mediaId: 154587 }, 'MANGA']])
    }
  })

  // Mutation: keep the id of a read of either type as a manga's, and a book save at an anime read before goes out
  // unasked and writes the viewer's anime entry.
  test.each([
    ['the tracking read', (target: ReturnType<typeof setup>['target']) => readOnceAs(target, 'ag:(anilist:154587)')],
    ['the whole list', async (target: ReturnType<typeof setup>['target']) => {
      const subscription = listsAs(target)
      await subscription.next()
      subscription.close()
    }],
    ["a delete's lookup", (target: ReturnType<typeof setup>['target']) => removeAs(target, 'ag:(anilist:154587)')],
  ] as const)('a BOOK save at an anime %s answered as an anime still asks first, and is refused by name', async (_read, read) => {
    const { target, asked } = setup({
      StubTracking: () => response(LISTED_BODY),
      StubViewer: () => response(VIEWER_BODY),
      StubList: () => response(listBody([{ ...AIRING_LIST_ENTRY, media: { ...AIRING_LIST_ENTRY.media, id: 154587 } }])),
      StubListEntryId: () => typeOf(asked.at(-1)!.query) === 'MANGA' ? response(NO_MEDIA_ENTRY, 404) : response({ data: { Media: { id: 154587, mediaListEntry: null } } }),
      StubSaveListEntry: () => response({ data: { SaveMediaListEntry: { ...FRIEREN_ENTRY, media: FRIEREN } } }),
    })
    await read(target)
    expect(asked.length, 'the read asked AniList').toBeGreaterThan(0)
    asked.splice(0)

    expect((await saveAs(target, 'ag:(anilist:154587)', { progress: 41 }, 'BOOK')).data.saveListEntry)
      .toMatchObject([{ tracker: 'anilist', outcome: 'REFUSED', entry: null, error: inEnglish('AniList has no manga 154587') }])
    expect(asked.map(({ operation, variables, query }) => [operation, variables, typeOf(query)])).toEqual([['StubListEntryId', { mediaId: 154587 }, 'MANGA']])
  })

  // Mutations: look up before every BOOK save (each chapter a book's row marks costs a second request), keep no id
  // the lookup answered (each later save at that manga asks again), or forget them on a sign in.
  test('a BOOK save at a manga a read answered sends the mutation alone, and at one never read sends the lookup first, once', async () => {
    const { target, asked, changed } = setup({
      StubTracking: () => response(MONSTER_LISTED),
      StubListEntryId: ({ mediaId }) => response({ data: { Media: { id: mediaId, mediaListEntry: null } } }),
      StubSaveListEntry: ({ mediaId }) => response({ data: { SaveMediaListEntry: { ...MONSTER_ENTRY, media: { ...MONSTER, id: mediaId as number } } } }),
    })
    const sent = () => asked.splice(0).map(({ operation, variables }) => [operation, variables.mediaId])
    await readOnceAs(target, BOOK_URI, 'BOOK')
    sent()

    expect((await saveAs(target, BOOK_URI, { progress: 41 }, 'BOOK')).data.saveListEntry).toMatchObject([{ outcome: 'SAVED' }])
    expect(sent(), 'the tracking read answered it as a manga').toEqual([['StubSaveListEntry', 30001]])

    expect((await saveAs(target, 'ag:(anilist:30002)', { progress: 1 }, 'BOOK')).data.saveListEntry).toMatchObject([{ outcome: 'SAVED' }])
    expect(sent()).toEqual([['StubListEntryId', 30002], ['StubSaveListEntry', 30002]])
    expect((await saveAs(target, 'ag:(anilist:30002)', { progress: 2 }, 'BOOK')).data.saveListEntry).toMatchObject([{ outcome: 'SAVED' }])
    expect(sent(), 'known since that lookup').toEqual([['StubSaveListEntry', 30002]])

    changed()
    expect((await saveAs(target, BOOK_URI, { progress: 42 }, 'BOOK')).data.saveListEntry).toMatchObject([{ outcome: 'SAVED' }])
    expect(sent(), 'an id keeps its type through a sign in').toEqual([['StubSaveListEntry', 30001]])
  })

  test("a BOOK save whose lookup failed another way answers as a delete's failed lookup does, and sends no mutation", async () => {
    const signedOut = setup({ StubListEntryId: () => response(SIGNED_OUT_BODY, 401) })
    expect((await saveAs(signedOut.target, BOOK_URI, { progress: 41 }, 'BOOK')).data.saveListEntry)
      .toMatchObject([{ outcome: 'REFUSED', error: inEnglish('Sign in to AniList to save to it') }])
    const broken = setup({ StubListEntryId: () => response({ errors: [{ message: 'Bad Gateway', status: 502 }] }, 502) })
    expect((await saveAs(broken.target, BOOK_URI, { progress: 41 }, 'BOOK')).data.saveListEntry)
      .toMatchObject([{ outcome: 'FAILED', error: inEnglish('AniList answered 502: Bad Gateway') }])
    expect([...signedOut.operations(), ...broken.operations()]).toEqual(['StubListEntryId', 'StubListEntryId'])
  })

  // Mutation: answer a BOOK delete's missing manga as before, and a book's row shows AniList's raw 404.
  test('a BOOK delete at an id AniList holds as no manga is refused by name, and a VIDEO one answers as it did', async () => {
    for (const lookup of [() => response(NO_MEDIA_ENTRY, 404), () => response({ data: { Media: null } })]) {
      const { target, operations } = setup({ StubListEntryId: lookup })
      expect((await removeAs(target, 'ag:(anilist:154587)', 'BOOK')).data.deleteListEntry)
        .toMatchObject([{ tracker: 'anilist', outcome: 'REFUSED', error: inEnglish('AniList has no manga 154587') }])
      expect(operations()).toEqual(['StubListEntryId'])
    }

    const missing = setup({ StubListEntryId: () => response(NO_MEDIA_ENTRY, 404) })
    expect((await removeAs(missing.target, 'ag:(anilist:30001)')).data.deleteListEntry, 'the control')
      .toMatchObject([{ outcome: 'FAILED', error: inEnglish('AniList answered 404: Not Found.') }])
    const nulled = setup({ StubListEntryId: () => response({ data: { Media: null } }) })
    expect((await removeAs(nulled.target, 'ag:(anilist:30001)')).data.deleteListEntry).toMatchObject([{ outcome: 'SAVED', error: null }])
  })

  // Mutations: read AniList's 404 for an id it holds as the other type as any fault, and the row says "AniList
  // answered 404" where the id is simply no manga, or no anime; or have it forget what was read, and every page open
  // beside it asks AniList again for what it had.
  test.each([
    ['the body measured signed out', NO_MEDIA_RECORDED],
    ['the one inferred for a signed-in session', NO_MEDIA_TRACKING],
  ])("AniList's 404 for an id of the other type, %s, is named for what is missing, keeps the viewer and every read, and is read again later", async (_body, body) => {
    let missing = false
    const { target, waits, asked, operations } = setup({
      StubViewer: () => response(VIEWER_BODY),
      StubList: () => response(listBody([typeOf(asked.at(-1)!.query) === 'MANGA' ? { ...MONSTER_ENTRY, media: MONSTER_LIST_MEDIA } : AIRING_LIST_ENTRY])),
      StubTracking: () => missing ? response(body, 404) : response(typeOf(asked.at(-1)!.query) === 'MANGA' ? MONSTER_LISTED : LISTED_BODY),
    }, { holdWaits: true })
    // an anime, a manga and each type's whole list, read before the 404
    const others = async () => {
      const from = asked.length
      expect((await readOnceAs(target, 'ag:(anilist:182255)')).answers[0].state).toBe('LISTED')
      expect((await readOnceAs(target, 'ag:(anilist:30002)', 'BOOK')).answers[0].state).toBe('LISTED')
      for (const medium of [undefined, 'BOOK']) {
        const list = listsAs(target, medium)
        await list.next()
        list.close()
      }
      return operations().slice(from)
    }
    expect(await others()).toEqual(['StubTracking', 'StubTracking', 'StubViewer', 'StubList', 'StubViewer', 'StubList'])

    missing = true
    const video = watchAs(target, 'ag:(anilist:154587)')
    expect(answerOf(await video.next())).toMatchObject({
      _id: 'answer:anilist:ag:(anilist:154587)',
      state: 'ERROR',
      error: inEnglish('AniList has no anime 154587'),
      tracker: { signedIn: true, account: 'viewer' },
    })
    await vi.waitFor(() => expect(waits).toEqual([RETRY_MS]))
    expect(await others(), 'both answer from memory').toEqual([])
    expect((await readOnceAs(target, BOOK_URI, 'BOOK')).answers[0])
      .toMatchObject({ _id: `answer:anilist:book:${BOOK_URI}`, state: 'ERROR', error: inEnglish('AniList has no manga 30001') })
    expect(await others(), "and after the manga's 404 too").toEqual([])
  })

  // Mutations: leave the medium out of any one of these answers, and a book's state lands on the video row's cache
  // entity.
  test.each([
    ['a fault', () => response({ errors: [{ message: 'Bad Gateway', status: 502 }] }, 502), 'ERROR'],
    ['no manga at the id', () => response(NO_MEDIA_TRACKING, 404), 'ERROR'],
    ['a 401', () => response(SIGNED_OUT_BODY, 401), 'SIGNED_OUT'],
    ['no viewer', () => response({ data: { Viewer: null, Media: MONSTER } }), 'SIGNED_OUT'],
    ['a 429', () => response(BODY_429, 429), 'PAUSED'],
    ['a read that threw', () => { throw new TypeError('Failed to fetch') }, 'ERROR'],
  ] as [string, Answer, string][])('answers %s under the book ids', async (_what, answer, state) => {
    const { target } = setup({ StubTracking: answer }, { holdWaits: true })
    expect(await readOnceAs(target, BOOK_URI, 'BOOK')).toMatchObject({ _id: `tracking:book:${BOOK_URI}`, answers: [{ _id: `answer:anilist:book:${BOOK_URI}`, state }] })
  })

  // Mutations: leave the medium out of the answer to an address no id can be read off, or out of its tracking.
  test.each(['malmanga:1,', 'ag:(,)', 'ag:(,anilist:30001)'])('an address no id can be read off, %s, answers ERROR under the book ids', async uri => {
    const { target, asked } = setup({})
    expect(await readOnceAs(target, uri, 'BOOK')).toMatchObject({ _id: `tracking:book:${uri}`, answers: [{ _id: `answer:anilist:book:${uri}`, state: 'ERROR' }] })
    expect(asked).toEqual([])
  })

  test.each([
    ['a 401', () => response(SIGNED_OUT_BODY, 401), 'SIGNED_OUT'],
    ['a fault', () => response({ errors: [{ message: 'Bad Gateway', status: 502 }] }, 502), 'ERROR'],
    ['a read that threw', () => { throw new TypeError('Failed to fetch') }, 'ERROR'],
    ['a 429', () => response(BODY_429, 429), 'PAUSED'],
  ] as [string, Answer, string][])('a BOOK list answers %s under the book ids', async (_what, answer, state) => {
    const { target } = setup({ StubViewer: answer }, { holdWaits: true })
    expect((await listsAs(target, 'BOOK').next()).data.viewerLists).toMatchObject({ _id: 'book:viewerLists', lists: [{ _id: 'list:book:anilist', state }] })
  })

  test('the PAUSED said before a read the pause holds back keeps the book ids, for a media and for the list', async () => {
    const { target } = setup({ StubTracking: () => response(BODY_429, 429) }, { holdWaits: true })
    expect((await readOnceAs(target, BOOK_URI, 'BOOK')).answers[0].state).toBe('PAUSED')

    expect(await readOnceAs(target, 'ag:(anilist:30002)', 'BOOK'))
      .toMatchObject({ _id: 'tracking:book:ag:(anilist:30002)', answers: [{ _id: 'answer:anilist:book:ag:(anilist:30002)', state: 'PAUSED' }] })
    expect((await listsAs(target, 'BOOK').next()).data.viewerLists).toMatchObject({ _id: 'book:viewerLists', lists: [{ _id: 'list:book:anilist', state: 'PAUSED' }] })
  })
})

test('an automatic pause reads the current entry, then edits its list ID only and never adds by media ID', async () => {
  const before = { ...FRIEREN_ENTRY, updatedAt: 1_600_000_000 }
  const autoPause = { id: 'anilist:' + before.id, updatedAt: new Date(before.updatedAt * 1000).toISOString(), progress: before.progress }
  for (const entry of [null, { ...before, status: 'PAUSED' }, { ...before, id: 7 }, { ...before, progress: 18 }, before]) {
    const { target, asked } = setup({
      StubTracking: () => response({ data: { Viewer: VIEWER, Media: { ...FRIEREN, mediaListEntry: entry } } }),
      StubSaveListEntry: () => response({ data: { SaveMediaListEntry: { ...before, status: 'PAUSED', media: FRIEREN } } }),
    })
    const result = await yogaClient(target).mutation(SAVE_LIST_ENTRY_DOCUMENT, {
      input: { uri: 'anilist:154587', trackers: ['anilist'], entry: { status: 'PAUSED' }, autoPause },
    }).toPromise()
    const accepted = entry === before
    expect(result.data.saveListEntry[0].outcome).toBe(accepted ? 'SAVED' : 'REFUSED')
    expect(asked.map(call => call.operation)).toEqual(accepted ? ['StubTracking', 'StubSaveListEntry'] : ['StubTracking'])
    if (accepted) expect(asked[1]!.variables).toEqual({ id: before.id, status: 'PAUSED' })
  }
})
