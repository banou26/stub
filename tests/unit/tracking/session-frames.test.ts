// The session frame manager over a fake Frame: the page script it evaluates and the port it posts,
// served here over a real MessageChannel by a fake page, one page per document the frame holds, each
// its own realm, where READ_SESSION_INSTALL runs as FKN runs a source string.
import { afterEach, describe, expect, test, vi } from 'vite-plus/test'

import type { Frame } from '@fkn/lib'

import { createContext, runInContext, type Context } from 'node:vm'

import { expose } from 'osra'

import { CallInterrupted, READ_SESSION_INSTALL, SESSION_INSTALL, SESSION_PORT_MESSAGE, createSessionFrames, type ServeArg, type SessionSite } from '../../../src/tracking/session-frames'

type PageApi = { ask: (question: string) => Promise<string> }

const SITE: SessionSite = {
  id: 'anilist',
  url: 'https://anilist.co/terms',
  origin: 'https://anilist.co',
  domains: ['anilist.co'],
  reason: 'Read your list',
  pageScript: 'function (arg) { return "installed" }',
}

const ports: MessagePort[] = []
afterEach(() => { while (ports.length) ports.pop()!.close() })

/**
 * When the document a `goto(url, { waitUntil: 'commit' })` brings is reported, as FKN does since
 * fkn-client 5ff7f147. `held`, the cloud's early goto before @fkn/lib 0.9.42: the goto answers before
 * its document commits, a call made meanwhile waits for it, and the commit is reported before that
 * call answers. `load`, the extension: the goto answers once the document started, calls run on it at
 * once, and it is reported on the iframe's load, which the test fires with `load()`. `early`, the extension on a fast page: that load
 * comes before the goto answers. `never`: nothing is reported for it. On the extension a page that
 * moves before its load is `load` with no `load()`: its document is never reported.
 */
type GotoReport = 'held' | 'load' | 'early' | 'never'

const REPORTS: GotoReport[] = ['held', 'load', 'early', 'never']

const newRealm = () => createContext() as Context & Record<symbol, unknown>

// what a page's fetch rejects with on Firefox when the request is dropped, or the page starts to leave
const FIREFOX_FETCH_FAILED = 'NetworkError when attempting to fetch resource.'

// what @fkn/lib's goto rejects with past its deadline, as the extension's does for a site it cannot reach
class TimeoutError extends Error {
  override name = 'TimeoutError'
}

const runInPage = (source: string, realm: Context, arg: unknown) =>
  (runInContext(`(${source}\n)`, realm) as (arg: unknown) => unknown)(arg)

/**
 * A Frame whose page serves `ask` over the port its document's install was sent, answering with the
 * number of the document it runs in; a document that left answers nothing, as its port died with it.
 * The page script lands a task after it is evaluated, so a read can find a document before it does.
 * `hang` makes that document's answers wait, and `leave` then fails them as Firefox fails a leaving
 * page's fetches, before the next document is reported. `fail` fails the next answers on a page that
 * stays, as a dropped fetch does, and `refuse` throws the page script's own error. `order` records each
 * report and each install as it lands, and `reached` every question that reached a page, answered or not.
 */
const fakeFrame = ({ serve = true, report = 'held' as GotoReport, blank = false, siteUrl = SITE.url } = {}) => {
  let document = -1
  let realm = newRealm()
  let committed = Promise.resolve()
  let url = ''
  const listeners = new Set<(event: { type: 'document', origin: string }) => void>()
  const hanging = new Set<number>()
  const waiting = new Map<number, Set<(error: Error) => void>>()
  const failures: Error[] = []
  const order: string[] = []
  const reached: string[] = []

  const arrive = () => {
    document++
    realm = newRealm()
  }
  const reportDocument = () => {
    order.push(`document ${document}`)
    const current = [...listeners]
    for (const listener of current) listener({ type: 'document', origin: SITE.origin })
  }
  const serving = () => runInPage(READ_SESSION_INSTALL, realm, SESSION_INSTALL)

  const evaluate = vi.fn(async (source: string, arg: unknown) => {
    await committed
    if (source !== SITE.pageScript) return runInPage(source, realm, arg)
    await new Promise(resolve => setTimeout(resolve))
    realm[Symbol.for(SESSION_INSTALL)] = { key: (arg as ServeArg).key }
    order.push(`install ${document}`)
    return 'installed'
  })
  const installs = () => evaluate.mock.calls.filter(([source]) => source === SITE.pageScript)
  const postMessage = vi.fn(async (message: { type: string, key: string }, _origin: string, transfer: MessagePort[]) => {
    const port = transfer[0]!
    ports.push(port)
    await committed
    const own = document
    if (!serve || message.type !== SESSION_PORT_MESSAGE || message.key !== serving()) return
    void expose<PageApi>({
      ask: async question => {
        reached.push(question)
        const failure = failures.shift()
        if (failure) throw failure
        if (hanging.has(own) || own !== document) {
          await new Promise<never>((_resolve, reject) => {
            if (own === document) waiting.set(own, (waiting.get(own) ?? new Set()).add(reject))
          })
        }
        return `${question} from document ${own}`
      },
    }, { transport: port })
  })
  const goto = vi.fn(async (to: string, _options?: unknown) => {
    url = to
    if (report === 'held') {
      committed = new Promise(resolve => setTimeout(() => {
        arrive()
        reportDocument()
        resolve()
      }))
      return
    }
    arrive()
    if (report === 'early') reportDocument()
  })
  const on = vi.fn((_type: 'document', listener: (event: { type: 'document', origin: string }) => void, options?: { signal?: AbortSignal }) => {
    listeners.add(listener)
    options?.signal?.addEventListener('abort', () => listeners.delete(listener))
  })

  const frame = { evaluate, postMessage, goto, on, url: () => url } as unknown as Frame

  return {
    frame,
    /** A new attachment, on nothing, or with `blank` on an empty document already at the site's url, as @fkn/lib's `url()` answers it. */
    attached: () => {
      url = ''
      if (blank) {
        arrive()
        url = new URL(siteUrl).href
      }
      return frame
    },
    evaluate,
    /** The page script's evaluates, apart from the reads of which install a document serves. */
    installs,
    postMessage,
    goto,
    listeners,
    order,
    reached,
    /** The page moved: a new document, and nothing the last install left behind. */
    newDocument: () => {
      arrive()
      reportDocument()
    },
    /** The extension's report of the document the frame already holds, on the iframe's load. */
    load: reportDocument,
    hang: () => hanging.add(document),
    leave: () => {
      for (const reject of waiting.get(document) ?? []) reject(new TypeError(FIREFOX_FETCH_FAILED))
      waiting.delete(document)
    },
    fail: (times = 1) => { for (let time = 0; time < times; time++) failures.push(new TypeError(FIREFOX_FETCH_FAILED)) },
    refuse: (message: string) => { failures.push(new Error(message)) },
  }
}

const setup = ({ serve = true, connectTimeoutMs = 2_000, callTimeoutMs = 2_000, report = 'held' as GotoReport, blank = false, siteUrl = SITE.url, retryMs = 1_000 } = {}) => {
  const page = fakeFrame({ serve, report, blank, siteUrl })
  const removed: number[] = []
  const teardown: string[] = []
  let mounted = 0
  const mount = vi.fn(() => {
    const index = ++mounted
    return { iframe: { index } as unknown as HTMLIFrameElement, remove: () => { teardown.push('remove'); removed.push(index) } }
  })
  const attach = vi.fn(async (_options: unknown, _onClose?: () => void) => page.attached())
  let keys = 0
  const frames = createSessionFrames<PageApi>([{ ...SITE, url: siteUrl }], {
    attach,
    mount,
    connect: (port, unregisterSignal) => {
      ports.push(port)
      unregisterSignal.addEventListener('abort', () => { teardown.push('unregister') })
      return expose<PageApi>({}, { transport: port, unregisterSignal })
    },
    appOrigin: 'https://anime.fkn.app',
    key: () => `key-${++keys}`,
    connectTimeoutMs,
    callTimeoutMs,
    retryMs,
  })
  const ask = (question: string) => frames.use('anilist', api => api.ask(question))
  return { ...page, frames, attach, mount, removed, teardown, ask }
}

describe('the session frame', () => {
  test('retiring an account during attach never retries on the next account', async () => {
    const { frames, reached, attach } = setup()
    const scope = new AbortController()
    const reading = frames.use('anilist', api => api.ask('old account'), { signal: scope.signal })
    scope.abort()
    frames.reload('anilist')
    await expect(reading).rejects.toMatchObject({ name: 'AbortError' })
    expect(attach).toHaveBeenCalledOnce()
    expect(reached).toEqual([])
  })

  test('a late port handoff cannot start a connection after its frame has gone', async () => {
    const { frames, postMessage, reached, removed } = setup()
    const sent = Promise.withResolvers<void>()
    const held = Promise.withResolvers<void>()
    postMessage.mockImplementationOnce(async (_message, _origin, [port]) => {
      port!.close()
      sent.resolve()
      await held.promise
    })
    const scope = new AbortController()
    const reading = frames.use('anilist', api => api.ask('old account'), { signal: scope.signal })
    await sent.promise
    scope.abort()
    frames.reload('anilist')
    held.resolve()
    await expect(reading).rejects.toMatchObject({ name: 'AbortError' })
    expect(removed).toEqual([1])
    expect(ports).toHaveLength(0)
    expect(reached).toEqual([])
  })

  test('attaches nothing until a session is used', async () => {
    const { attach, mount, ask } = setup()
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(mount).not.toHaveBeenCalled()
    expect(attach).not.toHaveBeenCalled()

    await ask('hello')
    expect(mount).toHaveBeenCalledTimes(1)
    expect(attach).toHaveBeenCalledTimes(1)
  })

  test("attaches a hidden frame on the site's page with the evaluation ask, and installs the page script once", async () => {
    const { attach, goto, evaluate, installs, postMessage, ask } = setup()

    expect(await ask('hello')).toBe('hello from document 0')

    expect(attach).toHaveBeenCalledWith({ site: 'anilist', iframe: { index: 1 }, url: 'https://anilist.co/terms', domains: ['anilist.co'], permissions: [{ category: 'evaluation', reason: 'Read your list' }] }, expect.any(Function))
    expect(goto).toHaveBeenCalledWith('https://anilist.co/terms', { waitUntil: 'commit' })
    expect(installs()).toHaveLength(1)
    expect(evaluate).toHaveBeenCalledWith(SITE.pageScript, { kind: 'serve', appOrigin: 'https://anime.fkn.app', key: 'key-1' })
    expect(postMessage).toHaveBeenCalledTimes(1)
    const [message, origin, transfer] = postMessage.mock.calls[0]!
    expect(message).toEqual({ type: SESSION_PORT_MESSAGE, key: 'key-1' })
    expect(origin).toBe('https://anilist.co')
    expect(transfer).toHaveLength(1)
    expect(transfer[0]).toBeInstanceOf(MessagePort)

    expect(await ask('again')).toBe('again from document 0')
    expect(installs(), 'the port is reused').toHaveLength(1)
  })

  test('uses that start together share one attach and one install', async () => {
    const { attach, installs, ask } = setup()
    expect(await Promise.all([ask('a'), ask('b'), ask('c')])).toEqual(['a from document 0', 'b from document 0', 'c from document 0'])
    expect(attach).toHaveBeenCalledTimes(1)
    expect(installs()).toHaveLength(1)
  })

  test.each(REPORTS)('every document the frame reports gets exactly one install, and later calls reach the page in it (goto %s)', async report => {
    const { installs, postMessage, newDocument, ask } = setup({ report })
    await ask('first')

    newDocument()
    await vi.waitFor(() => expect(installs(), 'installed on the report, before any call').toHaveLength(2))
    expect(await ask('second')).toBe('second from document 1')
    expect(postMessage).toHaveBeenCalledTimes(2)
    expect(installs()[1]![1]).toMatchObject({ key: 'key-2' })

    newDocument()
    expect(await ask('third')).toBe('third from document 2')
    expect(installs()).toHaveLength(3)
  })

  test.each(REPORTS)('a call the next document cut short runs once more on the page installed there (goto %s)', async report => {
    const { hang, newDocument, ask } = setup({ report })
    await ask('warm')
    hang()

    const answer = ask('cut short')
    await new Promise(resolve => setTimeout(resolve, 20))
    newDocument()

    expect(await answer).toBe('cut short from document 1')
  })

  test.each(REPORTS)('a call whose page failed its fetch as it left, as Firefox does, runs once more on the next document (goto %s)', async report => {
    // far past this test's timeout: the call has to run again as the next document lands, not after this
    const { hang, leave, newDocument, reached, ask } = setup({ report, retryMs: 60_000 })
    await ask('warm')
    hang()

    const answer = ask('cut short')
    answer.catch(() => {})
    await vi.waitFor(() => expect(reached).toContain('cut short'))
    leave()
    await new Promise(resolve => setTimeout(resolve, 20))
    newDocument()

    expect(await answer).toBe('cut short from document 1')
  }, 5_000)

  test.each(REPORTS)('a call whose page failed its fetch as it left, then held on past retryMs, runs on the next document once it lands (goto %s)', async report => {
    const { hang, leave, newDocument, reached, ask } = setup({ report, retryMs: 50 })
    await ask('warm')
    hang()

    const answer = ask('cut short')
    answer.catch(() => {})
    await vi.waitFor(() => expect(reached).toContain('cut short'))
    leave()
    await vi.waitFor(() => expect(reached.filter(question => question === 'cut short'), 'run again on the page still leaving').toHaveLength(2))
    newDocument()

    expect(await answer).toBe('cut short from document 1')
    expect(reached.filter(question => question === 'cut short')).toHaveLength(3)
  })

  test('a call that failed on a page that stays runs once more on it, and the page is kept', async () => {
    const { fail, reached, attach, removed, ask } = setup({ retryMs: 20 })
    await ask('warm')

    fail()
    expect(await ask('dropped')).toBe('dropped from document 0')
    expect(reached.filter(question => question === 'dropped')).toHaveLength(2)
    expect(removed).toEqual([])
    expect(attach).toHaveBeenCalledTimes(1)
  })

  test('a call that fails twice rejects with what the page said, and the next use loads a fresh page without telling the watchers', async () => {
    const { frames, fail, reached, attach, removed, ask } = setup({ retryMs: 20 })
    const watcher = vi.fn()
    frames.watch('anilist', watcher)
    await ask('warm')

    fail(2)
    await expect(ask('dropped')).rejects.toThrow(FIREFOX_FETCH_FAILED)
    expect(reached.filter(question => question === 'dropped')).toHaveLength(2)
    expect(removed, 'the page whose fetches kept failing is taken out').toEqual([1])

    expect(await ask('after')).toBe('after from document 1')
    expect(attach).toHaveBeenCalledTimes(2)
    expect(watcher, 'no tracker is woken, so none reads before its own retry').not.toHaveBeenCalled()
  })

  test('a call the page script refused is not run again', async () => {
    const { refuse, reached, ask } = setup({ retryMs: 20 })
    await ask('warm')

    refuse('anilist.co served no CSRF token to this page')
    await expect(ask('refused')).rejects.toThrow('anilist.co served no CSRF token to this page')
    expect(reached.filter(question => question === 'refused')).toHaveLength(1)
  })

  test('a call its page did not answer in time is not run again', async () => {
    const { hang, reached, ask } = setup({ callTimeoutMs: 100, retryMs: 20 })
    await ask('warm')
    hang()

    await expect(ask('silent')).rejects.toThrow('https://anilist.co did not answer within 0.1 s')
    expect(reached.filter(question => question === 'silent')).toHaveLength(1)
  })

  test('a check started by a reload only hears the next session change', () => {
    const { frames } = setup()
    const newRead = vi.fn()
    const removed = vi.fn()
    frames.watch('anilist', () => {
      stop()
      frames.watch('anilist', newRead)
    })
    const stop = frames.watch('anilist', removed)
    frames.reload('anilist')
    expect(newRead).not.toHaveBeenCalled()
    expect(removed).not.toHaveBeenCalled()
    frames.reload('anilist')
    expect(newRead).toHaveBeenCalledOnce()
  })

  test('reload drops the frame and tells the watchers, and the next use attaches a new one', async () => {
    const { frames, attach, removed, teardown, listeners, ask } = setup()
    const watcher = vi.fn()
    frames.watch('anilist', watcher)
    await ask('before')

    frames.reload('anilist')
    expect(watcher).toHaveBeenCalledTimes(1)
    expect(teardown).toEqual(['unregister', 'remove'])
    expect(removed).toEqual([1])
    expect(listeners.size, 'the old frame is no longer listened to').toBe(0)

    expect(await ask('after'), "the new frame's goto brought a document of its own").toBe('after from document 1')
    expect(attach).toHaveBeenCalledTimes(2)
  })

  // Mutation: tell the watchers, as reload does, and every tracker reads its whole list again.
  test('reattach drops the frame and tells no watcher, and the next use attaches the page again', async () => {
    const { frames, attach, removed, listeners, ask } = setup()
    const watcher = vi.fn()
    frames.watch('anilist', watcher)
    await ask('before')

    frames.reattach('anilist')
    expect(watcher, 'nothing about the session changed for the watchers').not.toHaveBeenCalled()
    expect(removed).toEqual([1])
    expect(listeners.size, 'the old frame is no longer listened to').toBe(0)

    expect(await ask('after'), 'attached afresh, which is what copies the viewer cookies in again').toBe('after from document 1')
    expect(attach).toHaveBeenCalledTimes(2)
  })

  test('a frame whose attachment FKN ended drops it, tells no watcher, and the next use attaches again', async () => {
    const { frames, attach, removed, ask } = setup()
    const watcher = vi.fn()
    frames.watch('anilist', watcher)
    await ask('before')

    attach.mock.lastCall?.[1]?.()
    expect(removed).toEqual([1])
    expect(watcher).not.toHaveBeenCalled()

    expect(await ask('after')).toBe('after from document 1')
    expect(attach).toHaveBeenCalledTimes(2)
  })

  test('a read in flight when FKN ended the attachment runs again on the next one', async () => {
    const { attach, hang, leave, reached, ask } = setup()
    await ask('warm')
    hang()

    const running = ask('read')
    await vi.waitFor(() => expect(reached).toContain('read'))
    attach.mock.lastCall?.[1]?.()
    // the page reached the network through FKN's frame, so its fetch fails
    leave()

    expect(await running).toBe('read from document 1')
    expect(attach).toHaveBeenCalledTimes(2)
  })

  test('the end of an attachment already dropped leaves the one after it alone', async () => {
    const { frames, attach, removed, ask } = setup()
    await ask('before')
    const ended = attach.mock.lastCall?.[1]
    frames.reattach('anilist')
    await ask('after')

    ended?.()
    expect(removed).toEqual([1])
    expect(await ask('still')).toBe('still from document 1')
    expect(attach).toHaveBeenCalledTimes(2)
  })

  test('a frame that could not attach is tried again on the next use', async () => {
    const { attach, frame, removed, ask } = setup()
    attach.mockRejectedValueOnce(new Error('FKN is not reachable'))

    await expect(ask('first')).rejects.toThrow('FKN is not reachable')
    expect(removed).toEqual([1])
    attach.mockResolvedValue(frame)
    expect(await ask('second')).toBe('second from document 0')
    expect(attach).toHaveBeenCalledTimes(2)
  })

  test('a page that did not load in time rejects as a fetch that got no answer, and the next use loads it again', async () => {
    const { goto, attach, removed, ask } = setup()
    const timedOut = new TimeoutError('frame goto: documentstart timed out')
    goto.mockRejectedValueOnce(timedOut)

    const failure = await ask('offline').catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(TypeError)
    expect((failure as Error).cause).toBe(timedOut)
    expect(removed).toEqual([1])

    expect(await ask('back')).toBe('back from document 0')
    expect(attach).toHaveBeenCalledTimes(2)
  })

  test('the control: a goto refused for another reason rejects with its own error', async () => {
    const { goto, ask } = setup()
    goto.mockRejectedValueOnce(new Error('frame goto: the viewer declined'))

    const failure = await ask('declined').catch((error: unknown) => error)
    expect(failure).not.toBeInstanceOf(TypeError)
    expect((failure as Error).message).toBe('frame goto: the viewer declined')
  })

  test('a page that never answers on its port fails by name, and the next use installs again', async () => {
    const { installs, ask } = setup({ serve: false, connectTimeoutMs: 50 })

    await expect(ask('first')).rejects.toThrow('https://anilist.co did not answer')
    await expect(ask('second')).rejects.toThrow('did not answer')
    expect(installs()).toHaveLength(2)
  })
})

describe("the goto's own document is installed once, whenever its report lands", () => {
  test('on the cloud, reported while the first install is held for it', async () => {
    const { installs, postMessage, order, newDocument, ask } = setup({ report: 'held' })

    expect(await ask('first')).toBe('first from document 0')
    // the order FKN's reviewers measured on production, so the fake can express the double install
    expect(order).toEqual(['document 0', 'install 0'])
    expect(installs()).toHaveLength(1)
    expect(postMessage).toHaveBeenCalledTimes(1)

    newDocument()
    expect(await ask('second')).toBe('second from document 1')
    expect(order).toEqual(['document 0', 'install 0', 'document 1', 'install 1'])
  })

  test('on the extension, reported on its load after the first install answered', async () => {
    const { installs, postMessage, order, load, newDocument, ask } = setup({ report: 'load' })

    expect(await ask('first')).toBe('first from document 0')
    load()
    expect(await ask('again')).toBe('again from document 0')
    expect(order).toEqual(['install 0', 'document 0'])
    expect(installs()).toHaveLength(1)
    expect(postMessage).toHaveBeenCalledTimes(1)

    newDocument()
    expect(await ask('second')).toBe('second from document 1')
    expect(installs()).toHaveLength(2)
  })

  test('on the extension, reported before the goto answered, and the next document is still installed', async () => {
    const { installs, order, newDocument, ask } = setup({ report: 'early' })

    expect(await ask('first')).toBe('first from document 0')
    expect(order).toEqual(['document 0', 'install 0'])

    newDocument()
    expect(await ask('second')).toBe('second from document 1')
    expect(installs()).toHaveLength(2)
  })

  test('a page that never reports it is installed on first use, without waiting for a report', async () => {
    const { installs, order, ask } = setup({ report: 'never' })

    expect(await ask('first')).toBe('first from document 0')
    expect(order).toEqual(['install 0'])
    expect(installs()).toHaveLength(1)
  })
})

describe("a frame the attach already put on the site's page", () => {
  test('is sent no goto, and its document and every later one gets one install', async () => {
    const { goto, installs, newDocument, ask } = setup({ blank: true })

    expect(await ask('first')).toBe('first from document 0')
    expect(goto).not.toHaveBeenCalled()
    expect(installs()).toHaveLength(1)

    newDocument()
    expect(await ask('second')).toBe('second from document 1')
    expect(installs()).toHaveLength(2)
  })

  test('is sent no goto when the url it answers is the site url written another way', async () => {
    const { goto, ask } = setup({ blank: true, siteUrl: 'https://AniList.co' })

    expect(await ask('first')).toBe('first from document 0')
    expect(goto).not.toHaveBeenCalled()
  })
})

describe('a call that must not run twice', () => {
  const write = (frames: ReturnType<typeof setup>['frames']) => frames.use('anilist', api => api.ask('write'), { once: true })

  test('a reload while a once call runs rejects with CallInterrupted, and the call reached a page once', async () => {
    const { frames, hang, reached, ask } = setup()
    await ask('warm')
    hang()

    const running = write(frames)
    await vi.waitFor(() => expect(reached).toContain('write'))
    frames.reload('anilist')

    await expect(running).rejects.toBeInstanceOf(CallInterrupted)
    expect(reached.filter(question => question === 'write')).toHaveLength(1)
  })

  test('the control: without once, the same call runs again on the page the reload brings', async () => {
    const { frames, hang, reached, ask } = setup()
    await ask('warm')
    hang()

    const running = frames.use('anilist', api => api.ask('write'))
    await vi.waitFor(() => expect(reached).toContain('write'))
    frames.reload('anilist')

    expect(await running).toBe('write from document 1')
    expect(reached.filter(question => question === 'write')).toHaveLength(2)
  })

  test('a once call that failed is not run again', async () => {
    const { frames, fail, reached, removed, ask } = setup({ retryMs: 20 })
    await ask('warm')

    fail()
    await expect(write(frames)).rejects.toThrow(FIREFOX_FETCH_FAILED)
    expect(reached.filter(question => question === 'write')).toHaveLength(1)
    expect(removed, 'the page is kept').toEqual([])
  })

  test('a once call whose frame was reloaded before the call was made runs, once, on the new one', async () => {
    const { frames, reached } = setup()

    const running = write(frames)
    frames.reload('anilist')

    expect(await running).toMatch(/^write from document \d$/)
    expect(reached.filter(question => question === 'write')).toHaveLength(1)
  })
})

describe('ifAttached', () => {
  test('returns undefined without attaching an idle frame and invokes the callback when already attached', async () => {
    const { frames, attach, ask } = setup()
    const onIdle = vi.fn(async (api: { ask: (q: string) => Promise<string> }) => api.ask('ping'))
    expect(await frames.ifAttached('anilist', onIdle)).toBeUndefined()
    expect(onIdle).not.toHaveBeenCalled()
    expect(attach).not.toHaveBeenCalled()

    await ask('warm')
    expect(await frames.ifAttached('anilist', api => api.ask('ping'))).toBe('ping from document 0')
    expect(attach).toHaveBeenCalledTimes(1)
  })
})
