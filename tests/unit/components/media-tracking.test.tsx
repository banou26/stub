// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from './dom'

import { buildASTSchema, executeSync, type DocumentNode } from 'graphql'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'
import { useState } from 'preact/hooks'

import { MediaType } from '../../../src/generated/graphql'
import { typeDefs } from '../../../src/generated/schema/typeDefs.generated'

vi.mock('lucide-react', () => Object.fromEntries(
  ['Check', 'ChevronsLeftRight', 'ChevronsRightLeft', 'Frown', 'LoaderCircle', 'Meh', 'Minus', 'Plus', 'Smile', 'Star'].map(name => [name, () => null])))

const tracking = {
  _id: 'tracking:media:1',
  summary: { _id: 'summary:media:1', status: 'WATCHING', progress: 3, score: 80, episodeCount: 12 },
  disagreements: [],
  answers: [{
    _id: 'answer:stub:media:1',
    state: 'LISTED',
    candidates: [],
    tracker: { id: 'stub', name: 'Stub', canWrite: true, scoreScale: 'POINT_100' },
    entry: { _id: 'stub:1', status: 'WATCHING', progress: 3, score: 80, episodeCount: 12 },
  }],
}
// every mutation the page sends, by operation name
const sent: { operation: string, input: { uri?: string, trackers: string[], entry?: Record<string, unknown>, medium?: string, type?: string, episodeCount?: number | null, countryOfOrigin?: string, volumeCount?: number } }[] = []
// a write answers once this settles, so a test can keep one in flight
let held: Promise<unknown> = Promise.resolve()
const mutate = (operation: string) => async ({ input }: { input: (typeof sent)[number]['input'] }) => {
  sent.push({ operation, input })
  await held
  const outcomes = input.trackers.map(tracker => ({ tracker, outcome: 'SAVED' }))
  return { data: { saveListEntry: outcomes, deleteListEntry: outcomes } }
}
// a subscription is answered by running its own document against the worker's schema, so the page
// sees exactly the fields it asks for. The tracking is what the worker answered for the uri subscribed
// on so far; one with no answer yet hands back that hook's last result, as urql keeps it until the new
// subscription answers.
const schema = buildASTSchema(typeDefs)
const answered = new Map<string, unknown>()
// every uri the tracking was asked on, in order, and the medium each ask named
const asked: string[] = []
const askedAs: string[] = []
vi.mock('urql', async () => {
  const { useRef } = await import('preact/hooks')
  return {
    useSubscription: ({ query, variables, pause }: { query: DocumentNode, variables?: { input: { uri?: string, medium?: string } }, pause?: boolean }) => {
      const kept = useRef<unknown>(undefined)
      if (!variables) return [{ data: executeSync({ schema, document: query, rootValue: {} }).data }]
      const uri = variables.input.uri
      if (!pause && uri && asked.at(-1) !== uri) asked.push(uri)
      const as = `${variables.input.medium ?? 'no medium'} ${uri}`
      if (!pause && uri && askedAs.at(-1) !== as) askedAs.push(as)
      if (!pause && uri && answered.has(uri)) kept.current = executeSync({ schema, document: query, rootValue: { tracking: answered.get(uri) }, variableValues: variables }).data
      return [{ data: kept.current }]
    },
    useMutation: (document: { definitions: { name?: { value: string } }[] }) => [{}, mutate(document.definitions[0]?.name?.value ?? '')],
  }
})
const isSiteConnected = vi.hoisted(() => () => false)
const choices = vi.hoisted(() => {
  const signIn = () => vi.fn(async () => 'closed')
  const local = { cr: signIn() }
  const all = { ...local, anilist: signIn(), mal: signIn(), simkl: signIn(), trakt: signIn() }
  let ready = true
  const watchers = new Set<() => void>()
  return {
    all,
    read: () => ready ? all : local,
    watch: (listener: () => void) => {
      watchers.add(listener)
      return () => { watchers.delete(listener) }
    },
    ready: (value: boolean) => { ready = value; for (const listener of watchers) listener() },
  }
})
vi.mock('../../../src/tracking/site-sessions', () => ({ trackerSignIns: choices.all, trackerSignInChoices: choices, isSiteConnected }))
const remembered = vi.hoisted(() => ({ recordTrackerAnswers: vi.fn(), siteStatuses: { record: () => {} } }))
vi.mock('../../../src/tracking/site-status', () => remembered)
// the page's worker, which Unlock asks to check the account again
vi.mock('../../../src/worker', () => ({ trackerCheck: async () => {} }))
// Social's package, installed for stub: it keeps a post of a kind the viewer allowed, `kinds`, and refuses any other,
// and `sent` counts every post it is sent
const social = vi.hoisted(() => ({ kinds: [] as string[], posted: [] as object[], sent: 0 }))
vi.mock('@fkn/lib/packages', () => ({
  install: async () => { throw new Error('no install here') },
  connect: async () => ({
    remote: {
      post: async (post: { kind: string }) => {
        social.sent++
        if (!social.kinds.includes(post.kind)) return { ok: false, reason: 'not-allowed' }
        social.posted.push(post)
        return { ok: true, id: 'entry' }
      },
    },
    // a connection open for the whole test, as @fkn/lib's closed is until the package goes
    closed: new Promise<void>(() => {}),
  }),
}))

// each save gets a poster of its own, so no title's read waits on one a test before it posted; that pacing is pinned in
// tests/unit/social/activity.test.ts
vi.mock('../../../src/social', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../src/social')>()
  const { activityOrigin, createPoster } = await import('../../../src/social/activity')
  return { ...actual, postActivity: (saved: Parameters<typeof actual.postActivity>[0]) => createPoster(actual.social, () => activityOrigin())(saved) }
})

const { default: MediaTracking } = await import('../../../src/components/media-tracking')
const { setNeverPosted, setPosted, SOCIAL_CATEGORIES_KEY } = await import('../../../src/social/choices')
type Book = { type: MediaType, chapterCount: number | null, volumeCount: number, countryOfOrigin: string }
const { useMediaKey } = await import('../../../src/components/media-tracking-query')
const { createCompactPrefs } = await import('../../../src/tracking/compact-prefs')

const memory = () => {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
}

const hosts: HTMLElement[] = []
beforeEach(() => { answered.set('media:1', tracking) })
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  choices.ready(true)
  vi.useRealTimers()
  sent.length = 0
  asked.length = 0
  askedAs.length = 0
  answered.clear()
  held = Promise.resolve()
})
// `work` is what the page asks its details on, `address` the page's own, `uri` the media its details
// answered with; `address` is `work` unless given
type Shown = { work: string | undefined, address?: string, uri: string | undefined, categories?: string[], held?: boolean, book?: Partial<Book>, labels?: { genres: string[], tags: string[], adult: boolean }, movie?: boolean, type?: MediaType }
// `show` is the page moving on, or the worker answering, and the row drawn again
// with the trackers expanded, so the chips these tests read are drawn
const expandedStore = () => {
  const store = createCompactPrefs(memory())
  store.write({ targets: {}, expanded: true })
  return store
}
const render = (initial: Shown = { work: 'media:1', uri: 'media:1' }, store = expandedStore()) => {
  let shownBy: (next: Shown) => void = () => {}
  const Harness = () => {
    const [{ work, address = work, uri, categories = ['ANIME', 'SERIES'], held, book, labels, movie, type }, setShown] = useState(initial)
    shownBy = setShown
    return <MediaTracking work={work} address={address} uri={uri} categories={categories} labels={labels} held={held} title="A show" episodeCount={movie ? 1 : 12} movie={movie} type={type} prefsStore={store} {...book}/>
  }
  const host = mount(withIntl(<Harness/>))
  hosts.push(host)
  return { host, show: async (next: Shown) => { await act(async () => { shownBy({ ...next }) }) } }
}
describe('the media tracking', () => {
  // what the trackers answer is what stub knows of their sites' sessions, shown under Settings, Accounts
  test('hands the trackers\' answers to the remembered sign-in states, for the sites connected here', () => {
    render()
    expect(remembered.recordTrackerAnswers).toHaveBeenCalledWith(
      [expect.objectContaining({ state: 'LISTED', tracker: expect.objectContaining({ id: 'stub' }) })],
      remembered.siteStatuses,
      isSiteConnected,
    )
  })

  test('shows the row and nothing else, even for a device that had the advanced panel open', () => {
    const storage = memory()
    storage.setItem('stub.tracking.compact', JSON.stringify({ advanced: true, targets: {} }))
    const { host } = render(undefined, createCompactPrefs(storage))
    expect([...host.querySelectorAll('section')].map(section => section.classList.contains('tracking-compact'))).toEqual([true])
    expect(host.querySelector('#tracking-advanced, .tracking')).toBeNull()
  })

  test('a saved episode retains its known series format for dated activity', async () => {
    vi.useFakeTimers()
    const { host } = render({ work: 'media:1', uri: 'media:1', type: MediaType.Tv })
    await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="One episode more"]')!.click() })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(sent[0]?.input.type).toBe('TV')
  })

  test('a + saves to one tracker with only the fields it changed', async () => {
    vi.useFakeTimers()
    const { host } = render()
    await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="One episode more"]')!.click() })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(sent.map(({ operation }) => operation)).toEqual(['SaveListEntry'])
    const { input } = sent[0]!
    expect(input.trackers).toEqual(['stub'])
    expect(input.entry).toStrictEqual({ progress: 4 })
  })

  test("a tracker that cannot clear a score, Crunchyroll, offers no No score on its card, as the page's own document reads it", async () => {
    const cr = {
      _id: 'answer:cr:media:1',
      state: 'LISTED',
      candidates: [],
      tracker: { id: 'cr', name: 'Crunchyroll', canWrite: true, statuses: ['PLANNING'], scoreScale: 'POINT_5', canClearScore: false },
      entry: { _id: 'cr:1', status: null, progress: 3, score: 80 },
    }
    answered.set('media:1', { ...tracking, answers: [...tracking.answers, cr] })
    const { host } = render()
    const scoreMenu = async (id: string) => {
      await act(async () => { host.querySelector<HTMLButtonElement>(`[data-chip="${id}"] .logo-button`)!.click() })
      await act(async () => { host.querySelector<HTMLButtonElement>(`[data-card="${id}"] .star`)!.click() })
      return [...host.querySelectorAll(`[data-card="${id}"] [aria-label="Score"] button`)].map(button => button.textContent)
    }
    expect(await scoreMenu('cr')).toEqual(['1', '2', '3', '4', '5'])
    expect(await scoreMenu('stub'), "the control: Stub's card").toContain('No score')
  })

  test('Remove from list deletes the entry on the tracker that lists it', async () => {
    const { host } = render()
    const select = host.querySelector<HTMLSelectElement>('select[name="compact-status"]')!
    Object.defineProperty(select, 'value', { value: 'REMOVE', configurable: true })
    await act(async () => { select.dispatchEvent(new Event('change', { bubbles: true })) })
    expect(sent).toEqual([{ operation: 'DeleteListEntry', input: { uri: 'media:1', trackers: ['stub'] } }])
  })
})

const trackerOf = (id: string) => ({ id, name: id, canWrite: true, scoreScale: 'POINT_100' })
const answer = (tracker: string, uri: string, state: string, entry: Record<string, unknown> | null = null) =>
  ({ _id: `answer:${tracker}:${uri}`, state, candidates: [] as string[], tracker: trackerOf(tracker), entry: entry && { _id: `${tracker}:1`, ...entry } })
const trackingFor = (uri: string, answers: ReturnType<typeof answer>[], summary: Record<string, unknown> | null = null) =>
  ({ _id: `tracking:${uri}`, summary: summary && { _id: `summary:${uri}`, ...summary }, disagreements: [], answers })

const chips = (host: HTMLElement) => [...host.querySelectorAll('[data-chip]')].map(chip => `${chip.getAttribute('data-chip')}${chip.classList.contains('loading') ? ' loading' : ''}`)
const status = (host: HTMLElement) => host.querySelector<HTMLSelectElement>('select[name="compact-status"]')?.getAttribute('value')
const progress = (host: HTMLElement) => host.querySelector<HTMLInputElement>('input[name="compact-progress"]')?.getAttribute('value')
const more = (host: HTMLElement) => act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="One episode more"]')!.click() })
const saves = () => sent.map(({ input: { uri, entry } }) => [uri, entry])
// the row before its work's details are in: every tracker loading, and none of the values of anything
const loadingRow = (host: HTMLElement) => ({
  chips: chips(host),
  status: status(host),
  progress: progress(host),
  of: host.querySelector('.progress-field .of')?.textContent,
  disabled: host.querySelector('select[name="compact-status"]')?.hasAttribute('disabled'),
})

describe('while the media gains ids', () => {
  const NARROW = 'ag:(anilist:1)'
  const WIDE = 'ag:(anilist:1,mal:1)'
  const SHOW = 'ag:(jw:1)'
  const SEASON = 'ag:(appletv:2-s1,jw:1-10)'
  const watching = { status: 'WATCHING', progress: 3, score: 80, episodeCount: 12 }

  test('a draft survives more catalogue ids but never moves to a different entry', async () => {
    const entry = { ...watching, tracker: 'anilist', notes: 'Before' }
    for (const uri of [NARROW, WIDE]) answered.set(uri, trackingFor(uri, [answer('anilist', uri, 'LISTED', entry)], watching))
    const { host, show } = render({ work: NARROW, uri: NARROW })
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-chip="anilist"] .logo-button')!.click() })
    await act(async () => { host.querySelector<HTMLButtonElement>('.details-toggle')!.click() })
    const notes = host.querySelector('textarea')!
    await act(async () => {
      notes.value = 'Not saved yet'
      notes.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await show({ work: NARROW, uri: WIDE })
    expect(host.querySelector('textarea')?.value).toBe('Not saved yet')
    answered.set(WIDE, trackingFor(WIDE, [answer('anilist', WIDE, 'LISTED', { ...entry, _id: 'anilist:2' })], watching))
    await show({ work: NARROW, uri: WIDE })
    expect(host.querySelector('textarea')).toBeNull()
    expect(sent).toEqual([])
  })

  test('a Stub draft is cleared if the journal switches while the same title stays open', async () => {
    const setDevice = (stubDevice: string) => {
      const listed = { ...answer('stub', NARROW, 'LISTED', { ...watching, tracker: 'stub', rewatchCount: 1 }), stubDevice }
      answered.set(NARROW, trackingFor(NARROW, [listed], watching))
    }
    setDevice('first')
    const { host, show } = render({ work: NARROW, uri: NARROW })
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-chip="stub"] .logo-button')!.click() })
    await act(async () => { host.querySelector<HTMLButtonElement>('.details-toggle')!.click() })
    const repeat = host.querySelector<HTMLInputElement>('form input[type="number"]')!
    await act(async () => {
      repeat.value = '4'
      repeat.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(host.querySelector<HTMLInputElement>('form input[type="number"]')?.value).toBe('4')
    setDevice('second')
    await show({ work: NARROW, uri: NARROW })
    expect(host.querySelector<HTMLInputElement>('form input[type="number"]')?.value).toBe('1')
    expect(sent).toEqual([])
  })

  test('Log in on a title waits for the Calendar tracker sessions without holding Crunchyroll', async () => {
    const sites = ['anilist', 'mal', 'simkl', 'trakt']
    answered.set(WIDE, trackingFor(WIDE, [...sites, 'cr'].map(id => answer(id, WIDE, 'SIGNED_OUT'))))
    choices.ready(false)
    const { host } = render({ work: WIDE, uri: WIDE })
    const login = (name: string) => host.querySelector<HTMLButtonElement>(`[aria-label="Log in to ${name}"]`)!
    expect(login('cr').disabled).toBe(false)
    for (const id of sites) expect(login(id).disabled).toBe(true)
    await act(async () => { choices.ready(true) })
    for (const id of sites) expect(login(id).disabled).toBe(false)
    await act(async () => { choices.ready(false) })
    for (const id of sites) expect(login(id).disabled).toBe(true)
    expect(login('cr').disabled).toBe(false)
  })

  test('no chip drops out and the row keeps its values until the trackers have answered for the grown uri', async () => {
    answered.set(NARROW, trackingFor(NARROW, [answer('anilist', NARROW, 'LISTED', watching), answer('mal', NARROW, 'NOT_LISTED'), answer('stub', NARROW, 'NOT_LISTED')], watching))
    const { host, show } = render({ work: NARROW, uri: NARROW })
    expect(chips(host)).toEqual(['anilist', 'mal', 'stub'])

    // the grown uri's first answer, before AniList has read anilist.co again
    answered.set(WIDE, trackingFor(WIDE, [answer('anilist', WIDE, 'LOADING'), answer('mal', WIDE, 'NOT_LISTED'), answer('stub', WIDE, 'NOT_LISTED')]))
    await show({ work: NARROW, uri: WIDE })
    expect(chips(host)).toEqual(['anilist', 'mal', 'stub'])
    expect(status(host)).toBe('WATCHING')
    expect(progress(host)).toBe('3')

    answered.set(WIDE, trackingFor(WIDE, [answer('anilist', WIDE, 'LISTED', { ...watching, progress: 4 }), answer('mal', WIDE, 'NOT_LISTED'), answer('stub', WIDE, 'NOT_LISTED')], { ...watching, progress: 4 }))
    await show({ work: NARROW, uri: WIDE })
    expect(progress(host), "the grown uri's own answer, once it has heard from every tracker").toBe('4')
  })

  test('a tracker with no id for the narrow uri shows as loading once the grown one gives it one', async () => {
    const NAMELESS = 'ag:(cr:1)'
    const NAMED = 'ag:(anilist:1,cr:1)'
    answered.set(NAMELESS, trackingFor(NAMELESS, [answer('anilist', NAMELESS, 'NO_ID'), answer('stub', NAMELESS, 'LISTED', watching)], watching))
    const { host, show } = render({ work: NAMELESS, uri: NAMELESS })
    expect(chips(host)).toEqual(['stub'])

    answered.set(NAMED, trackingFor(NAMED, [answer('anilist', NAMED, 'LOADING'), answer('stub', NAMED, 'LISTED', watching)], watching))
    await show({ work: NAMELESS, uri: NAMED })
    expect(chips(host)).toEqual(['anilist loading', 'stub'])
  })

  test('the control: a tracker the narrow uri was still loading does not hold back the grown uri', async () => {
    answered.set(NARROW, trackingFor(NARROW, [answer('anilist', NARROW, 'LOADING'), answer('stub', NARROW, 'NOT_LISTED')]))
    const { host, show } = render({ work: NARROW, uri: NARROW })
    expect(chips(host)).toEqual(['anilist loading', 'stub'])

    answered.set(WIDE, trackingFor(WIDE, [answer('anilist', WIDE, 'LOADING'), answer('stub', WIDE, 'LISTED', watching)], watching))
    await show({ work: NARROW, uri: WIDE })
    expect(status(host)).toBe('WATCHING')
  })

  test('what the viewer saved stays shown across a render while the grown uri has not answered', async () => {
    vi.useFakeTimers()
    answered.set(NARROW, trackingFor(NARROW, [answer('stub', NARROW, 'LISTED', watching)], watching))
    const { host, show } = render({ work: NARROW, uri: NARROW })
    await show({ work: NARROW, uri: WIDE })
    await more(host)
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(saves()).toEqual([[WIDE, { progress: 4 }]])
    await show({ work: NARROW, uri: WIDE })
    expect(progress(host)).toBe('4')
  })

  test('follows a media that names none of the uri the page asked on, as a show whose details are its first season', async () => {
    answered.set(SHOW, trackingFor(SHOW, [answer('stub', SHOW, 'LISTED', watching)], watching))
    answered.set(SEASON, trackingFor(SEASON, [answer('stub', SEASON, 'NOT_LISTED')]))
    const { host, show } = render({ work: SHOW, uri: SHOW })
    expect(status(host)).toBe('WATCHING')

    await show({ work: SHOW, uri: SEASON })
    expect(status(host), "the season's own entry, the one a change saves to").toBe('')
  })

  test('a + pressed before the uri grows is saved to the grown uri', async () => {
    vi.useFakeTimers()
    answered.set(NARROW, trackingFor(NARROW, [answer('stub', NARROW, 'LISTED', watching)], watching))
    answered.set(WIDE, trackingFor(WIDE, [answer('stub', WIDE, 'LISTED', watching)], watching))
    const { host, show } = render({ work: NARROW, uri: NARROW })
    await more(host)
    await show({ work: NARROW, uri: WIDE })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(saves()).toEqual([[WIDE, { progress: 4 }]])
  })

  test('a + pressed on the grown uri is saved to it, though the page then opens the media by another of its ids', async () => {
    vi.useFakeTimers()
    answered.set(WIDE, trackingFor(WIDE, [answer('stub', WIDE, 'LISTED', watching)], watching))
    const { host, show } = render({ work: NARROW, uri: WIDE })
    await more(host)
    // a new work, whose details have not answered yet
    await show({ work: 'ag:(mal:1)', uri: undefined })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(saves()).toEqual([[WIDE, { progress: 4 }]])
  })

  describe('then moves to the first season', () => {
    beforeEach(() => { answered.set(SHOW, trackingFor(SHOW, [answer('stub', SHOW, 'LISTED', watching)], watching)) })
    // the season's details are in and its trackers have not answered
    const unanswered = { chips: [], status: '', progress: '0', of: '/ 12', disabled: true }

    test('a + pressed on the show is saved to the show, with what it was shaped on', async () => {
      vi.useFakeTimers()
      answered.set(SEASON, trackingFor(SEASON, [answer('stub', SEASON, 'NOT_LISTED')]))
      const { host, show } = render({ work: SHOW, uri: SHOW })
      await more(host)
      expect(sent).toEqual([])
      await show({ work: SHOW, uri: SEASON })
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      expect(saves()).toEqual([[SHOW, { progress: 4 }]])
    })

    test('a + waiting behind a save still in flight is saved to the show too', async () => {
      vi.useFakeTimers()
      answered.set(SEASON, trackingFor(SEASON, [answer('stub', SEASON, 'NOT_LISTED')]))
      let land = () => {}
      held = new Promise<void>(resolve => { land = resolve })
      const { host, show } = render({ work: SHOW, uri: SHOW })
      await more(host)
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      await more(host)
      await show({ work: SHOW, uri: SEASON })
      await act(async () => {
        land()
        await vi.advanceTimersByTimeAsync(1000)
      })
      expect(saves()).toEqual([[SHOW, { progress: 4 }], [SHOW, { progress: 5 }]])
    })

    test("the row shows none of the show's values under the season, before or while it answers", async () => {
      const { host, show } = render({ work: SHOW, uri: SHOW })
      expect(status(host)).toBe('WATCHING')

      await show({ work: SHOW, uri: SEASON })
      expect(loadingRow(host)).toEqual(unanswered)

      answered.set(SEASON, trackingFor(SEASON, [answer('stub', SEASON, 'LOADING')]))
      await show({ work: SHOW, uri: SEASON })
      expect(chips(host)).toEqual(['stub loading'])
      expect(status(host)).toBe('')
    })

    test('nor when the page asked on the show and the details answer with the season', async () => {
      const { host, show } = render({ work: SHOW, uri: undefined })
      await show({ work: SHOW, uri: SEASON })
      expect(loadingRow(host)).toEqual(unanswered)
    })
  })
})

// A link saved while Steel Ball Run's two stages were one cluster names both: AniList 210482 is the
// 2nd Stage, MyAnimeList 61469 the 1st. The page resolves it to one cluster, whose own uri the
// trackers are asked on once the details are in.
describe('an old link naming two shows', () => {
  const OLD = 'ag:(anilist:210482,mal:61469,extsrc:19287,offline:mal-61469)'
  const FIRST_STAGE = 'ag:(anilist:190327,anizip:19287,mal:61469,offline:mal-61469)'
  const WELDED = 'ag:(anilist:190327,anilist:210482,anizip:19287,mal:61469,nf:82116553-1,offline:mal-61469,offline:mal-63825)'
  const TRACKERS = ['anilist', 'mal', 'stub']
  const ambiguous = (uri: string, candidates: string[]) =>
    trackingFor(uri, TRACKERS.map(tracker => ({ ...answer(tracker, uri, 'AMBIGUOUS'), candidates })))
  const refusals = (host: HTMLElement) => [...host.querySelectorAll('[data-chip].cannot')].map(chip => chip.getAttribute('data-chip'))
  beforeEach(() => { answered.set(OLD, ambiguous(OLD, ['anilist:210482', 'mal:61469'])) })

  test('reads the one show the page resolved it to, never the link\'s two', async () => {
    const { host, show } = render({ work: OLD, uri: undefined })
    expect(chips(host)).toEqual(['anilist loading', 'mal loading', 'stub loading'])

    // the details are in and the trackers have not answered for the media's own uri yet
    await show({ work: OLD, uri: 'ag:(offline:mal-61469)' })
    expect(refusals(host)).toEqual([])
    expect(chips(host)).toEqual(['anilist loading', 'mal loading', 'stub loading'])

    // stub's own tracker has answered for the media, the sites' have not
    answered.set(FIRST_STAGE, trackingFor(FIRST_STAGE, [answer('anilist', FIRST_STAGE, 'LOADING'), answer('mal', FIRST_STAGE, 'LOADING'), answer('stub', FIRST_STAGE, 'NOT_LISTED')]))
    await show({ work: OLD, uri: FIRST_STAGE })
    expect(refusals(host)).toEqual([])
    expect(chips(host)).toEqual(['anilist loading', 'mal loading', 'stub'])

    answered.set(FIRST_STAGE, trackingFor(FIRST_STAGE, TRACKERS.map(tracker => answer(tracker, FIRST_STAGE, 'NOT_LISTED'))))
    await show({ work: OLD, uri: FIRST_STAGE })
    expect(chips(host)).toEqual(['anilist', 'mal', 'stub'])
    expect(refusals(host)).toEqual([])
  })

  test('the control: a link the page resolves to a cluster naming two shows still reads them as two', async () => {
    answered.set(WELDED, ambiguous(WELDED, ['anilist:190327', 'anilist:210482']))
    const { host, show } = render({ work: OLD, uri: undefined })
    await show({ work: OLD, uri: WELDED })
    expect(refusals(host)).toEqual(TRACKERS)
    expect(host.querySelector('[data-chip="stub"] [aria-label]:not(.logo-button)')?.getAttribute('aria-label'))
      .toBe('stub cannot track this media: Names anilist:190327 and anilist:210482, cannot tell which')
  })

  test('what the viewer saved beside a refusing tracker stays shown across a render while the media has not answered', async () => {
    vi.useFakeTimers()
    const LINK = 'ag:(anilist:1,anilist:2,cr:1)'
    const MEDIA = 'ag:(anilist:1,cr:1)'
    const watching = { status: 'WATCHING', progress: 3, score: 80, episodeCount: 12 }
    answered.set(LINK, trackingFor(LINK, [{ ...answer('anilist', LINK, 'AMBIGUOUS'), candidates: ['anilist:1', 'anilist:2'] }, answer('cr', LINK, 'LISTED', watching)], watching))
    const { host, show } = render({ work: LINK, uri: undefined })
    await show({ work: LINK, uri: MEDIA })
    await more(host)
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(saves()).toEqual([[MEDIA, { progress: 4 }]])
    await show({ work: LINK, uri: MEDIA })
    expect(progress(host)).toBe('4')
  })
})

test('the media key stays while the uri grows, goes unknown or is drawn again, and moves with the media', async () => {
  const keys: number[] = []
  let showUri: (next: { uri?: string }) => void = () => {}
  const Probe = () => {
    const [{ uri }, setUri] = useState<{ uri?: string }>({ uri: 'ag:(jw:1)' })
    showUri = setUri
    keys.push(useMediaKey(uri))
    return null
  }
  hosts.push(mount(withIntl(<Probe/>)))
  for (const uri of [undefined, 'ag:(jw:1,tmdb:1)', 'ag:(appletv:2-s1,jw:1-10)', 'ag:(appletv:2-s1,jw:1-10,tmdb:1-1)', 'nameless', 'nameless']) {
    await act(async () => { showUri({ uri }) })
  }
  expect(keys).toEqual([0, 0, 0, 1, 1, 2, 2])
})

describe('a title opened from another title', () => {
  const A = 'ag:(anilist:1)'
  const B = 'ag:(anilist:2)'
  const completed = { status: 'COMPLETED', progress: 12, score: 90, episodeCount: 12 }

  test("never shows the other title's tracking, and shows its own once it answers", async () => {
    answered.set(A, trackingFor(A, [answer('stub', A, 'LISTED', completed)], completed))
    const { host, show } = render({ work: A, uri: A })
    expect(status(host)).toBe('COMPLETED')

    // the address names B, for the render before the page asks its details on B
    await show({ work: A, address: B, uri: A })
    expect(loadingRow(host)).toEqual({ chips: ['stub loading'], status: '', progress: '0', of: undefined, disabled: true })

    // the page asks on B while its details are still A's, and B's trackers have not answered
    const nothing = { chips: [], status: '', progress: '0', of: undefined, disabled: true }
    await show({ work: B, uri: undefined })
    expect(loadingRow(host)).toEqual(nothing)

    // B's details are in, its own count with them, and B's trackers have not answered
    await show({ work: B, uri: B })
    expect(loadingRow(host)).toEqual({ ...nothing, of: '/ 12' })

    answered.set(B, trackingFor(B, [answer('stub', B, 'NOT_LISTED')]))
    await show({ work: B, uri: B })
    expect(chips(host)).toEqual(['stub'])
    expect(status(host)).toBe('')
  })

  test('is asked on the page as soon as it opens, and draws what answered there once its details are in', async () => {
    const B_GROWN = 'ag:(anilist:2,mal:2)'
    answered.set(A, trackingFor(A, [answer('stub', A, 'LISTED', completed)], completed))
    answered.set(B, trackingFor(B, [answer('anilist', B, 'NOT_LISTED'), answer('stub', B, 'NOT_LISTED')]))
    const { host, show } = render({ work: A, uri: A })

    await show({ work: B, uri: undefined })
    expect(asked).toEqual([A, B])
    expect(loadingRow(host), "drawn before its details as loading, and never with the episode count of whatever the page holds").toEqual({ chips: ['anilist loading', 'stub loading'], status: '', progress: '0', of: undefined, disabled: true })

    // B's details answered with a grown uri nothing has answered for yet
    await show({ work: B, uri: B_GROWN })
    expect(asked).toEqual([A, B, B_GROWN])
    expect(chips(host)).toEqual(['anilist', 'stub'])
  })

  const watching = { status: 'WATCHING', progress: 3, score: 80, episodeCount: 12 }
  // the renders of a title opened from A's row, as the page goes through them
  const openB = async (show: (next: Shown) => Promise<void>) => {
    await show({ work: A, address: B, uri: A })
    await show({ work: B, uri: undefined })
    await show({ work: B, uri: B })
  }

  test('a + pressed on one title is saved to it, though another opens before the save goes', async () => {
    vi.useFakeTimers()
    answered.set(A, trackingFor(A, [answer('stub', A, 'LISTED', watching)], watching))
    answered.set(B, trackingFor(B, [answer('stub', B, 'LISTED', completed)], completed))
    const { host, show } = render({ work: A, uri: A })
    await more(host)
    expect(sent).toEqual([])
    await openB(show)
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(saves()).toEqual([[A, { progress: 4 }]])
  })

  test('a + waiting behind a save still in flight is saved to its own title too', async () => {
    vi.useFakeTimers()
    answered.set(A, trackingFor(A, [answer('stub', A, 'LISTED', watching)], watching))
    answered.set(B, trackingFor(B, [answer('stub', B, 'LISTED', completed)], completed))
    let land = () => {}
    held = new Promise<void>(resolve => { land = resolve })
    const { host, show } = render({ work: A, uri: A })
    await more(host)
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    await more(host)
    await openB(show)
    await act(async () => {
      land()
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(saves()).toEqual([[A, { progress: 4 }], [A, { progress: 5 }]])
  })
})

// STUB-58 (publish what you watch to your Social profile)
// AniList numbers anime and manga in one space, so a book's id asked or written as an anime would read and write the
// viewer's anime entry: a book's row asks its trackers and writes to them as a BOOK, and a title whose medium nothing
// tells yet asks nothing
describe('a book', () => {
  const MANGA = 'ag:(anilist:105778)'
  const NOVEL = 'ag:(anilist:85470)'
  const ONE_SHOT = 'ag:(anilist:136807)'
  const reading = { status: 'WATCHING', progress: 97, score: 80, episodeCount: 232, progressVolumes: 11 }
  const asBook = (uri: string, answers: ReturnType<typeof answer>[], summary: Record<string, unknown> | null = null) =>
    ({ ...trackingFor(uri, answers, summary), _id: `tracking:book:${uri}`, ...summary ? { summary: { _id: `summary:book:${uri}`, ...summary } } : {} })
  const manga: Partial<Book> = { type: MediaType.Manga, chapterCount: 232, volumeCount: 24 }
  const showBook = (uri: string, book: Partial<Book> = manga, categories = ['MANGA']) => render({ work: uri, uri, categories, book })
  const press = (host: HTMLElement, label: string) => act(async () => { host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click() })

  test('draws its row and asks its trackers as a book, by its categories or by its MyAnimeList manga id', async () => {
    answered.set(MANGA, asBook(MANGA, [answer('stub', MANGA, 'LISTED', reading)], reading))
    const { host, show } = showBook(MANGA)
    expect(status(host)).toBe('WATCHING')
    expect(host.querySelector('select[name="compact-status"] option[value="WATCHING"]')?.textContent).toBe('Reading')
    expect([...host.querySelectorAll('.row > .edit .word')].map(word => word.textContent)).toEqual(['Chapters'])
    expect(host.querySelector('.row > .edit .of')?.textContent).toBe('/ 232')
    await show({ work: 'ag:(malmanga:116778)', uri: undefined, categories: [] })
    expect(askedAs).toEqual([`BOOK ${MANGA}`, 'BOOK ag:(malmanga:116778)'])
  })

  // a relation's card links to its AniList id alone, and its copy files no category
  test('an address of AniList ids alone draws no row and asks no tracker until a source files it, then asks as what it is', async () => {
    answered.set(MANGA, asBook(MANGA, [answer('stub', MANGA, 'LISTED', reading)], reading))
    const { host, show } = render({ work: MANGA, uri: undefined, categories: [] })
    expect(host.querySelector('.tracking-compact'), 'before the details').toBeNull()
    await show({ work: MANGA, uri: MANGA, categories: [] })
    expect(host.querySelector('.tracking-compact'), 'a copy filing no category').toBeNull()
    expect(asked).toEqual([])

    await show({ work: MANGA, uri: MANGA, categories: ['MANGA'], book: manga })
    expect(status(host), 'filed a book').toBe('WATCHING')
    await show({ work: MANGA, uri: MANGA, categories: ['ANIME', 'SERIES'] })
    expect(askedAs, 'the control: filed an anime, asked as one names no medium').toEqual([`BOOK ${MANGA}`, `no medium ${MANGA}`])
  })

  test('a chapter raised by its + and a number typed are saved as a book, with its format and its chapter count', async () => {
    vi.useFakeTimers()
    answered.set(MANGA, asBook(MANGA, [answer('stub', MANGA, 'LISTED', reading)], reading))
    const { host } = showBook(MANGA)
    await press(host, 'One chapter more')
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    const input = host.querySelector<HTMLInputElement>('input[name="compact-progress"]')!
    await act(async () => {
      input.value = '120'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(sent.map(({ operation, input: { uri, entry, medium, type, episodeCount } }) => [operation, uri, entry, medium, type, episodeCount])).toEqual([
      ['SaveListEntry', MANGA, { progress: 98 }, 'BOOK', 'MANGA', 232],
      ['SaveListEntry', MANGA, { progress: 120 }, 'BOOK', 'MANGA', 232],
    ])
  })

  // a chapter count of 0 would be taken as the book's own, and every list would read it out of 0
  test('a book still coming out, which counts no chapters yet, is saved with no chapter count, never 0', async () => {
    vi.useFakeTimers()
    const releasing = { ...reading, episodeCount: null }
    answered.set(MANGA, asBook(MANGA, [answer('stub', MANGA, 'LISTED', releasing)], releasing))
    const { host } = showBook(MANGA, { ...manga, chapterCount: null })
    await press(host, 'One chapter more')
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(sent.map(({ input: { entry, episodeCount } }) => [entry, episodeCount])).toEqual([[{ progress: 98 }, null]])
  })

  // stub's own list keeps it, so My list reads a Korean comic as a webtoon as its page does
  test("a book's save names the country and the volume count its page shows, and a show's names neither", async () => {
    vi.useFakeTimers()
    answered.set(MANGA, asBook(MANGA, [answer('stub', MANGA, 'LISTED', reading)], reading))
    const { host } = showBook(MANGA, { ...manga, countryOfOrigin: 'KR' })
    await press(host, 'One chapter more')
    answered.set('media:1', trackingFor('media:1', [answer('stub', 'media:1', 'LISTED', { status: 'WATCHING', progress: 3 })]))
    const show = render()
    await press(show.host, 'One episode more')
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(sent.map(({ input }) => [input.countryOfOrigin, input.volumeCount])).toEqual([['KR', 24], [undefined, undefined]])
  })

  test('Remove from list deletes the entry as a book', async () => {
    answered.set(MANGA, asBook(MANGA, [answer('stub', MANGA, 'LISTED', reading)], reading))
    const { host } = showBook(MANGA)
    const select = host.querySelector<HTMLSelectElement>('select[name="compact-status"]')!
    Object.defineProperty(select, 'value', { value: 'REMOVE', configurable: true })
    await act(async () => { select.dispatchEvent(new Event('change', { bubbles: true })) })
    expect(sent).toEqual([{ operation: 'DeleteListEntry', input: { uri: MANGA, trackers: ['stub'], medium: 'BOOK' } }])
  })

  test('a light novel\'s row counts its volumes, and its + raises them', async () => {
    vi.useFakeTimers()
    const novel = { status: 'WATCHING', progress: 120, episodeCount: 334, progressVolumes: 12 }
    answered.set(NOVEL, asBook(NOVEL, [answer('stub', NOVEL, 'LISTED', novel)], novel))
    const { host } = showBook(NOVEL, { type: MediaType.Novel, chapterCount: 334, volumeCount: 26 }, ['NOVEL'])
    expect([...host.querySelectorAll('.row > .edit .word')].map(word => word.textContent)).toEqual(['Volumes'])
    expect(host.querySelector<HTMLInputElement>('input[name="compact-progressVolumes"]')?.getAttribute('value')).toBe('12')
    expect(host.querySelector('.row > .edit .of')?.textContent).toBe('/ 26')
    await press(host, 'One volume more')
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(saves()).toEqual([[NOVEL, { progressVolumes: 13 }]])
  })

  // a MyAnimeList manga id tells a book before its details tell a light novel, which counts volumes
  test('names no count until its details tell its format, then the one its row carries', async () => {
    const MAL_ONLY = 'ag:(malmanga:70261)'
    const words = (host: HTMLElement) => [...host.querySelectorAll('.row > .edit .word')].map(word => word.textContent)
    const { host, show } = render({ work: MAL_ONLY, uri: undefined, categories: [] })
    const named = (host: HTMLElement) => host.querySelector('.row > .edit input[type="number"]')?.getAttribute('aria-label')
    expect(words(host), 'its place held, with no word').toEqual([''])
    expect(named(host), 'the field still named to a screen reader').toBe('Progress')
    await show({ work: MAL_ONLY, uri: NOVEL, categories: ['NOVEL'], book: { type: MediaType.Novel, chapterCount: 334, volumeCount: 26 } })
    expect(words(host)).toEqual(['Volumes'])
    expect(named(host), 'then by its word alone').toBeNull()
  })

  test('a one-shot reads Read where the count would be, and on, it saves Completed', async () => {
    const planned = { status: 'PLANNING', progress: 0, episodeCount: 1 }
    answered.set(ONE_SHOT, asBook(ONE_SHOT, [answer('stub', ONE_SHOT, 'LISTED', planned)], planned))
    const { host } = showBook(ONE_SHOT, { type: MediaType.OneShot, chapterCount: 1, volumeCount: 1 })
    const toggle = host.querySelector<HTMLButtonElement>('.row > .edit button.watched')!
    expect([toggle.textContent, toggle.getAttribute('aria-pressed')]).toEqual(['Read', 'false'])
    expect(host.querySelector('.row > .edit .progress-field')).toBeNull()
    await act(async () => { toggle.click() })
    expect(saves()).toEqual([[ONE_SHOT, { progress: 1, status: 'COMPLETED' }]])
  })

  test('a tracker that refuses the book shows its own words on its chip and card, and no count of its own', async () => {
    const refused = { ...answer('anilist', MANGA, 'ERROR'), error: { message: 'AniList has no manga {id}', values: { id: 105778 } } }
    answered.set(MANGA, asBook(MANGA, [refused, answer('stub', MANGA, 'LISTED', reading)], reading))
    const { host } = showBook(MANGA)
    expect(host.querySelector('[data-chip="anilist"] [data-badge="red"]')).not.toBeNull()
    expect(host.querySelector('#compact-hint-anilist')?.textContent).toBe('AniList has no manga 105778')
    expect(progress(host), 'the row reads the tracker that answered').toBe('97')
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-chip="anilist"] .logo-button')!.click() })
    const card = host.querySelector('[data-card="anilist"]')!
    expect(card.querySelector('.why')?.textContent).toBe('AniList has no manga 105778')
    expect([...card.querySelectorAll('input[type="number"]')].map(input => input.getAttribute('value')), 'nothing it counted').toEqual(['0', '0'])
    expect([...card.querySelectorAll('input[type="number"]')].every(input => input.hasAttribute('disabled'))).toBe(true)
  })

  // an address naming a book's id and a show's, which the details file as one or the other: until the trackers have
  // answered for the medium the page now shows, the row offers nothing, so no answer about the other is written to it
  describe("never acts on the other medium's answer when the details file the address as the other", () => {
    const listed = { status: 'COMPLETED', progress: 12, episodeCount: 12 }
    const tryEverything = async (host: HTMLElement) => {
      host.querySelector<HTMLButtonElement>('.row > .edit button.more')?.click()
      // one more, waited out alone: a Remove pressed in the same wait takes its place, and would hide what it sends
      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
      expect(sent, 'by one more').toEqual([])
      const select = host.querySelector<HTMLSelectElement>('select[name="compact-status"]')
      if (select) {
        Object.defineProperty(select, 'value', { value: 'REMOVE', configurable: true })
        await act(async () => { select.dispatchEvent(new Event('change', { bubbles: true })) })
      }
      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    }

    test('a book the details file as a show', async () => {
      vi.useFakeTimers()
      const BOTH = 'ag:(anilist:105778,mal:5114,malmanga:116778)'
      const SHOW = 'ag:(anilist:5114,mal:5114)'
      answered.set(BOTH, asBook(BOTH, [answer('stub', BOTH, 'LISTED', reading), answer('anilist', BOTH, 'LISTED', reading)], reading))
      const { host, show } = render({ work: BOTH, uri: undefined, categories: [], book: manga })
      expect(askedAs).toEqual([`BOOK ${BOTH}`])
      answered.set(SHOW, trackingFor(SHOW, [answer('stub', SHOW, 'LOADING'), answer('anilist', SHOW, 'LOADING')]))
      await show({ work: BOTH, uri: SHOW, categories: ['ANIME', 'SERIES'] })
      expect(askedAs).toEqual([`BOOK ${BOTH}`, `no medium ${SHOW}`])
      expect([status(host), progress(host)], "none of the book's values").toEqual(['', '0'])
      await tryEverything(host)
      expect(sent).toEqual([])
    })

    test('a show the details file as a book', async () => {
      vi.useFakeTimers()
      const ADDRESS = 'ag:(anilist:105778,kitsu:99999)'
      answered.set(ADDRESS, trackingFor(ADDRESS, [answer('stub', ADDRESS, 'LISTED', listed), answer('trakt', ADDRESS, 'LISTED', listed)], listed))
      const { host, show } = render({ work: ADDRESS, uri: undefined, categories: [] })
      await show({ work: ADDRESS, uri: MANGA, categories: ['MANGA'], book: manga })
      expect(askedAs).toEqual([`no medium ${ADDRESS}`, `BOOK ${MANGA}`])
      expect(chips(host), "none of the show's trackers").not.toContain('trakt')
      expect(status(host), 'nor its values').not.toBe('COMPLETED')
      await tryEverything(host)
      expect(sent).toEqual([])
    })
  })

  test("a tracker's card edits the chapters and volumes of its own entry, each with its word", async () => {
    vi.useFakeTimers()
    answered.set(MANGA, asBook(MANGA, [answer('stub', MANGA, 'LISTED', reading)], reading))
    const { host } = showBook(MANGA)
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-chip="stub"] .logo-button')!.click() })
    const card = host.querySelector('[data-card="stub"]')!
    expect(card.querySelector('.edit')?.classList.contains('named')).toBe(true)
    expect([...card.querySelectorAll('.word')].map(word => word.textContent)).toEqual(['Chapters', 'Volumes'])
    expect([...card.querySelectorAll('.of')].map(of => of.textContent)).toEqual(['/ 232', '/ 24'])
    await act(async () => { card.querySelector<HTMLButtonElement>('[aria-label="One volume more"]')!.click() })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(saves()).toEqual([[MANGA, { progressVolumes: 12 }]])
  })
})

// the settings that follow the account, where Settings keeps what Post to Social posts
const stubSettings = () => {
  const stored = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
    removeItem: (key: string) => { stored.delete(key) },
  })
}

describe("a book's activity", () => {
  const MANGA = 'ag:(anilist:105778,malmanga:116778)'
  // its details settled, with nothing kept out: a book posts before that only while both reading switches are on
  const SETTLED = { genres: [], tags: [], adult: false }
  beforeEach(() => {
    social.posted.length = 0
    social.sent = 0
    social.kinds = ['started', 'watched', 'read', 'completed']
    vi.stubGlobal('location', { origin: 'https://stub.fkn.app' })
    stubSettings()
  })
  afterEach(() => { vi.unstubAllGlobals() })

  test('posts nothing to Social with Manga off, as it is until the viewer turns it on, a status changed nor a chapter raised', async () => {
    vi.useFakeTimers()
    const reading = { status: 'WATCHING', progress: 3, episodeCount: 232 }
    answered.set(MANGA, { ...trackingFor(MANGA, [answer('stub', MANGA, 'LISTED', reading)], reading), _id: `tracking:book:${MANGA}` })
    const { host } = render({ work: MANGA, uri: MANGA, categories: ['MANGA'], book: { type: MediaType.Manga, volumeCount: 24 } })
    await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="One chapter more"]')!.click() })
    const select = host.querySelector<HTMLSelectElement>('select[name="compact-status"]')!
    Object.defineProperty(select, 'value', { value: 'COMPLETED', configurable: true })
    await act(async () => { select.dispatchEvent(new Event('change', { bubbles: true })) })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(saves(), 'both saved').toEqual([[MANGA, { progress: 4, status: 'COMPLETED' }]])
    expect([social.sent, social.posted]).toEqual([0, []])

    // the control: a show's raise on the same rig posts
    while (hosts.length) unmount(hosts.pop()!)
    answered.set('media:1', tracking)
    const show = render()
    await act(async () => { show.host.querySelector<HTMLButtonElement>('[aria-label="One episode more"]')!.click() })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    await vi.waitFor(() => expect(social.posted).toHaveLength(1))
  })

  // each change alone, so no burst folds it into a stronger kind, and the same change on a show posts that kind
  const choose = (host: HTMLElement, value: string) => {
    const select = host.querySelector<HTMLSelectElement>('select[name="compact-status"]')!
    Object.defineProperty(select, 'value', { value, configurable: true })
    return act(async () => { select.dispatchEvent(new Event('change', { bubbles: true })) })
  }
  const raise = (host: HTMLElement) => act(async () => { host.querySelector<HTMLButtonElement>('.row > .edit button.more')!.click() })
  test.each([
    { change: 'a book added to the list as Reading', kind: 'started', listed: null, act: (host: HTMLElement) => choose(host, 'WATCHING'), saved: { status: 'WATCHING' } },
    { change: 'a chapter raised by its +', kind: 'watched', listed: { status: 'WATCHING', progress: 3, episodeCount: 232 }, act: raise, saved: { progress: 4 } },
  ])('posts nothing to Social for $change, where a show posts $kind', async ({ kind, listed, act: change, saved }) => {
    vi.useFakeTimers()
    const answers = (uri: string) => [listed ? answer('stub', uri, 'LISTED', listed) : answer('stub', uri, 'NOT_LISTED')]
    answered.set(MANGA, { ...trackingFor(MANGA, answers(MANGA), listed), _id: `tracking:book:${MANGA}` })
    const { host } = render({ work: MANGA, uri: MANGA, categories: ['MANGA'], book: { type: MediaType.Manga, chapterCount: 232, volumeCount: 24 } })
    await change(host)
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(saves()).toEqual([[MANGA, expect.objectContaining(saved)]])
    expect([social.sent, social.posted]).toEqual([0, []])

    while (hosts.length) unmount(hosts.pop()!)
    answered.set('media:1', trackingFor('media:1', answers('media:1'), listed))
    const show = render()
    await change(show.host)
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    await vi.waitFor(() => expect(social.posted).toEqual([expect.objectContaining({ kind })]))
  })

  test("with Manga on, a book's start, a chapter read and its completion post with its title and page", async () => {
    vi.useFakeTimers()
    setPosted('manga', true)
    answered.set(MANGA, { ...trackingFor(MANGA, [answer('stub', MANGA, 'NOT_LISTED')]), _id: `tracking:book:${MANGA}` })
    const { host } = render({ work: MANGA, uri: MANGA, categories: ['MANGA'], book: { type: MediaType.Manga, chapterCount: 232, volumeCount: 24, countryOfOrigin: 'JP' }, labels: SETTLED })
    const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    await choose(host, 'WATCHING')
    await settle()
    await raise(host)
    await settle()
    await choose(host, 'COMPLETED')
    await settle()
    expect(saves().map(([, entry]) => entry)).toEqual([expect.objectContaining({ status: 'WATCHING' }), expect.objectContaining({ progress: 1 }), expect.objectContaining({ status: 'COMPLETED' })])
    await vi.waitFor(() => expect(social.posted).toHaveLength(3))
    const post = { title: 'A show', link: 'https://stub.fkn.app/title/ag:(anilist:105778)/a-show', subject: 'anilist:105778' }
    expect(social.posted).toStrictEqual([{ kind: 'started', ...post }, { kind: 'read', ...post, detail: 'Chapter 1' }, { kind: 'completed', ...post }])
  })

  // someone who allowed stub before it posted reads, and has not answered Social's card for them
  test('with Manga on and reads not allowed on Social, a chapter raised posts nothing, and the start still does', async () => {
    vi.useFakeTimers()
    social.kinds = ['started', 'watched', 'completed']
    setPosted('manga', true)
    answered.set(MANGA, { ...trackingFor(MANGA, [answer('stub', MANGA, 'NOT_LISTED')]), _id: `tracking:book:${MANGA}` })
    const { host } = render({ work: MANGA, uri: MANGA, categories: ['MANGA'], book: { type: MediaType.Manga, chapterCount: 232, volumeCount: 24, countryOfOrigin: 'JP' }, labels: SETTLED })
    const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    await choose(host, 'WATCHING')
    await settle()
    await raise(host)
    await settle()
    expect(saves().map(([, entry]) => entry)).toEqual([expect.objectContaining({ status: 'WATCHING' }), expect.objectContaining({ progress: 1 })])
    expect(social.posted).toStrictEqual([{ kind: 'started', title: 'A show', link: 'https://stub.fkn.app/title/ag:(anilist:105778)/a-show', subject: 'anilist:105778' }])
  })

  // a show's first episode raised puts it on a list and posts that episode; a book's posts its start, once, and the
  // chapters after it as reads
  test('with Manga on, a book put on a list by its first chapter posts Started once with no chapter, then each chapter raised', async () => {
    vi.useFakeTimers()
    setPosted('manga', true)
    answered.set(MANGA, { ...trackingFor(MANGA, [answer('stub', MANGA, 'NOT_LISTED')]), _id: `tracking:book:${MANGA}` })
    const { host } = render({ work: MANGA, uri: MANGA, categories: ['MANGA'], book: { type: MediaType.Manga, chapterCount: 232, volumeCount: 24, countryOfOrigin: 'JP' }, labels: SETTLED })
    const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    await raise(host)
    await settle()
    await raise(host)
    await settle()
    expect(saves().map(([, entry]) => entry)).toEqual([expect.objectContaining({ status: 'WATCHING', progress: 1 }), expect.objectContaining({ progress: 2 })])
    await vi.waitFor(() => expect(social.posted).toHaveLength(2))
    const post = { title: 'A show', link: 'https://stub.fkn.app/title/ag:(anilist:105778)/a-show', subject: 'anilist:105778' }
    expect(social.posted).toStrictEqual([{ kind: 'started', ...post }, { kind: 'read', ...post, detail: 'Chapter 2' }])
  })

  // the owner's answer of 2026-12-09: novels and light novels are out of stub for now, their pages and rows kept
  test('a light novel raised on its page saves each volume and posts nothing, every reading switch on and Light Novels kept on from before', async () => {
    vi.useFakeTimers()
    localStorage.setItem(SOCIAL_CATEGORIES_KEY, JSON.stringify({ manga: true, webtoons: true, novels: true }))
    const NOVEL = 'ag:(anilist:85470)'
    answered.set(NOVEL, { ...trackingFor(NOVEL, [answer('stub', NOVEL, 'NOT_LISTED')]), _id: `tracking:book:${NOVEL}` })
    const { host } = render({ work: NOVEL, uri: NOVEL, categories: ['NOVEL'], book: { type: MediaType.Novel, chapterCount: null, volumeCount: 26, countryOfOrigin: 'JP' }, labels: SETTLED })
    const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    await raise(host)
    await settle()
    await raise(host)
    await settle()
    expect(saves().map(([, entry]) => entry)).toEqual([expect.objectContaining({ status: 'WATCHING', progressVolumes: 1 }), expect.objectContaining({ progressVolumes: 2 })])
    await settle()
    expect(social.posted).toEqual([])
  })

  // a work in one part is read or watched whole, so its toggle completes it
  test.each([
    { name: "with Manga on, a one-shot's Read", uri: 'ag:(anilist:136807)', categories: ['MANGA'], book: { type: MediaType.OneShot, chapterCount: 1, volumeCount: 1, countryOfOrigin: 'JP' }, movie: false },
    { name: "a film's Watched", uri: 'ag:(jw:tm1)', categories: ['MOVIE'], book: undefined, movie: true },
  ])('$name completes it and posts Completed', async ({ uri, categories, book, movie }) => {
    vi.useFakeTimers()
    setPosted('manga', true)
    answered.set(uri, { ...trackingFor(uri, [answer('stub', uri, 'NOT_LISTED')]), ...book ? { _id: `tracking:book:${uri}` } : {} })
    const { host } = render({ work: uri, uri, categories, book, movie, labels: SETTLED })
    await act(async () => { host.querySelector<HTMLButtonElement>('.row > .edit button.watched')!.click() })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(saves()).toEqual([[uri, expect.objectContaining({ progress: 1, status: 'COMPLETED' })]])
    await vi.waitFor(() => expect(social.posted).toHaveLength(1))
    const subject = uri.slice('ag:('.length, -1)
    expect(social.posted).toStrictEqual([{ kind: 'completed', title: 'A show', link: `https://stub.fkn.app/title/${uri}/a-show`, subject }])
  })

  // a raise leaves a status a tracker holds as it is, so Plan to read stays and the book has not started: its chapter
  // is read all the same, as a planned show's episode raised is watched
  test('with Manga on, a book in Plan to read raised posts the chapter read and no start, its status left as it was', async () => {
    vi.useFakeTimers()
    setPosted('manga', true)
    const planned = { status: 'PLANNING', progress: 0, episodeCount: 232 }
    answered.set(MANGA, { ...trackingFor(MANGA, [answer('stub', MANGA, 'LISTED', planned)], planned), _id: `tracking:book:${MANGA}` })
    const { host } = render({ work: MANGA, uri: MANGA, categories: ['MANGA'], book: { type: MediaType.Manga, chapterCount: 232, volumeCount: 24, countryOfOrigin: 'JP' }, labels: SETTLED })
    await raise(host)
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(saves()).toEqual([[MANGA, { progress: 1 }]])
    await vi.waitFor(() => expect(social.posted).toHaveLength(1))
    expect(social.posted).toStrictEqual([{ kind: 'read', title: 'A show', link: 'https://stub.fkn.app/title/ag:(anilist:105778)/a-show', subject: 'anilist:105778', detail: 'Chapter 1' }])
  })
})

// the watch page, which only a video has: its player's box sits on this row, so a row that came late moved it
describe('a held row', () => {
  const ANIME = 'ag:(anilist:110218)'
  const watching = { status: 'WATCHING', progress: 3, score: 80, episodeCount: 12 }

  test('keeps its place while nothing tells the medium, asking no tracker and with nothing to act on, then reads once it is a video', async () => {
    answered.set(ANIME, trackingFor(ANIME, [answer('stub', ANIME, 'LISTED', watching)], watching))
    const { host, show } = render({ work: ANIME, uri: undefined, categories: [], held: true })
    expect(host.querySelector('.tracking-compact'), 'drawn before the details').not.toBeNull()
    expect(loadingRow(host).disabled, 'nothing to act on').toBe(true)
    await show({ work: ANIME, uri: ANIME, categories: [], held: true })
    expect(host.querySelector('.tracking-compact'), 'a copy filing no category').not.toBeNull()
    expect(loadingRow(host).disabled, 'still nothing to act on').toBe(true)
    expect(asked, 'no tracker asked while the medium is unknown').toEqual([])

    await show({ work: ANIME, uri: ANIME, categories: ['ANIME', 'SERIES'], held: true })
    expect(status(host), 'filed an anime').toBe('WATCHING')
    expect(asked).toEqual([ANIME])
  })

  test('goes once the title proves a book, having asked and written nothing', async () => {
    const { host, show } = render({ work: ANIME, uri: undefined, categories: [], held: true })
    expect(host.querySelector('.tracking-compact')).not.toBeNull()
    await show({ work: ANIME, uri: ANIME, categories: ['MANGA'], held: true })
    expect(host.querySelector('.tracking-compact')).toBeNull()
    expect(asked).toEqual([])
  })
})

describe("posting to the viewer's Social page", () => {
  const FRIEREN = 'ag:(mal:52991,anilist:154587)'
  beforeEach(() => {
    answered.set(FRIEREN, tracking)
    social.posted.length = 0
    social.sent = 0
    vi.stubGlobal('location', { origin: 'https://anime.fkn.app' })
    stubSettings()
  })
  afterEach(() => { vi.unstubAllGlobals() })

  const raise = async (labels?: Shown['labels']) => {
    vi.useFakeTimers()
    const { host } = render({ work: FRIEREN, uri: FRIEREN, labels })
    await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="One episode more"]')!.click() })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(sent.map(({ operation }) => operation)).toEqual(['SaveListEntry'])
    await vi.waitFor(() => expect(social.sent).toBe(1))
    await act(async () => { await vi.advanceTimersByTimeAsync(10) })
  }

  test('a raised episode count posts once while allowed, with its episode, the show and the id stub keeps it under', async () => {
    social.kinds = ['started', 'watched', 'completed']
    await raise()
    expect(social.posted).toStrictEqual([{
      kind: 'watched',
      title: 'A show',
      link: 'https://anime.fkn.app/title/ag:(anilist:154587)/a-show',
      detail: 'Episode 4',
      subject: 'anilist:154587',
    }])
  })

  test('nothing about a show whose genre or tag the viewer keeps out, nor while its labels are not known, and Social is not asked', async () => {
    social.kinds = ['started', 'watched', 'completed']
    setNeverPosted(['nudity'])
    for (const labels of [{ genres: ['Fantasy'], tags: ['Nudity'], adult: false }, undefined]) {
      vi.useFakeTimers()
      const { host } = render({ work: FRIEREN, uri: FRIEREN, labels })
      await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="One episode more"]')!.click() })
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      expect(sent.map(({ operation }) => operation), JSON.stringify(labels)).toEqual(['SaveListEntry'])
      expect([social.sent, social.posted], JSON.stringify(labels)).toEqual([0, []])
      while (hosts.length) unmount(hosts.pop()!)
      sent.length = 0
    }
    // the control: its labels known and none kept out
    await raise({ genres: ['Fantasy'], tags: ['Elf'], adult: false })
    expect(social.posted).toEqual([expect.objectContaining({ kind: 'watched', detail: 'Episode 4' })])
  })

  const renderWatch = (link: { apply: () => void, seek: () => void, onReport: (listener: (s: { paused: boolean, time: number, rate: number, at: number }) => void) => () => void, duration?: () => number, ended?: () => boolean, dispose: () => void }) => {
    const store = expandedStore()
    const host = mount(withIntl(
      <MediaTracking
        work={FRIEREN}
        address={FRIEREN}
        uri={FRIEREN}
        categories={['ANIME', 'SERIES']}
        title="Frieren"
        episodeCount={28}
        link={link}
        episode={4}
        prefsStore={store}
      />,
    ))
    hosts.push(host)
    return host
  }

  test('auto-watching an episode past 85% posts watched activity with canonical sandbox origin', async () => {
    vi.stubGlobal('location', { origin: 'https://0x3lk9k4779agjbj1og4i6hu.sdbx.app', hostname: '0x3lk9k4779agjbj1og4i6hu.sdbx.app' })
    social.kinds = ['started', 'watched', 'completed']
    let report: (s: { paused: boolean, time: number, rate: number, at: number }) => void = () => {}
    renderWatch({
      apply: () => {},
      seek: () => {},
      onReport: listener => { report = listener; return () => {} },
      duration: () => 1000,
      dispose: () => {},
    })
    await act(async () => { report({ paused: false, time: 900, rate: 1, at: Date.now() }) })
    await vi.waitFor(() => expect(social.posted).toHaveLength(1))
    expect(social.posted).toStrictEqual([{
      kind: 'watched',
      title: 'Frieren',
      link: 'https://stub.fkn.app/title/ag:(anilist:154587)/frieren',
      detail: 'Episode 4',
      subject: 'anilist:154587',
    }])
  })

  test('nothing while Social has not allowed it, whatever was asked', async () => {
    for (const kinds of [[], ['started', 'completed']]) {
      social.kinds = kinds
      await raise()
      expect(social.posted, kinds.join()).toEqual([])
      while (hosts.length) unmount(hosts.pop()!)
      sent.length = 0
      social.sent = 0
    }
  })
})
