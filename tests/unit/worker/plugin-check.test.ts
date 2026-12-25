// A plugin source's `check`: what its site asks the viewer to pass in person, which the watch page offers to open.
import { afterEach, expect, test, vi } from 'vite-plus/test'

// see tests/unit/worker/graph/read.test.ts: urql's CommonJS build cannot load here. Each source's client, as a fan-out
// asks it, notes the ask in `events` and ends its answer at once.
const events = vi.hoisted(() => [] as string[])
vi.mock('urql', () => ({
  Client: class {
    subscription() {
      return {
        subscribe: (next: (result: object) => void) => {
          events.push('asked')
          queueMicrotask(() => next({ hasNext: false }))
          return { unsubscribe: () => {} }
        },
      }
    }
  },
  fetchExchange: {},
  mapExchange: () => ({}),
  getOperationName: () => undefined,
}))
// the package's payload, as the port would carry it
const port = vi.hoisted(() => ({ payload: {} as object }))
vi.mock('@fkn/lib/packages', () => ({ attach: async () => port.payload }))

const { openRemoteSettings, proxyRequestToExtractors, registerRemoteExtractor, remoteCheck, finishSourceCheck, unregisterRemoteExtractor } = await import('../../../src/worker/extractor')
const { CHECK_WAIT_MS } = await import('../../../src/worker/plugin-sources')

const PACKAGE = 'https:check.spec.test'
const CHECK = { url: 'https://mixsrc.example/browse/?imdb_id=tt1375666', passed: 'table.search-table' }
const source = (origin: string, fields: object) => ({ origin, originUrl: 'https://mixsrc.example', name: origin, isApiOnly: false, resolvers: {}, ...fields })
const register = (...sources: object[]) => {
  port.payload = { sources }
  return registerRemoteExtractor(new MessageChannel().port1, PACKAGE)
}

afterEach(() => {
  vi.useRealTimers()
  unregisterRemoteExtractor(PACKAGE)
})

test('a source that reports a check on its own site is asked for it, on every call, and answers none once passed', async () => {
  const check = vi.fn(async (): Promise<unknown> => CHECK)
  await register(source('spec-check', { check }))
  expect(await remoteCheck('spec-check')).toMatchObject(CHECK)
  check.mockResolvedValue(null)
  expect(await remoteCheck('spec-check')).toBeUndefined()
  expect(check).toHaveBeenCalledTimes(2)
})

test('a page below the site\'s host is on its site', async () => {
  await register(source('spec-check', { check: async () => ({ url: 'https://www.mixsrc.example/browse/', passed: 'table' }) }))
  expect(await remoteCheck('spec-check')).toMatchObject({ url: 'https://www.mixsrc.example/browse/', passed: 'table' })
})

test.each(['extension', 'cloud'] as const)('passes the %s session hint to the page and the actual session back to the source', async backend => {
  const checkDone = vi.fn(async () => {})
  await register(source('spec-check', { check: async () => ({ ...CHECK, backend, extra: 'ignored' }), checkDone }))
  const answer = (await remoteCheck('spec-check'))!
  expect(answer).toEqual({ ...CHECK, backend, id: expect.any(Number) })
  await finishSourceCheck('spec-check', answer.id, 'passed', 'cloud')
  expect(checkDone).toHaveBeenCalledExactlyOnceWith('cloud')
})

test('unknown hints cannot select an attachment mode or change a legacy check', async () => {
  for (const backend of [undefined, 'synced', 'native', true, { extension: true }]) {
    const checkDone = vi.fn(async () => {})
    await register(source('spec-check', { check: async () => ({ ...CHECK, backend, cookies: 'native' }), checkDone }))
    const answer = (await remoteCheck('spec-check'))!
    expect(answer).toEqual({ ...CHECK, id: expect.any(Number) })
    await finishSourceCheck('spec-check', answer.id, 'dismissed')
    expect(checkDone).toHaveBeenCalledExactlyOnceWith()
  }
})

test('a check anywhere off the source\'s site is no check, so the page has nothing to open', async () => {
  for (const url of ['https://accounts.example.com/signin', 'https://mixsrc.example.example.com/', 'https://notmixsrc.example/', 'http://mixsrc.example/', 'https://mixsrc.example:8443/', 'https://name:pass@mixsrc.example/', 'javascript:alert(1)', 'not a url']) {
    await register(source('spec-check', { check: async () => ({ url, passed: 'body' }) }))
    expect(await remoteCheck('spec-check'), url).toBeUndefined()
  }
})

test('matching non-web schemes cannot trigger automatic navigation', async () => {
  for (const url of ['file:///tmp/test', 'javascript:alert(1)', 'ftp://mixsrc.example/']) {
    await register(source('spec-check', { originUrl: url, check: async () => ({ url, passed: 'body' }) }))
    expect(await remoteCheck('spec-check'), url).toBeUndefined()
  }
})

test('a malformed, rejected or late answer is no check', async () => {
  for (const answer of [{ url: CHECK.url }, { url: CHECK.url, passed: '' }, { url: CHECK.url, passed: '  ' }, 'https://mixsrc.example/', undefined]) {
    await register(source('spec-check', { check: async () => answer }))
    expect(await remoteCheck('spec-check'), JSON.stringify(answer)).toBeUndefined()
  }
  await register(source('spec-check', { check: async () => { throw new Error('refused') } }))
  expect(await remoteCheck('spec-check')).toBeUndefined()

  vi.useFakeTimers()
  await register(source('spec-check', { check: () => new Promise(() => {}) }))
  const late = remoteCheck('spec-check')
  await vi.advanceTimersByTimeAsync(CHECK_WAIT_MS)
  expect(await late).toBeUndefined()
})

test('a source that serves no check, or is gone, is asked nothing', async () => {
  await register(source('spec-none', {}))
  expect(await remoteCheck('spec-none')).toBeUndefined()
  const check = vi.fn(async () => CHECK)
  await register(source('spec-check', { check }))
  unregisterRemoteExtractor(PACKAGE)
  expect(await remoteCheck('spec-check')).toBeUndefined()
  expect(check).not.toHaveBeenCalled()
})

// a media page's fan-out, open over every source, with what it asked so far cleared
const pages: { close: () => void }[] = []
const openPage = () => {
  pages.push(proxyRequestToExtractors({ params: { query: 'subscription { media }', variables: {} } } as never, { operationName: 'Media' } as never))
  events.length = 0
}
afterEach(() => { while (pages.length) pages.pop()!.close() })

test('dismissal clears the pending check without asking again, even on a second completion', async () => {
  await register(source('spec-check', { check: async () => CHECK, checkDone: async () => { events.push('told') } }))
  openPage()
  const { id } = (await remoteCheck('spec-check'))!
  await finishSourceCheck('spec-check', id, 'dismissed')
  await finishSourceCheck('spec-check', id, 'passed')
  expect(events).toEqual(['told'])
})

test('an earlier connection cannot finish a replacement source’s check or rejoin its searches', async () => {
  const done = Promise.withResolvers<void>()
  await register(source('spec-check', { check: async () => CHECK, checkDone: () => done.promise }))
  openPage()
  const { id } = (await remoteCheck('spec-check'))!
  const finishing = finishSourceCheck('spec-check', id, 'passed')
  const checkDone = vi.fn()
  await register(source('spec-check', { check: async () => CHECK, checkDone }))
  events.length = 0
  done.resolve()
  await finishing
  await finishSourceCheck('spec-check', id, 'passed')
  expect(checkDone).not.toHaveBeenCalled()
  expect(events).toEqual([])
})

test('a late answer from an unregistered source cannot open a check', async () => {
  const answer = Promise.withResolvers<typeof CHECK>()
  await register(source('spec-check', { check: () => answer.promise }))
  const pending = remoteCheck('spec-check')
  unregisterRemoteExtractor(PACKAGE)
  answer.resolve(CHECK)
  expect(await pending).toBeUndefined()
})

test('once the check passes, the source is told before it is asked its question again', async () => {
  await register(source('spec-check', { check: async () => CHECK, checkDone: async () => { events.push('told') } }))
  openPage()
  await finishSourceCheck('spec-check', (await remoteCheck('spec-check'))!.id, 'passed')
  expect(events).toEqual(['told', 'asked'])
})

test('a source that never answers checkDone is asked again after CHECK_WAIT_MS', async () => {
  vi.useFakeTimers()
  await register(source('spec-check', { check: async () => CHECK, checkDone: () => new Promise(() => {}) }))
  openPage()
  let done = false
  void finishSourceCheck('spec-check', (await remoteCheck('spec-check'))!.id, 'passed').then(() => { done = true })
  await vi.advanceTimersByTimeAsync(CHECK_WAIT_MS - 1)
  expect(events).toEqual([])
  await vi.advanceTimersByTimeAsync(1)
  expect(events).toEqual(['asked'])
  expect(done).toBe(true)
})

test('a source that rejects checkDone, or serves none, is asked again', async () => {
  await register(source('spec-check', { check: async () => CHECK, checkDone: async () => { throw new Error('refused') } }))
  openPage()
  await finishSourceCheck('spec-check', (await remoteCheck('spec-check'))!.id, 'passed')
  expect(events).toEqual(['asked'])

  await register(source('spec-check', { check: async () => CHECK }))
  events.length = 0
  await finishSourceCheck('spec-check', (await remoteCheck('spec-check'))!.id, 'passed')
  expect(events).toEqual(['asked'])
})


test('only changed settings re-ask this package’s open sources, without completing a verification', async () => {
  const openSettings = vi.fn().mockResolvedValueOnce('cancelled').mockResolvedValueOnce('changed')
  const checkDone = vi.fn(async () => {})
  port.payload = { sources: [
    source('one', { check: async () => CHECK, checkDone }),
    source('two', {}),
  ], openSettings }
  await registerRemoteExtractor(new MessageChannel().port1, PACKAGE)
  openPage()
  expect(await openRemoteSettings(PACKAGE, 'first')).toBe('cancelled')
  expect(events).toEqual([])
  expect(await openRemoteSettings(PACKAGE, 'second')).toBe('changed')
  expect(events).toEqual(['asked', 'asked'])
  expect(checkDone).not.toHaveBeenCalled()
})
