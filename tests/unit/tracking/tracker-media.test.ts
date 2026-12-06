// Both fan-outs over the real tracker definitions, each served by a fake that records what it is asked,
// and stub by its own resolvers: which trackers a question reaches, what each is asked, and the cache
// ids of the answer. The row that names no medium is main's answer, pinned before trackers had media.
import { afterEach, expect, test } from 'vite-plus/test'

import type { Tracker } from '../../../src/generated/schema/types.generated'

import * as definitions from '../../../src/sources/trackers'
import { stubTrackerResolvers } from '../../../src/sources/stub/tracker-resolvers'
import { trackingResolvers, type TrackerProvider } from '../../../src/tracking/app-resolvers'
import { openJournal, type Journal } from '../../../src/tracking/journal'
import { SAVE_LIST_ENTRY_DOCUMENT } from '../../../src/worker/tracking-document'
import { memoryStore } from './memory-store'
import { providerServer, subscribe, yogaClient } from '../worker/yoga-client'

const VIDEO = 'ag:(anilist:1)'

const VIDEO_SAVE = { uri: VIDEO, trackers: ['stub'], entry: { status: 'WATCHING', progress: 3 } }

let asks: [string, string, unknown][] = []

const recorder = (origin: string) => {
  const ask = (field: string) => ({
    subscribe: async function* (_parent: unknown, args: unknown) {
      asks.push([origin, field, args])
      yield await new Promise<never>(() => {})
    },
  })
  const write = (field: string) => (_parent: unknown, args: unknown) => {
    asks.push([origin, field, args])
    return [{ tracker: origin, outcome: 'SAVED', entry: null, error: null }]
  }
  return providerServer(origin, {
    Subscription: { tracking: ask('tracking'), viewerLists: ask('viewerLists') },
    Mutation: { saveListEntry: write('saveListEntry'), deleteListEntry: write('deleteListEntry') },
  })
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
    ({ name: definition.origin, extractor: definition, client: yogaClient(definition.origin === 'stub' ? stub : recorder(definition.origin)) }))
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

// a fake is asked a moment after the fan-out opens, so what it was asked is read once that moment passed
const settledAsks = async () => {
  await new Promise(resolve => setTimeout(resolve, 100))
  return asks
}

const stateOf = (tracker: string) => tracker === 'stub' ? 'LISTED' : 'LOADING'

const QUESTIONS = [
  {
    question: 'a question that names no medium',
    saves: [VIDEO_SAVE],
    uri: VIDEO,
    input: {},
    lists: '',
    reaches: ['anilist', 'cr', 'mal', 'stub', 'trakt'],
    tracking: { input: { uri: VIDEO } },
    viewerLists: {},
    ids: {
      tracking: 'tracking:ag:(anilist:1)',
      summary: 'summary:ag:(anilist:1)',
      answer: (tracker: string) => `answer:${tracker}:ag:(anilist:1)`,
      lists: 'viewerLists',
      list: (tracker: string) => `list:${tracker}`,
      rows: [{ _id: 'row:anilist:1', uri: 'anilist:1', summary: { _id: 'summary:anilist:1' }, answers: [{ _id: 'answer:stub:anilist:1' }] }],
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
  expect(await settledAsks()).toEqual(row.reaches.filter(tracker => tracker !== 'stub').map(tracker => [tracker, 'tracking', row.tracking]))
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
  expect(await settledAsks()).toEqual(row.reaches.filter(tracker => tracker !== 'stub').map(tracker => [tracker, 'viewerLists', row.viewerLists]))
})
