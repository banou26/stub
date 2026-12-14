// Both fan-outs over the real tracker definitions, each served by a fake that records what it is asked,
// and stub by its own resolvers: which trackers a question reaches, what each is asked, and the cache
// ids of the answer. The row that names no medium is the answer pinned before trackers had media.
import { afterEach, expect, test } from 'vite-plus/test'

import type { Tracker } from '../../../src/generated/schema/types.generated'

import * as definitions from '../../../src/sources/trackers'
import { stubTrackerResolvers } from '../../../src/sources/stub/tracker-resolvers'
import { trackingResolvers, type TrackerProvider } from '../../../src/tracking/app-resolvers'
import { openJournal, type Journal } from '../../../src/tracking/journal'
import { LISTS_DOCUMENT, SAVE_LIST_ENTRY_DOCUMENT, TRACKING_DOCUMENT } from '../../../src/worker/tracking-document'
import { memoryStore } from './memory-store'
import { providerServer, subscribe, yogaClient } from '../worker/yoga-client'

const VIDEO = 'ag:(anilist:1)'
const BOOK = 'ag:(anilist:30001)'

const VIDEO_SAVE = { uri: VIDEO, trackers: ['stub'], entry: { status: 'WATCHING', progress: 3 } }
const BOOK_SAVE = { uri: BOOK, trackers: ['stub'], entry: { status: 'WATCHING', progress: 12 }, type: 'MANGA', medium: 'BOOK' }

const VIDEO_IDS = {
  tracking: 'tracking:ag:(anilist:1)',
  summary: 'summary:ag:(anilist:1)',
  answer: (tracker: string) => `answer:${tracker}:ag:(anilist:1)`,
  lists: 'viewerLists',
  list: (tracker: string) => `list:${tracker}`,
  rows: [{ _id: 'row:anilist:1', uri: 'anilist:1', summary: { _id: 'summary:anilist:1' }, answers: [{ _id: 'answer:stub:anilist:1' }] }],
}

let asks: [string, string, unknown][] = []

const recorder = (origin: string) => {
  const write = (field: string) => (_parent: unknown, args: unknown) => {
    asks.push([origin, field, args])
    return [{ tracker: origin, outcome: 'SAVED', entry: null, error: null }]
  }
  const client = yogaClient(providerServer(origin, { Mutation: { saveListEntry: write('saveListEntry'), deleteListEntry: write('deleteListEntry') } }))
  return {
    ...client,
    // recorded as the fan-out opens it, and never answered
    subscription: (query: string, variables: unknown) => {
      asks.push([origin, query, variables])
      return { subscribe: () => ({ unsubscribe: () => {} }) }
    },
  }
}

const trackerOf = (entry: TrackerProvider): Tracker =>
  ({ id: entry.extractor.origin, name: entry.extractor.origin, icon: null, color: null, signedIn: false, account: null, canWrite: false, scoreScale: 'POINT_100' })

const appWith = async (saves: Record<string, unknown>[]) => {
  let journal: Promise<Journal> | undefined
  let now = 1_700_000_000_000
  let minted = 0
  const stub = providerServer(
    'stub',
    stubTrackerResolvers(() => (journal ??= openJournal(memoryStore(), { now: () => (now += 1_000), uuid: () => `entry-${++minted}` }))),
    { catalog: async () => ({ lookup: () => undefined }) },
  )
  for (const input of saves) await yogaClient(stub).mutation(SAVE_LIST_ENTRY_DOCUMENT, { input }).toPromise()
  const entries: TrackerProvider[] = Object.values(definitions).map(definition =>
    ({ name: definition.origin, extractor: definition, client: definition.origin === 'stub' ? yogaClient(stub) : recorder(definition.origin) }))
  return providerServer('app', trackingResolvers(entries, trackerOf))
}

const TRACKING = `
  subscription ($input: TrackingInput!) {
    tracking(input: $input) { _id summary { _id } answers { _id state tracker { id } } }
  }
`
const LISTS = (args: string) => `
  subscription {
    viewerLists${args} { _id lists { _id state tracker { id } } rows { _id uri summary { _id } answers { _id } } }
  }
`

const live: { close: () => void }[] = []
afterEach(() => {
  while (live.length) live.pop()!.close()
  asks = []
})

const stateOf = (tracker: string) => tracker === 'stub' ? 'LISTED' : 'LOADING'

const QUESTIONS = [
  {
    question: 'a question that names no medium',
    saves: [VIDEO_SAVE],
    uri: VIDEO,
    input: {},
    lists: '',
    reaches: ['anilist', 'cr', 'mal', 'simkl', 'stub', 'trakt'],
    tracking: { input: { uri: VIDEO } },
    viewerLists: {},
    ids: VIDEO_IDS,
  },
  {
    question: 'a VIDEO question',
    saves: [VIDEO_SAVE],
    uri: VIDEO,
    input: { medium: 'VIDEO' },
    lists: '(medium: VIDEO)',
    reaches: ['anilist', 'cr', 'mal', 'simkl', 'stub', 'trakt'],
    tracking: { input: { uri: VIDEO, medium: 'VIDEO' } },
    viewerLists: { medium: 'VIDEO' },
    ids: VIDEO_IDS,
  },
  {
    question: 'a question that names no medium, beside a book entry',
    saves: [VIDEO_SAVE, BOOK_SAVE],
    uri: VIDEO,
    input: {},
    lists: '',
    reaches: ['anilist', 'cr', 'mal', 'simkl', 'stub', 'trakt'],
    tracking: { input: { uri: VIDEO } },
    viewerLists: {},
    ids: VIDEO_IDS,
  },
  {
    question: 'a BOOK question',
    saves: [VIDEO_SAVE, BOOK_SAVE],
    uri: BOOK,
    input: { medium: 'BOOK' },
    lists: '(medium: BOOK)',
    reaches: ['anilist', 'mal', 'stub'],
    tracking: { input: { uri: BOOK, medium: 'BOOK' } },
    viewerLists: { medium: 'BOOK' },
    ids: {
      tracking: 'tracking:book:ag:(anilist:30001)',
      summary: 'summary:book:ag:(anilist:30001)',
      answer: (tracker: string) => `answer:${tracker}:book:ag:(anilist:30001)`,
      lists: 'book:viewerLists',
      list: (tracker: string) => `list:book:${tracker}`,
      rows: [{ _id: 'row:book:ag:(anilist:30001)', uri: 'ag:(anilist:30001)', summary: { _id: 'summary:book:ag:(anilist:30001)' }, answers: [{ _id: 'answer:stub:book:ag:(anilist:30001)' }] }],
    },
  },
]

test.each(QUESTIONS)('$question reaches its trackers, asks each the same, and answers under its own ids', async row => {
  const app = await appWith(row.saves)
  const tracking = subscribe(app, TRACKING, { input: { uri: row.uri, ...row.input } })
  live.push(tracking)

  const answered = (await tracking.until(result => result.data.tracking.answers.some((answer: { state: string }) => answer.state === 'LISTED'))).data.tracking
  expect(answered).toEqual({
    _id: row.ids.tracking,
    summary: { _id: row.ids.summary },
    answers: row.reaches.map(tracker => ({ _id: row.ids.answer(tracker), state: stateOf(tracker), tracker: { id: tracker } })),
  })
  expect(asks).toEqual(row.reaches.filter(tracker => tracker !== 'stub').map(tracker => [tracker, TRACKING_DOCUMENT, row.tracking]))
})

test.each(QUESTIONS)("$question asks for the lists of its trackers and joins them under its own ids", async row => {
  const app = await appWith(row.saves)
  const lists = subscribe(app, LISTS(row.lists), {})
  live.push(lists)

  const joined = (await lists.until(result => result.data.viewerLists.rows.length > 0)).data.viewerLists
  expect(joined).toEqual({
    _id: row.ids.lists,
    lists: row.reaches.map(tracker => ({ _id: row.ids.list(tracker), state: stateOf(tracker), tracker: { id: tracker } })),
    rows: row.ids.rows,
  })
  expect(asks).toEqual(row.reaches.filter(tracker => tracker !== 'stub').map(tracker => [tracker, LISTS_DOCUMENT, row.viewerLists]))
})

const idsIn = (value: unknown): string[] =>
  Array.isArray(value) ? value.flatMap(idsIn)
  : value && typeof value === 'object' ? Object.entries(value).flatMap(([key, field]) => key === '_id' ? [field as string] : idsIn(field))
  : []

// the video entry holds a MyAnimeList anime id, which keeps a book save from writing onto it
test('a VIDEO and a BOOK question about one uri never share a cache entity', async () => {
  const app = await appWith([{ ...VIDEO_SAVE, uri: 'ag:(anilist:1,mal:10)' }, { ...BOOK_SAVE, uri: VIDEO }])
  const answered = async (medium: string) => {
    const tracking = subscribe(app, TRACKING, { input: { uri: VIDEO, medium } })
    const lists = subscribe(app, LISTS(`(medium: ${medium})`), {})
    live.push(tracking, lists)
    return [
      ...idsIn((await tracking.until(result => result.data.tracking.answers.some((answer: { state: string }) => answer.state === 'LISTED'))).data),
      ...idsIn((await lists.until(result => result.data.viewerLists.lists.some((list: { state: string }) => list.state === 'LISTED'))).data),
    ]
  }
  const video = await answered('VIDEO')
  const book = await answered('BOOK')

  expect(video).toContain('answer:stub:ag:(anilist:1)')
  expect(book).toContain('answer:stub:book:ag:(anilist:1)')
  expect(book.filter(id => video.includes(id))).toEqual([])
})

const SAVE = `
  mutation ($input: SaveListEntryInput!) {
    saveListEntry(input: $input) { tracker outcome }
  }
`

test('a BOOK write to a tracker that keeps no books is refused and never sent, and the same write for VIDEO is', async () => {
  const app = await appWith([])
  const save = async (medium: string) =>
    (await yogaClient(app).mutation(SAVE, { input: { uri: BOOK, trackers: ['trakt', 'stub'], entry: { progress: 1 }, type: medium === 'BOOK' ? 'MANGA' : undefined, medium } }).toPromise()).data.saveListEntry

  expect(await save('BOOK')).toEqual([{ tracker: 'trakt', outcome: 'REFUSED' }, { tracker: 'stub', outcome: 'SAVED' }])
  expect(asks).toEqual([])

  expect(await save('VIDEO'), 'the control').toEqual([{ tracker: 'trakt', outcome: 'SAVED' }, { tracker: 'stub', outcome: 'SAVED' }])
  expect(asks.map(([tracker, field]) => [tracker, field])).toEqual([['trakt', 'saveListEntry']])
})
