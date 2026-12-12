import type { Access, LiveActivity, Social } from '@banou/social'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import { createLiveActivitySession, PAUSED_FOR_MS, type WatchingKind, type WatchingMeta } from '../../../src/social/live-activity'

// A session over @banou/social itself, as a page has it, the library built over a stand-in for Social's package behind
// fkn.app's broker (@fkn/lib/packages), as tests/unit/router/settings-tracking.test.tsx builds Tracking. `reached` says
// whether the broker reaches the package, `watches` whether it has a watch call, and `access` what it answers. Its
// watch is the package's (Social's src/package/grants.ts): it reads at once, again each minute, which is how it learns
// what nothing tells it (Social set up, unlocked or back in reach), and at once at `changed()`, as at an answer given in
// this browser, but after its first read nothing while the page is hidden, and tells each answer other than the last.
// Every live activity that reaches it is kept in `sets`, in order. The page shows all along unless a test hides it.

const hub = vi.hoisted(() => {
  const state = {
    reached: true,
    // false: the package has no watch call, as one older than 0.1.2
    watches: true,
    access: { ready: false, reason: 'unavailable' } as import('@banou/social').Access,
    sets: [] as (import('@banou/social').LiveActivity | null)[],
    looks: new Set<() => void>(),
    // the connection made last, and each one made
    close: () => {},
    closes: new Set<() => void>(),
    changed: () => { for (const look of state.looks) look() },
  }
  return state
})
vi.mock('@fkn/lib/packages', () => ({
  install: async () => null,
  connect: async () => {
    if (!hub.reached) throw new Error('unreachable')
    const closed = new Promise<void>(resolve => {
      hub.close = resolve
      hub.closes.add(resolve)
    })
    return {
      remote: {
        access: async () => hub.access,
        watch: async (told: (access: Access) => void) => {
          if (!hub.watches) throw new Error('no such call')
          let last = ''
          let looks = 0
          const look = () => {
            if (looks++ > 0 && document.visibilityState !== 'visible') return
            const now = hub.access
            const said = JSON.stringify(now)
            if (said === last) return
            last = said
            queueMicrotask(() => told(now))
          }
          hub.looks.add(look)
          const lapse = setInterval(look, 60_000)
          const stop = async () => {
            clearInterval(lapse)
            hub.looks.delete(look)
          }
          void closed.then(stop)
          look()
          return stop
        },
        activity: async (_session: string, activity: LiveActivity | null) => { hub.sets.push(activity) },
      },
      closed,
    }
  },
}))

const page = Object.assign(new EventTarget(), { visibilityState: 'visible' as 'visible' | 'hidden' })
vi.stubGlobal('document', page)
vi.stubGlobal('window', new EventTarget())

const ALLOWED: Access = { ready: true, posts: [], activity: true, asked: [] }
const NOT_ALLOWED: Access = { ready: true, posts: [], activity: false, asked: ['activity'] }
const ORIGIN = 'https://stub.fkn.app'
const META: WatchingMeta = { uri: 'ag:(anilist:21)', title: 'One Piece', episodeName: 'E1015', pausedLabel: 'Paused', buttonLabel: 'Watch on Stub' }
const START = 1_700_000_000_000

let social: Social
const sessions: ReturnType<typeof createLiveActivitySession>[] = []
beforeEach(async () => {
  vi.useFakeTimers({ now: START })
  Object.assign(hub, { reached: true, watches: true, access: ALLOWED, sets: [], looks: new Set(), closes: new Set() })
  page.visibilityState = 'visible'
  // a page of its own each test: the library keeps its one connection and its listeners in the module
  vi.resetModules()
  ;({ social } = await import('@banou/social'))
})
afterEach(() => {
  for (const live of sessions.splice(0)) live.dispose()
  for (const close of hub.closes) close()
  vi.useRealTimers()
})

const settle = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve()
}
/** Moves the clock on `ms`, with no report. */
const wait = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms)
  await settle()
}
/** Seconds since the test began. */
const clock = () => (Date.now() - START) / 1000
const session = (kind?: WatchingKind) => {
  const live = createLiveActivitySession(social, { origin: () => ORIGIN, kind })
  sessions.push(live)
  return live
}
/** The player playing on to `until` seconds in, reporting every 5 s as its heartbeat does, where it is now. */
const play = async (live: ReturnType<typeof session>, until: number) => {
  while (clock() < until) {
    live.report({ paused: false, time: clock(), rate: 1, duration: 1440 })
    await wait(5_000)
  }
}
/** What Social showed, in order: each set unlike the one before, as Social takes a set equal to what shows as nothing. */
const showed = () => hub.sets.filter((set, at) => at === 0 || JSON.stringify(set) !== JSON.stringify(hub.sets[at - 1]))
const positions = () => showed().map(set => set?.playback?.position ?? null)
const shownAgain = async () => {
  page.dispatchEvent(new Event('visibilitychange'))
  await settle()
}

describe("a watch started while Social is not ready, over @banou/social's own watch", () => {
  // Mutation: show what plays only at the player's next report, and Social back waits for it.
  for (const reason of ['out of reach', 'unavailable', 'locked', 'setup', 'signed-out'] as const) {
    test(`${reason}: shows once Social is back, at the library's next try or the package's next read, with no report and the page never hidden`, async () => {
      Object.assign(hub, reason === 'out of reach' ? { reached: false } : { access: { ready: false, reason } })
      const live = session()
      live.updateMeta(META)
      await play(live, 50)
      expect(hub.sets, 'nothing while Social is not ready').toEqual([])
      // back at 50 s, which nothing tells: the library tries again each 30 s, the package reads again each minute
      Object.assign(hub, { reached: true, access: ALLOWED })
      await play(live, 55)
      expect(hub.sets, 'not before').toEqual([])
      await wait(5_000)
      expect(positions(), 'at 60 s, where it plays, before its next report').toEqual([60])
      await play(live, 70)
      expect(positions()).toEqual([60, 65])
      live.dispose()
    })
  }

  test('out of reach, then locked, then to be set up, then allowed: nothing until allowed, then within the minute', async () => {
    hub.reached = false
    const live = session()
    live.updateMeta(META)
    await play(live, 50)
    Object.assign(hub, { reached: true, access: { ready: false, reason: 'locked' } })
    await play(live, 110)
    hub.access = { ready: false, reason: 'setup' }
    await play(live, 170)
    hub.access = ALLOWED
    await play(live, 175)
    expect(hub.sets, 'nothing while Social was not ready').toEqual([])
    await wait(5_000)
    expect(positions(), 'the package read it at 180 s, a minute after it connected at 60 s').toEqual([180])
    live.dispose()
  })

  // Where nothing tells the library a change, the session reads the access itself, at a report that plays, at most
  // every ACCESS_AGAIN_MS: in a hidden page the library tries nothing again and Social's package reads nothing until the
  // page shows, and a package older than 0.1.2, under the same connect tag, has no watch. Mutation: read it nowhere, or
  // only in a hidden page, and Social back while a video plays shares none of it until the page is hidden and shown.
  for (const where of ['in a page hidden all along', 'over a package with no watch call'] as const) {
    for (const reason of ['out of reach', 'unavailable'] as const) {
      test(`${reason}, ${where}: shows at the first report 45 s after the session last read Social`, async () => {
        if (where === 'in a page hidden all along') page.visibilityState = 'hidden'
        else hub.watches = false
        Object.assign(hub, reason === 'out of reach' ? { reached: false } : { access: { ready: false, reason } })
        const live = session()
        live.updateMeta(META)
        await play(live, 50)
        Object.assign(hub, { reached: true, access: ALLOWED })
        await play(live, 90)
        expect(hub.sets, 'none at 60 s').toEqual([])
        await play(live, 95)
        expect(positions(), 'at the report of 90 s, 45 s after the one before').toEqual([90])
        live.dispose()
      })
    }
  }

  // the card shows once allowed, from where the video plays then, without waiting for the player's next event
  test('an Allow given on Social while it plays shows it at once, between two reports', async () => {
    hub.access = NOT_ALLOWED
    const live = session()
    live.updateMeta(META)
    await play(live, 50)
    await wait(2_000)
    expect(hub.sets).toEqual([])
    hub.access = ALLOWED
    hub.changed()
    await settle()
    expect(positions()).toEqual([52])
    live.dispose()
  })
})

// Social shows a session's last activity again by itself each time it tells that live activity is allowed: at a page
// shown, over a new connection and at a change. None of these brings back what stub chose not to share, and a read
// never carries where the reader is.
describe('what the library sets again by itself', () => {
  const again = async () => {
    await shownAgain()
    hub.close()
    await settle()
    hub.access = NOT_ALLOWED
    hub.changed()
    await settle()
    hub.access = ALLOWED
    hub.changed()
    await settle()
    await shownAgain()
  }

  test('a title the viewer keeps out, shown before or never, stays unshared', async () => {
    const shown = session()
    shown.updateMeta(META)
    await play(shown, 10)
    shown.updateMeta(undefined)
    await play(shown, 20)
    expect(positions()).toEqual([0, 5, null])
    await again()
    await play(shown, 30)
    expect(positions(), 'nothing again').toEqual([0, 5, null])
    shown.dispose()

    hub.sets = []
    const never = session()
    never.updateMeta(undefined)
    await play(never, 40)
    await again()
    await play(never, 50)
    expect(hub.sets).toEqual([])
    never.dispose()
  })

  test('a read before its first scroll is never set, nor one first reported paused', async () => {
    const read = session('reading')
    read.updateMeta(META)
    await again()
    read.report({ paused: true, time: 0, rate: 1 })
    await again()
    expect(hub.sets).toEqual([])
    read.dispose()
  })

  test('a pause cleared after its two minutes, and a session ended, stay cleared', async () => {
    const paused = session()
    paused.updateMeta(META)
    await play(paused, 10)
    paused.report({ paused: true, time: 10, rate: 1, duration: 1440 })
    await wait(PAUSED_FOR_MS)
    expect(showed().at(-1), 'cleared at two minutes').toBeNull()
    const cleared = hub.sets.length
    await again()
    expect(hub.sets, 'nothing again').toHaveLength(cleared)
    paused.dispose()

    const ended = session()
    ended.updateMeta(META)
    await play(ended, 150)
    ended.dispose()
    await settle()
    expect(showed().at(-1)).toBeNull()
    const over = hub.sets.length
    await again()
    expect(hub.sets, 'nothing again').toHaveLength(over)
  })

  // Mutation: send a read's playback as a watch's, and the library moves its position on at each set again.
  test('a read set again carries no position, and its pause the constant 0', async () => {
    const read = session('reading')
    read.updateMeta(META)
    for (let time = 0; time < 20; time += 5) {
      read.report({ paused: false, time: 0, rate: 1 })
      await wait(5_000)
    }
    await again()
    read.report({ paused: true, time: 0, rate: 1 })
    await wait(30_000)
    await again()
    expect(hub.sets.length, 'set again').toBeGreaterThan(4)
    expect(new Set(hub.sets.map(set => JSON.stringify(set?.playback ?? null)))).toEqual(new Set(['null', JSON.stringify({ position: 0, paused: 'Paused' })]))
    read.dispose()
  })
})
