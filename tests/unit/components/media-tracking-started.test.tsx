// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from './dom'

import { afterEach, expect, test, vi } from 'vite-plus/test'
import { render } from 'preact'
import { act } from 'preact/test-utils'

import type { CompactTracking } from '../../../src/tracking/compact'
import type { PlaybackLink } from '../../../src/party/bridge'
import type { PlaybackState } from '../../../src/party/protocol'

const answer = (id: string, name: string, state: string, entry?: object) =>
  ({ _id: `answer:${id}`, state, candidates: [], error: null, episodeCount: 12, tracker: { id, name, canWrite: true }, entry: entry ?? null })
let tracking: CompactTracking | undefined
const sent: { trackers: string[], entry: Record<string, unknown>, title?: string, cover?: string, episodeCount?: number, type?: string | null }[] = []
let outcome: { outcome: string, error?: string } = { outcome: 'SAVED' }

vi.mock('urql', () => ({
  useSubscription: () => [{ data: tracking && { tracking } }],
  useMutation: () => [{}, async ({ input }: { input: (typeof sent)[number] }) => {
    sent.push(input)
    return { data: { saveListEntry: input.trackers.map(tracker => ({ tracker, ...outcome })) } }
  }],
}))

vi.mock('lucide-react', () => Object.fromEntries(
  ['Check', 'ChevronsLeftRight', 'ChevronsRightLeft', 'Frown', 'LoaderCircle', 'Meh', 'Minus', 'Plus', 'Smile', 'Star'].map(name => [name, () => null])))
vi.mock('../../../src/tracking/site-sessions', () => ({ trackerSignInChoices: { read: () => undefined, watch: () => () => {} }, isSiteConnected: () => false }))
vi.mock('../../../src/tracking/site-status', () => ({ recordTrackerAnswers: () => {}, siteStatuses: {} }))
vi.mock('../../../src/tracking/fkn-cloud-live', () => ({ unlockTracker: async () => false }))
vi.mock('../../../src/worker', () => ({ trackerCheck: async () => {} }))
// what Social is told the viewer did
const posts: { kind: string, detail?: string }[] = []
vi.mock('../../../src/social', () => ({ postActivity: async ({ kind, detail }: { kind: string, detail?: string }) => { posts.push(detail ? { kind, detail } : { kind }) } }))

const { default: MediaTracking } = await import('../../../src/components/media-tracking')
const { createCompactPrefs } = await import('../../../src/tracking/compact-prefs')

// the saves the last render started come back
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })

type Report = { paused: boolean, time?: number, ended?: boolean }
// a player as the watch page hears it; `duration` only where the player says how long it is
const fakeLink = (duration?: number) => {
  const listeners = new Set<(state: PlaybackState) => void>()
  let ended = false
  return {
    apply: () => {},
    seek: () => {},
    onReport: (listener: (state: PlaybackState) => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    ended: () => ended,
    ...duration ? { duration: () => duration } : {},
    dispose: () => listeners.clear(),
    report: async (...states: Report[]) => {
      await act(async () => {
        for (const { paused, time = 0, ended: atEnd = false } of states) {
          ended = atEnd
          for (const listener of listeners) listener({ paused, time, rate: 1, at: Date.now() })
        }
      })
      await settle()
    },
  }
}
type Linked = PlaybackLink & Pick<ReturnType<typeof fakeLink>, 'report'>
const memory = (targets: Record<string, boolean> = {}) => {
  const values = new Map([['stub.tracking.compact', JSON.stringify({ targets })]])
  return createCompactPrefs({ getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) } })
}
const notes = (host: HTMLElement) => [...host.querySelectorAll('[data-note]')].map(note => note.textContent)

const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  sent.length = 0
  posts.length = 0
  outcome = { outcome: 'SAVED' }
  vi.unstubAllGlobals()
})

// the watch page's row, whose player comes up once the row is drawn
const page = ({ link = fakeLink(1000) as Linked, episode = 5, prefs = memory(), movie = false } = {}) => {
  const tree = (props: { link?: Linked, episode: number }) => withIntl(
    <MediaTracking
      work="ag:(anilist:1)"
      address="ag:(anilist:1)"
      uri="ag:(anilist:1)"
      title="A show"
      cover="https://img.test/a.jpg"
      episodeCount={12}
      movie={movie}
      categories={movie ? ['ANIME', 'MOVIE'] : ['ANIME', 'SERIES']}
      prefsStore={prefs}
      {...props}
    />,
  )
  const host = mount(tree({ episode }))
  hosts.push(host)
  const rerender = (props: { link?: Linked, episode: number } = { link, episode }) => act(() => { render(tree(props), host) })
  rerender()
  return { host, link, rerender }
}
const playing = (time: number) => ({ paused: false, time })
const paused = (time: number) => ({ paused: true, time })

const entryOf = (id: string, name: string, status: string | null, progress = 0, extra: object = {}) =>
  ({ ...answer(id, name, 'LISTED', { status, progress, episodeCount: 12 }), ...extra })
const summary = (status: string | null, progress = 0) => ({ status, progress, score: null, episodeCount: 12 })
const writes = () => sent.map(({ trackers, entry }) => ({ trackers, entry }))

test('Plan to watch moves to Watching once the episode has played 30 s, once, progress untouched; 85% still writes the episode', async () => {
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING'), entryOf('mal', 'MyAnimeList', 'PLANNING'), entryOf('stub', 'Stub', 'PLANNING')] }
  const { link } = page({ link: fakeLink(1440) as Linked, episode: 1 })
  await link.report(playing(0), playing(29))
  expect(writes()).toEqual([])
  await link.report(playing(31))
  expect(writes()).toEqual([
    { trackers: ['anilist'], entry: { status: 'WATCHING' } },
    { trackers: ['mal'], entry: { status: 'WATCHING' } },
    { trackers: ['stub'], entry: { status: 'WATCHING' } },
  ])
  await link.report(playing(60), playing(600), paused(610), playing(610))
  expect(writes().length).toBe(3)
  await link.report(playing(1230))
  expect(writes().slice(3)).toEqual([
    { trackers: ['anilist'], entry: { progress: 1, status: 'WATCHING' } },
    { trackers: ['mal'], entry: { progress: 1, status: 'WATCHING' } },
    { trackers: ['stub'], entry: { progress: 1, status: 'WATCHING' } },
  ])
})

test('paused past 30 s is not a start; a player with no length starts at 30 s too', async () => {
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING')] }
  const { link } = page({ link: fakeLink(1440) as Linked, episode: 1 })
  await link.report(paused(400))
  expect(writes()).toEqual([])
  unmount(hosts.pop()!)
  sent.length = 0
  const second = page({ link: fakeLink() as Linked, episode: 1 })
  await second.link.report(playing(31))
  expect(writes()).toEqual([{ trackers: ['anilist'], entry: { status: 'WATCHING' } }])
})

test('not listed, Completed (a rewatch), Paused, Dropped, unchecked, Trakt and Crunchyroll get no start write', async () => {
  tracking = {
    summary: summary('PAUSED', 3),
    disagreements: [],
    answers: [
      answer('anilist', 'AniList', 'NOT_LISTED'),
      entryOf('mal', 'MyAnimeList', 'PAUSED', 3),
      entryOf('stub', 'Stub', 'DROPPED', 3),
      entryOf('trakt', 'Trakt', 'PLANNING'),
      { ...entryOf('cr', 'Crunchyroll', 'PLANNING'), tracker: { id: 'cr', name: 'Crunchyroll', canWrite: true, statuses: ['PLANNING'] } },
      entryOf('off', 'Off', 'PLANNING'),
    ],
  }
  const { link } = page({ link: fakeLink(1440) as Linked, episode: 4, prefs: memory({ off: false }) })
  await link.report(playing(31), playing(600))
  expect(writes()).toEqual([])
  unmount(hosts.pop()!)
  tracking = { summary: summary('COMPLETED', 12), disagreements: [], answers: [entryOf('anilist', 'AniList', 'COMPLETED', 12), entryOf('mal', 'MyAnimeList', 'PLANNING')] }
  const rewatch = page({ link: fakeLink(1440) as Linked, episode: 1 })
  await rewatch.link.report(playing(31), playing(600))
  expect(writes()).toEqual([])
})

test('Trakt moves at 85%, with the play', async () => {
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('trakt', 'Trakt', 'PLANNING')] }
  const { link } = page({ link: fakeLink(1440) as Linked, episode: 1 })
  await link.report(playing(31))
  expect(writes()).toEqual([])
  await link.report(playing(1230))
  expect(writes()).toEqual([{ trackers: ['trakt'], entry: { progress: 1, status: 'WATCHING' } }])
})

test('put back to Plan to watch during the episode, it stays there', async () => {
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING')] }
  const { link, rerender } = page({ link: fakeLink(1440) as Linked, episode: 1 })
  await link.report(playing(31))
  tracking = { summary: summary('WATCHING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'WATCHING')] }
  await rerender()
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING')] }
  await rerender()
  await link.report(playing(60), playing(120))
  expect(writes()).toEqual([{ trackers: ['anilist'], entry: { status: 'WATCHING' } }])
})

test('a tracker that answers after the start is moved when it answers', async () => {
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING'), answer('mal', 'MyAnimeList', 'LOADING')] }
  const { link, rerender } = page({ link: fakeLink(1440) as Linked, episode: 1 })
  await link.report(playing(31))
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING'), entryOf('mal', 'MyAnimeList', 'PLANNING')] }
  await rerender()
  await settle()
  expect(writes()).toEqual([{ trackers: ['anilist'], entry: { status: 'WATCHING' } }, { trackers: ['mal'], entry: { status: 'WATCHING' } }])
})

test('a start that fails shows its line with Retry, and the 85% write carries the status again', async () => {
  outcome = { outcome: 'FAILED', error: 'AniList answered 500' }
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING')] }
  const { host, link } = page({ link: fakeLink(1440) as Linked, episode: 1 })
  await link.report(playing(31))
  expect(notes(host)).toEqual(['AniList did not save the status: AniList answered 500Retry'])
  outcome = { outcome: 'SAVED' }
  await link.report(playing(1230))
  expect(writes()).toEqual([{ trackers: ['anilist'], entry: { status: 'WATCHING' } }, { trackers: ['anilist'], entry: { status: 'WATCHING', progress: 1 } }])
})

test('a refused start shows its line with Dismiss', async () => {
  outcome = { outcome: 'REFUSED', error: 'No' }
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING')] }
  const { host, link } = page({ link: fakeLink(1440) as Linked, episode: 1 })
  await link.report(playing(31))
  expect(notes(host)).toEqual(['AniList did not save: NoDismiss'])
})

test('a movie in Plan to watch starts as Watching, then is Completed at 85%', async () => {
  tracking = { summary: { ...summary('PLANNING'), episodeCount: 1 }, disagreements: [], answers: [{ ...answer('anilist', 'AniList', 'LISTED', { status: 'PLANNING', progress: 0, episodeCount: 1 }), episodeCount: 1 }] }
  const { link } = page({ link: fakeLink(6000) as Linked, episode: null as unknown as number, movie: true })
  await link.report(playing(31))
  await link.report(playing(5200))
  expect(writes()).toEqual([{ trackers: ['anilist'], entry: { status: 'WATCHING' } }, { trackers: ['anilist'], entry: { status: 'COMPLETED', progress: 1 } }])
})

test('a report that is already past 85% (resumed late) leaves the status to the 85% write: one save', async () => {
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING')] }
  const { link } = page({ link: fakeLink(1440) as Linked, episode: 1 })
  await link.report(playing(1300))
  expect(writes()).toEqual([{ trackers: ['anilist'], entry: { progress: 1, status: 'WATCHING' } }])
})

// Mutation: mark only the trackers the start moved, and a status picked later in the episode is written back.
test('a tracker that read anything but Plan to watch at the start keeps a Plan to watch picked later in the episode', async () => {
  tracking = { summary: summary('WATCHING', 4), disagreements: [], answers: [entryOf('anilist', 'AniList', 'WATCHING', 4)] }
  const { link, rerender } = page({ link: fakeLink(1440) as Linked, episode: 5 })
  await link.report(playing(31), playing(300))
  tracking = { summary: summary('PLANNING', 4), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING', 4)] }
  await rerender()
  await link.report(playing(310))
  expect(writes(), 'Watching at the start: nothing to move').toEqual([])
  expect(posts).toEqual([])
})

test('a show on no list at the start, added as Plan to watch later in the episode, stays Plan to watch', async () => {
  tracking = { summary: null, disagreements: [], answers: [answer('anilist', 'AniList', 'NOT_LISTED')] }
  const { link, rerender } = page({ link: fakeLink(1440) as Linked, episode: 1 })
  await link.report(playing(31))
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING')] }
  await rerender()
  await link.report(playing(60))
  expect(writes()).toEqual([])
})

// Mutations: look once per row rather than per episode; start at 31 s rather than at RESUME_FROM, 30 s.
test('the next episode on the same page is a start of its own, at 30 s exactly', async () => {
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING')] }
  const { link, rerender } = page({ link: fakeLink(1440) as Linked, episode: 1 })
  await link.report(playing(30))
  expect(writes()).toEqual([{ trackers: ['anilist'], entry: { status: 'WATCHING' } }])
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING')] }
  await rerender()
  await link.report(playing(60))
  expect(writes(), 'put back on episode 1, it stays').toHaveLength(1)
  await rerender({ link, episode: 2 })
  await link.report(playing(29))
  expect(writes()).toHaveLength(1)
  await link.report(playing(30))
  expect(writes()).toEqual([{ trackers: ['anilist'], entry: { status: 'WATCHING' } }, { trackers: ['anilist'], entry: { status: 'WATCHING' } }])
})

// Mutation: drop the tell at the start, and Social never hears the viewer started the show.
test('Social hears the start once the save lands, then the episode at 85%', async () => {
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING')] }
  const { link, rerender } = page({ link: fakeLink(1440) as Linked, episode: 1 })
  await link.report(playing(31))
  expect(posts).toEqual([{ kind: 'started' }])
  tracking = { summary: summary('WATCHING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'WATCHING')] }
  await rerender()
  await link.report(playing(1230))
  expect(posts).toEqual([{ kind: 'started' }, { kind: 'watched', detail: 'Episode 1' }])
})

test('no start is posted when the row already reads Watching, though one tracker is Plan to watch', async () => {
  tracking = { summary: summary('WATCHING'), disagreements: ['STATUS'], answers: [entryOf('anilist', 'AniList', 'WATCHING'), entryOf('mal', 'MyAnimeList', 'PLANNING')] }
  const { link } = page({ link: fakeLink(1440) as Linked, episode: 1 })
  await link.report(playing(31))
  expect(writes()).toEqual([{ trackers: ['mal'], entry: { status: 'WATCHING' } }])
  expect(posts).toEqual([])
})

// on the row this is its status menu; linkedom's select has a getter alone
const pickStatus = async (host: HTMLElement, value: string) => {
  const select = host.querySelector<HTMLSelectElement>('select[name="compact-status"]')!
  Object.defineProperty(select, 'value', { value, configurable: true })
  await act(async () => { select.dispatchEvent(new Event('change', { bubbles: true })) })
  await settle()
}

// Mutation: mark nothing on the viewer's pick, and a tracker that recovers later is moved against it.
test('a tracker that could not write at the start keeps the Plan to watch the viewer picked once it recovers', async () => {
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING'), answer('mal', 'MyAnimeList', 'ERROR')] }
  const { host, link, rerender } = page({ link: fakeLink(1440) as Linked, episode: 1 })
  await link.report(playing(31))
  expect(writes()).toEqual([{ trackers: ['anilist'], entry: { status: 'WATCHING' } }])
  tracking = { summary: summary('WATCHING'), disagreements: ['STATUS'], answers: [entryOf('anilist', 'AniList', 'WATCHING'), answer('mal', 'MyAnimeList', 'ERROR')] }
  await rerender()
  await pickStatus(host, 'PLANNING')
  tracking = { summary: summary('PLANNING'), disagreements: [], answers: [entryOf('anilist', 'AniList', 'PLANNING'), entryOf('mal', 'MyAnimeList', 'PLANNING')] }
  await rerender()
  await link.report(playing(60))
  expect(writes().filter(({ trackers }) => trackers.includes('mal')), 'MyAnimeList keeps Plan to watch').toEqual([])
  expect(posts.filter(({ kind }) => kind === 'started')).toHaveLength(1)
})
