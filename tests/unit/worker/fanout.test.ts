// The fan-out is shared by media sources and trackers, so both of its callers are pinned here against
// fake entries: the media page's uri collection, and the per-provider hook the tracking aggregate is
// built on.
import { afterEach, describe, expect, test, vi } from 'vite-plus/test'

import { Client, fetchExchange } from '@urql/core'
import { createSchema, createYoga } from 'graphql-yoga'

import { ASK_BOUND_MS, askEntry, collectUris, createSettling, joinFanout, joinWithFallback, leaveFanout, openFanout, rejoinFanout, type FanoutEntry } from '../../../src/worker/fanout'
import { closeRoot, openRoot, resetRegistry } from '../../../src/worker/request-context'

type Fake = FanoutEntry & { asked: { query: unknown, variables: any }[], emit: (result: unknown) => void, unsubscribed: number }

const fake = (name: string): Fake => {
  const sinks: ((result: unknown) => void)[] = []
  const entry: Fake = {
    name,
    asked: [],
    unsubscribed: 0,
    emit: (result) => { for (const sink of sinks) sink(result) },
    client: {
      subscription: (query, variables) => {
        entry.asked.push({ query, variables })
        return {
          subscribe: (sink) => {
            sinks.push(sink)
            return { unsubscribe: () => { entry.unsubscribed++ } }
          },
        }
      },
    },
  }
  return entry
}

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); resetRegistry() })

describe('openFanout', () => {
  test('asks every entry passed in, and hands each result to onResult with the entry that answered', () => {
    const stub = fake('stub')
    const other = fake('other')
    const seen: [string, unknown][] = []
    const fanout = openFanout({
      entries: [stub, other],
      query: 'Q',
      variables: { input: { uri: 'ag:(anilist:1)' } },
      onResult: (entry, result) => { seen.push([entry.name, result]) },
    })

    stub.emit({ data: 'first' })
    other.emit({ data: 'second' })
    stub.emit({ data: 'third' })

    expect(seen).toEqual([['stub', { data: 'first' }], ['other', { data: 'second' }], ['stub', { data: 'third' }]])
    expect(fanout.subscriptions).toHaveLength(2)
  })

  test('only the entries passed in are asked, which is how a tracker question never reaches a media source', () => {
    const tracker = fake('tracker')
    const source = fake('source')
    openFanout({ entries: [tracker], query: 'Q', variables: { input: {} } })

    expect(tracker.asked).toHaveLength(1)
    expect(source.asked, 'an entry left out is never subscribed').toHaveLength(0)
  })

  test('stamps the root context onto the input when there is one, and leaves the variables alone when there is not', () => {
    const media = fake('media')
    const tracker = fake('tracker')
    const root = openRoot('MEDIA')
    openFanout({ entries: [media], query: 'Q', variables: { input: { uri: 'x:1' } }, root })
    openFanout({ entries: [tracker], query: 'Q', variables: { input: { uri: 'x:1' } } })

    expect(media.asked[0]!.variables.input.context?.rootId).toBe(root.rootId)
    expect(tracker.asked[0]!.variables, 'a TrackingInput has no context field to receive one').toEqual({ input: { uri: 'x:1' } })
    closeRoot(root.rootId)
  })

  test('an entry that cannot start is skipped and the rest still answer', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken: FanoutEntry = { name: 'broken', client: { subscription: () => { throw new Error('no') } } }
    const other = fake('other')
    const seen: string[] = []
    const fanout = openFanout({ entries: [broken, other], query: 'Q', variables: {}, onResult: entry => { seen.push(entry.name) } })
    other.emit({})

    expect(seen).toEqual(['other'])
    expect(fanout.subscriptions).toHaveLength(1)
    expect(errors).toHaveBeenCalledOnce()
  })

  test('a hook that throws on one result costs that result and nothing else', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const stub = fake('stub')
    const seen: unknown[] = []
    openFanout({
      entries: [stub],
      query: 'Q',
      variables: {},
      onResult: (_entry, result) => {
        if (result === 'bad') throw new Error('unreadable')
        seen.push(result)
      },
    })
    stub.emit('bad')
    stub.emit('good')

    expect(seen).toEqual(['good'])
  })

  test('a late joiner joins once, and leaving unsubscribes it and drops it from the teardown list', () => {
    const early = fake('early')
    const late = fake('late')
    const fanout = openFanout({ entries: [early], query: 'Q', variables: {} })
    joinFanout(fanout, late)
    joinFanout(fanout, late)

    expect(late.asked).toHaveLength(1)
    expect(fanout.subscriptions).toHaveLength(2)

    leaveFanout(fanout, late)
    expect(late.unsubscribed).toBe(1)
    expect(fanout.subscriptions).toHaveLength(1)
  })

  test('an uncooperative provider cannot block teardown, keep the page pending or publish after removal', () => {
    const source = fake('bad cleanup')
    const other = fake('healthy')
    const onResult = vi.fn()
    const settling = createSettling(vi.fn())
    const fanout = openFanout({ entries: [source, other], query: 'Q', variables: {}, settling, onResult })
    const unsubscribe = vi.fn(() => { throw new Error('closed') })
    const original = source.client.subscription
    source.client.subscription = (...args) => {
      const operation = original(...args)
      return { subscribe: sink => { operation.subscribe(sink); return { unsubscribe } } }
    }
    leaveFanout(fanout, source)
    joinFanout(fanout, source)
    expect(() => leaveFanout(fanout, source)).not.toThrow()
    expect(unsubscribe).toHaveBeenCalledOnce()
    source.emit({ data: 'too late' })
    other.emit({ data: 'ok', hasNext: false })
    expect(onResult).toHaveBeenCalledOnce()
    expect(onResult).toHaveBeenCalledWith(other, { data: 'ok', hasNext: false })
    expect(settling.settled()).toBe(true)
  })
})

describe('a ranked list with a second provider', () => {
  const start = (enabled = () => true, primary = fake('first')) => {
    vi.useFakeTimers()
    const backup = fake('backup')
    const unrelated = fake('unrelated')
    const seen: string[] = []
    const settling = createSettling(vi.fn())
    const fanout = openFanout({
      entries: [unrelated], query: 'Q', variables: {}, settling,
      onResult: (_, result) => { if (result.title) seen.push(result.title) },
    })
    const stop = joinWithFallback(fanout, primary, backup, result => !!result.title, enabled, 100)
    unrelated.emit({ title: 'other', hasNext: false })
    return { primary, backup, seen, settling, stop }
  }

  test('a result in the final event needs only one request', () => {
    const { primary, backup, seen, settling } = start()
    primary.emit({ title: 'first', hasNext: false })
    vi.advanceTimersByTime(120)
    expect(backup.asked).toHaveLength(0)
    expect(seen).toEqual(['other', 'first'])
    expect(settling.settled()).toBe(true)
  })

  test('an empty or failed answer starts its replacement immediately, without a false settled state', () => {
    const { primary, backup, seen, settling } = start()
    primary.emit({ data: null, hasNext: false })
    expect(backup.asked).toHaveLength(1)
    expect(settling.settled()).toBe(false)
    backup.emit({ title: 'second', hasNext: false })
    expect(seen).toEqual(['other', 'second'])
    expect(settling.settled()).toBe(true)
  })

  test('a source that cannot subscribe still leaves its replacement available', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = fake('broken')
    broken.client.subscription = () => { throw new Error('offline') }
    const { backup, seen } = start(() => true, broken)
    backup.emit({ title: 'second', hasNext: false })
    expect(seen).toEqual(['other', 'second'])
  })

  test('a hung provider does not delay other sources, and its late result cannot reorder the list', () => {
    const { primary, backup, seen, settling } = start()
    vi.advanceTimersByTime(99)
    expect(seen).toEqual(['other'])
    expect(backup.asked).toHaveLength(0)
    vi.advanceTimersByTime(1)
    backup.emit({ title: 'second', hasNext: false })
    expect(primary.unsubscribed).toBe(1)
    expect(settling.settled()).toBe(true)
    primary.emit({ title: 'late', hasNext: false })
    expect(seen).toEqual(['other', 'second'])
  })

  test('a fast primary still wins when the backup is slow or fails', () => {
    const { primary, backup, seen } = start()
    vi.advanceTimersByTime(100)
    backup.emit({ error: true, hasNext: false })
    primary.emit({ title: 'first', hasNext: false })
    expect(seen).toEqual(['other', 'first'])
  })

  test('a closed request and a disabled source both spare the backup', () => {
    const closed = start()
    closed.stop()
    const disabled = start(() => false)
    disabled.primary.emit({ hasNext: false })
    vi.advanceTimersByTime(200)
    expect(closed.backup.asked).toHaveLength(0)
    expect(disabled.backup.asked).toHaveLength(0)
  })
})

describe('rejoinFanout, a source asked its question again', () => {
  test('asks the entry again as it first was, in place of its last ask, and resolves once that answer ends', async () => {
    const source = fake('source')
    const other = fake('other')
    const settled = vi.fn()
    const settling = createSettling(settled)
    const fanout = openFanout({ entries: [source, other], query: 'Q', variables: { input: { uri: 'ag:(jw:92641)' } }, settling })
    source.emit({ data: { media: null }, hasNext: false })
    other.emit({ data: { media: null }, hasNext: false })
    expect(settled).toHaveBeenCalledTimes(1)

    let done = false
    const again = rejoinFanout(fanout, source).then(() => { done = true })
    expect(source.asked.map(({ variables }) => variables)).toEqual([{ input: { uri: 'ag:(jw:92641)' } }, { input: { uri: 'ag:(jw:92641)' } }])
    expect(source.unsubscribed).toBe(1)
    expect(other.asked).toHaveLength(1)
    expect(fanout.subscriptions).toHaveLength(2)
    expect(settling.settled(), 'the page hears the media settle again only once this answer ends').toBe(false)
    await Promise.resolve()
    expect(done).toBe(false)

    source.emit({ data: { media: { uri: 'mixsrc:tt1375666' } }, hasNext: false })
    await again
    expect(settling.settled()).toBe(true)
    expect(settled).toHaveBeenCalledTimes(2)
  })

  test('an entry the fan-out never asked is not asked', async () => {
    const asked = fake('asked')
    const never = fake('never')
    const fanout = openFanout({ entries: [asked], query: 'Q', variables: {} })
    await rejoinFanout(fanout, never)
    expect(never.asked).toHaveLength(0)
    expect(asked.unsubscribed).toBe(0)
  })

  test('an answer that never ends is waited for no longer than the bound', async () => {
    vi.useFakeTimers()
    const source = fake('source')
    const fanout = openFanout({ entries: [source], query: 'Q', variables: {} })
    let done = false
    void rejoinFanout(fanout, source).then(() => { done = true })
    await vi.advanceTimersByTimeAsync(ASK_BOUND_MS - 1)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toBe(true)
  })
})

describe('collectUris, the media page hook', () => {
  test('only usable addresses reach the shared page reader', () => {
    const inserted = new Set<string>()
    const collect = collectUris(result => result.nodes, inserted)
    collect(fake('one'), { nodes: [null, 'one:1', {}, 42, ''] })
    collect(fake('two'), { nodes: 'bad' })
    expect([...inserted]).toEqual(['one:1'])
  })

  test('gathers every uri every answer names into one set', () => {
    const a = fake('a')
    const b = fake('b')
    const inserted = new Set<string>()
    openFanout({
      entries: [a, b],
      query: 'Q',
      variables: {},
      onResult: collectUris((result: { nodes: string[] }) => result.nodes, inserted),
    })
    a.emit({ nodes: ['a:1', 'a:2'] })
    b.emit({ nodes: ['b:1', 'a:1'] })

    expect([...inserted].sort()).toEqual(['a:1', 'a:2', 'b:1'])
  })
})

describe('settling, what the media page waits on before it says a media has no episodes', () => {
  const settlingFanout = (entries: Fake[]) => {
    const onSettled = vi.fn()
    const settling = createSettling(onSettled)
    const fanout = openFanout({ entries, query: 'Q', variables: {}, settling })
    return { fanout, settling, onSettled }
  }

  test('settles once every entry asked has answered for the last time, and not before', () => {
    const anilist = fake('anilist')
    const anizip = fake('anizip')
    const { settling, onSettled } = settlingFanout([anilist, anizip])

    anilist.emit({ data: {}, hasNext: true })
    anilist.emit({ data: {}, hasNext: false })
    expect(settling.settled(), 'anizip is still out').toBe(false)
    anizip.emit({ data: {}, hasNext: true })
    expect(settling.settled(), 'a payload that is not the last').toBe(false)

    anizip.emit({ data: {}, hasNext: false })
    expect(settling.settled()).toBe(true)
    expect(onSettled).toHaveBeenCalledOnce()
  })

  test('an entry that never answers counts as settled once the bound has passed', () => {
    vi.useFakeTimers()
    const anilist = fake('anilist')
    const { settling, onSettled } = settlingFanout([anilist, fake('never')])
    anilist.emit({ hasNext: false })

    vi.advanceTimersByTime(ASK_BOUND_MS - 1)
    expect(settling.settled()).toBe(false)
    vi.advanceTimersByTime(1)
    expect(settling.settled()).toBe(true)
    expect(onSettled).toHaveBeenCalledOnce()
  })

  test('an entry that cannot start holds nothing', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = { name: 'broken', client: { subscription: () => { throw new Error('no') } } } as unknown as Fake
    const other = fake('other')
    const { settling } = settlingFanout([broken, other])
    other.emit({ hasNext: false })

    expect(settling.settled()).toBe(true)
  })

  test('an entry asked again is out again until that answer ends', () => {
    const anilist = fake('anilist')
    const cr = fake('cr')
    const { fanout, settling, onSettled } = settlingFanout([anilist])
    anilist.emit({ hasNext: false })
    expect(settling.settled(), 'the control: settled before the re-ask').toBe(true)

    askEntry(fanout, cr, { input: { uri: 'ag:(anilist:1,cr:1)' } })
    expect(settling.settled()).toBe(false)
    cr.emit({ hasNext: false })
    expect(settling.settled()).toBe(true)
    expect(onSettled).toHaveBeenCalledTimes(2)
  })

  // the urql client every source answers through ends each subscription on a `hasNext: false` result,
  // and the count rests on it: a stream that answered, one that answered nothing, and one that failed
  test("a real urql client ends every source's answer on a result the count reads", async () => {
    const server = createYoga({
      schema: createSchema({
        typeDefs: 'type Query { _: Int } type Subscription { answered: Int, nothing: Int, failed: Int }',
        resolvers: {
          Subscription: {
            answered: { subscribe: async function* () { yield { answered: 1 } } },
            nothing: { subscribe: async function* () { yield* [] } },
            failed: { subscribe: async function* () { yield await Promise.reject(new Error('upstream down')) } },
          },
        },
      }),
      logging: false,
    })
    const client = new Client({
      url: 'http://d/graphql',
      exchanges: [fetchExchange],
      fetchSubscriptions: true,
      fetch: (input, init) => server.handleRequest(new Request(input, init), {}) as Promise<Response>,
    })
    for (const field of ['answered', 'nothing', 'failed']) {
      const settled = new Promise<void>(resolve => {
        openFanout({ entries: [{ name: field, client }], query: `subscription { ${field} }`, variables: {}, settling: createSettling(resolve) })
      })
      expect(await Promise.race([settled.then(() => 'settled'), new Promise(resolve => setTimeout(() => resolve('still out'), 1_000))]), field).toBe('settled')
    }
  })
})
