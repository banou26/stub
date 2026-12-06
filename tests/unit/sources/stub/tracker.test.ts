// The stub tracker served the way every provider is, over a journal kept in memory, and asked the
// questions the app asks it.
import { afterEach, describe, expect, test } from 'vite-plus/test'

import type { CatalogLookup } from '../../../../src/tracking/identity'

import { aggregateTracking } from '../../../../src/tracking/aggregate'
import { patchFor, rowOf, rowOfEntry } from '../../../../src/tracking/compact'
import { openJournal, type Journal } from '../../../../src/tracking/journal'
import { stubTrackerResolvers } from '../../../../src/sources/stub/tracker-resolvers'
import { SAVE_LIST_ENTRY_DOCUMENT, TRACKING_DOCUMENT, DELETE_LIST_ENTRY_DOCUMENT, LISTS_DOCUMENT } from '../../../../src/worker/tracking-document'
import { memoryStore } from '../../tracking/memory-store'
import { providerServer, subscribe, yogaClient } from '../../worker/yoga-client'
import { inEnglish } from '../../in-english'

const ROWS = [
  { mal: 10, anilist: 1, kitsu: 5, anidb: 7 },
  { mal: 20, anilist: 2, kitsu: 6, anidb: 8 },
]
const catalog: CatalogLookup = { lookup: (origin, id) => ROWS.find(row => row[origin] === id) }

let now = 1_000
let minted = 0
const deps = { now: () => (now += 1_000), uuid: () => `entry-${++minted}` }

const stubServer = (store = memoryStore(), where?: () => Promise<'device' | 'account'>, catalogue = async () => catalog) => {
  let journal: Promise<Journal> | undefined
  const open = () => (journal ??= openJournal(store, deps))
  return { store, open, target: providerServer('stub', stubTrackerResolvers(open, where), { catalog: catalogue }) }
}

const live: { close: () => void }[] = []
afterEach(() => { while (live.length) live.pop()!.close() })

const watch = (target: ReturnType<typeof stubServer>['target'], uri: string, medium?: 'BOOK') => {
  const subscription = subscribe(target, TRACKING_DOCUMENT, { input: { uri, medium } })
  live.push(subscription)
  return subscription
}

const answerOf = (result: any) => result.data.tracking.answers[0]

const MONSTER_ANIME = 'ag:(anilist:30001,mal:99)'
const MONSTER_MANGA = 'ag:(anilist:30001,malmanga:99)'

const save = (target: ReturnType<typeof stubServer>['target'], uri: string, entry: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  yogaClient(target).mutation(SAVE_LIST_ENTRY_DOCUMENT, { input: { uri, trackers: ['stub'], entry, ...extra } }).toPromise()

describe('the stub tracker', () => {
  test('answers for a media that names no catalogue id without waiting on the catalogue', async () => {
    const { target } = stubServer(undefined, undefined, () => new Promise<CatalogLookup>(() => {}))
    expect(answerOf(await watch(target, 'ag:(jw:1)').next(1_000)).state).toBe('NOT_LISTED')
  })

  test('answers NOT_LISTED, then LISTED with its own entry once a save lands, on the same subscription', async () => {
    const { target } = stubServer()
    const tracking = watch(target, 'ag:(anilist:1)')

    expect(answerOf(await tracking.next())).toMatchObject({ state: 'NOT_LISTED', tracker: { id: 'stub', canWrite: true }, entry: null })

    const saved = await save(target, 'ag:(anilist:1)', { status: 'WATCHING', progress: 3, score: 80 }, { title: 'Frieren', episodeCount: 28 })
    expect(saved.data.saveListEntry).toMatchObject([{ tracker: 'stub', outcome: 'SAVED', entry: { status: 'WATCHING', progress: 3, score: 80 } }])

    const listed = answerOf(await tracking.until(result => answerOf(result).state === 'LISTED'))
    expect(listed.entry).toMatchObject({ tracker: 'stub', mediaUri: 'anilist:1', status: 'WATCHING', progress: 3, score: 80, title: 'Frieren' })
    expect(listed.entry._id).toMatch(/^stub:/)
  })

  test("offers no episode count of its own, since the one a write keeps is the page's, so the row counts the page's count now", async () => {
    const { target } = stubServer()
    await save(target, 'ag:(anilist:1)', { status: 'WATCHING', progress: 12 }, { episodeCount: 12 })
    const answer = answerOf(await watch(target, 'ag:(anilist:1)').next())
    expect(answer.entry).toMatchObject({ progress: 12, episodeCount: null })

    // the page has counted a thirteenth episode since
    const row = rowOf(aggregateTracking('ag:(anilist:1)', [answer]), 13)
    expect(row.total).toBe(13)
    expect(patchFor(answer, { progress: 13 }, row), 'so the row can record it').toEqual({ progress: 13 })
    expect(rowOfEntry(answer, row.total).total, 'and so can its card').toBe(13)
  })

  test('finds the entry again from another uri of the same run, and after the page is reloaded', async () => {
    const first = stubServer()
    await save(first.target, 'ag:(anilist:1)', { progress: 5 })

    // a reload is a new worker: a new journal over the same file
    const reloaded = stubServer(first.store)
    const answer = answerOf(await watch(reloaded.target, 'ag:(cr:GRJ-S1,mal:10)').next())
    expect(answer).toMatchObject({ state: 'LISTED', entry: { progress: 5 } })
  })

  test('keeps season 2 apart from season 1 when both carry the show-level Crunchyroll id', async () => {
    const { target } = stubServer()
    await save(target, 'ag:(cr:G24H1N3MP,cr:G24H1N3MP-GS1)', { progress: 12 })

    expect(answerOf(await watch(target, 'ag:(cr:G24H1N3MP,cr:G24H1N3MP-GS2)').next()).state).toBe('NOT_LISTED')
    expect(answerOf(await watch(target, 'ag:(cr:G24H1N3MP,cr:G24H1N3MP-GS1)').next()).state, 'the control').toBe('LISTED')
  })

  test('answers AMBIGUOUS with both ids, and refuses a write it cannot place', async () => {
    const { target, open } = stubServer()
    const answer = answerOf(await watch(target, 'ag:(anilist:1,anilist:2)').next())
    expect(answer).toMatchObject({ state: 'AMBIGUOUS', candidates: ['anilist:1', 'anilist:2'], entry: null })

    const saved = await save(target, 'ag:(anilist:1,anilist:2)', { progress: 1 })
    expect(saved.data.saveListEntry).toMatchObject([{ tracker: 'stub', outcome: 'REFUSED' }])
    expect(saved.data.saveListEntry[0].error).toEqual(inEnglish(expect.stringContaining('anilist:1 and anilist:2')))
    expect((await open()).entries(), 'nothing was written').toEqual([])
  })

  test('refuses a cluster that welded two runs, so the other run never reads or writes its entry', async () => {
    const { target, open } = stubServer()
    const welded = 'ag:(anilist:1,mal:20)'

    expect(answerOf(await watch(target, welded).next())).toMatchObject({ state: 'AMBIGUOUS', candidates: ['anilist:1', 'mal:20'] })
    const saved = await save(target, welded, { progress: 12 })
    expect(saved.data.saveListEntry).toMatchObject([{ tracker: 'stub', outcome: 'REFUSED' }])
    expect((await open()).entries(), 'nothing was written').toEqual([])
    expect(answerOf(await watch(target, 'ag:(anilist:2)').next()).state, 'season 2, which widens to mal:20').toBe('NOT_LISTED')

    const control = await save(target, 'ag:(anilist:1,mal:10)', { progress: 12 })
    expect(control.data.saveListEntry, 'the control: two ids of one run').toMatchObject([{ tracker: 'stub', outcome: 'SAVED' }])
    expect(answerOf(await watch(target, 'ag:(anilist:1)').next())).toMatchObject({ state: 'LISTED', entry: { progress: 12 } })
    expect(answerOf(await watch(target, 'ag:(anilist:2)').next()).state).toBe('NOT_LISTED')
  })

  test('names whose list it answers from: this device\'s, or the FKN account\'s', async () => {
    let where: 'device' | 'account' = 'device'
    const { target } = stubServer(memoryStore(), async () => where)
    const tracking = watch(target, 'ag:(anilist:1)')
    expect(answerOf(await tracking.next()).tracker.account).toEqual(inEnglish('This device'))

    where = 'account'
    await save(target, 'ag:(anilist:1)', { progress: 1 })
    expect(answerOf(await tracking.until(result => answerOf(result).state === 'LISTED')).tracker.account).toEqual(inEnglish('FKN account'))
  })

  test('answers the volumes a book save carries, keeps its type as bookType, and answers no volumes for a video', async () => {
    const { target, store } = stubServer()
    const saved = await save(target, 'ag:(anilist:30001)', { status: 'WATCHING', progress: 12, progressVolumes: 2 }, { title: 'Monster', type: 'MANGA' })
    expect(saved.data.saveListEntry).toMatchObject([{ tracker: 'stub', outcome: 'SAVED', entry: { progress: 12, progressVolumes: 2 } }])
    expect(answerOf(await watch(target, 'ag:(anilist:30001)').next()).entry).toMatchObject({ progress: 12, progressVolumes: 2 })
    const [entry] = JSON.parse(store.text()!).entries
    expect(entry.fields).toMatchObject({ bookType: { value: 'MANGA' } })
    expect(entry.fields).not.toHaveProperty('type')

    await save(target, 'ag:(anilist:1)', { progress: 3 })
    expect(answerOf(await watch(target, 'ag:(anilist:1)').next()).entry).toMatchObject({ progress: 3, progressVolumes: null })
  })

  test('answers NO_ID for a media it cannot key', async () => {
    const { target } = stubServer()
    expect(answerOf(await watch(target, 'ag:(offline:unknown)').next()).state).toBe('NO_ID')
  })

  // MyAnimeList numbers its manga apart from its anime, so the two can share a number, and here a title.
  // The anime was saved under the manga's AniList id, as an address that mixed the two could.
  test('keeps a manga and an anime with one MyAnimeList number and one title apart, in both directions', async () => {
    const { target, open } = stubServer()
    await save(target, MONSTER_ANIME, { status: 'WATCHING', progress: 3 }, { title: 'Monster' })
    expect(answerOf(await watch(target, MONSTER_MANGA, 'BOOK').next()).state, 'the book finds no entry of the anime').toBe('NOT_LISTED')

    await save(target, MONSTER_MANGA, { status: 'WATCHING', progress: 12 }, { title: 'Monster', type: 'MANGA', medium: 'BOOK' })
    expect((await open()).entries().map(entry => entry.ids)).toEqual([['anilist:30001', 'mal:99'], ['anilist:30001', 'malmanga:99']])
    expect(answerOf(await watch(target, MONSTER_MANGA, 'BOOK').next()).entry).toMatchObject({ progress: 12 })
    expect(answerOf(await watch(target, MONSTER_ANIME).next()).entry, 'the anime finds no entry of the book').toMatchObject({ progress: 3 })

    await yogaClient(target).mutation(DELETE_LIST_ENTRY_DOCUMENT, { input: { uri: MONSTER_MANGA, trackers: ['stub'], medium: 'BOOK' } }).toPromise()
    expect(answerOf(await watch(target, MONSTER_ANIME).next()).entry, 'removing the book keeps the anime').toMatchObject({ progress: 3 })
  })

  test('a delete takes the entry off the list', async () => {
    const { target } = stubServer()
    await save(target, 'ag:(anilist:1)', { status: 'COMPLETED', progress: 28 })
    const deleted = await yogaClient(target).mutation(DELETE_LIST_ENTRY_DOCUMENT, { input: { uri: 'ag:(mal:10)', trackers: ['stub'] } }).toPromise()

    expect(deleted.data.deleteListEntry).toMatchObject([{ tracker: 'stub', outcome: 'SAVED' }])
    expect(answerOf(await watch(target, 'ag:(anilist:1)').next()).state).toBe('NOT_LISTED')
  })
})

// HOR-1064 (a My list page): the whole list, each media as its title row reads it
describe("the stub tracker's whole list", () => {
  const lists = (target: ReturnType<typeof stubServer>['target']) => {
    const subscription = subscribe(target, LISTS_DOCUMENT, {})
    live.push(subscription)
    return subscription
  }
  const itemsOf = (result: any) => result.data.viewerLists.lists[0].items

  test('holds each listed media once, with the count the page showed beside it, and not one taken off the list', async () => {
    const { target, open } = stubServer()
    await save(target, 'ag:(anilist:1)', { status: 'WATCHING', progress: 3 }, { title: 'Frieren', cover: 'https://example.test/frieren.jpg', episodeCount: 28 })
    await save(target, 'ag:(anilist:2)', { status: 'PLANNING' })
    await yogaClient(target).mutation(DELETE_LIST_ENTRY_DOCUMENT, { input: { uri: 'ag:(anilist:2)', trackers: ['stub'] } }).toPromise()
    // another device of the account: the same media's entry, written later, and a media listed there alone
    const journal = await open()
    journal.absorb(journal.device, [{ version: 1, device: 'phone', clock: 0, entries: [
      { id: 'made-there', ids: ['anilist:1'], fields: { progress: { value: 9, stamp: { at: 1e12, by: 'phone' } } } },
      { id: 'only-there', ids: ['anilist:3'], fields: { status: { value: 'PLANNING', stamp: { at: 1e12, by: 'phone' } } } },
    ] }])

    const list = (await lists(target).next()).data.viewerLists.lists[0]
    expect(list).toMatchObject({ state: 'LISTED', tracker: { id: 'stub' } })
    expect(list.items).toMatchObject([
      {
        entry: { tracker: 'stub', mediaUri: 'anilist:1', status: 'WATCHING', progress: 9, title: 'Frieren', cover: 'https://example.test/frieren.jpg', episodeCount: null },
        episodeCount: 28,
        mediaStatus: null,
      },
      { entry: { mediaUri: 'anilist:3', status: 'PLANNING' } },
    ])
    expect(list.items).toHaveLength(2)
  })

  test('comes again with a save', async () => {
    const { target } = stubServer()
    const list = lists(target)
    expect(itemsOf(await list.next())).toEqual([])

    await save(target, 'ag:(anilist:1)', { status: 'WATCHING', progress: 1 })
    expect(itemsOf(await list.next())).toMatchObject([{ entry: { progress: 1 } }])
  })

  test('holds the format the page showed, which a later save that names none keeps', async () => {
    const { target } = stubServer()
    await save(target, 'ag:(anilist:1)', { status: 'PLANNING' }, { title: 'A film', episodeCount: 1, type: 'MOVIE' })
    await save(target, 'ag:(anilist:2)', { status: 'PLANNING' }, { title: 'A show', episodeCount: 12 })
    await save(target, 'ag:(anilist:1)', { status: 'COMPLETED' })
    const items: { entry: { title: string }, type: string | null }[] = itemsOf(await lists(target).next())
    expect(Object.fromEntries(items.map(({ entry, type }) => [entry.title, type]))).toEqual({ 'A film': 'MOVIE', 'A show': null })
  })

  test('holds the books for a BOOK question, each with its book type, and none of them for a video one', async () => {
    const { target, open } = stubServer()
    await save(target, 'ag:(anilist:1)', { status: 'WATCHING' }, { title: 'A show' })
    await save(target, 'ag:(anilist:30001)', { status: 'WATCHING' }, { title: 'A manga', type: 'MANGA' })
    const journal = await open()
    journal.absorb(journal.device, [{ version: 1, device: 'phone', clock: 0, entries: [
      { id: 'unstated', ids: ['anilist:40001', 'malmanga:2'], fields: { status: { value: 'PLANNING', stamp: { at: 1e12, by: 'phone' } }, title: { value: 'A book with no type', stamp: { at: 1e12, by: 'phone' } } } },
    ] }])
    const asked = async (medium?: string) => {
      const subscription = subscribe(target, LISTS_DOCUMENT, { medium })
      live.push(subscription)
      const items: { entry: { title: string }, type: string | null }[] = itemsOf(await subscription.next())
      return Object.fromEntries(items.map(({ entry, type }) => [entry.title, type]))
    }

    expect(await asked('BOOK')).toEqual({ 'A manga': 'MANGA', 'A book with no type': null })
    expect(await asked('VIDEO')).toEqual({ 'A show': null })
    expect(await asked()).toEqual({ 'A show': null })
  })

  test('names a book by every id its entries on each device know, and a video by none', async () => {
    const { target, open } = stubServer()
    await save(target, 'ag:(anilist:1)', { status: 'WATCHING' }, { title: 'A show' })
    await save(target, 'ag:(anilist:30001)', { status: 'WATCHING' }, { title: 'Monster', type: 'MANGA', medium: 'BOOK' })
    const journal = await open()
    journal.absorb(journal.device, [{ version: 1, device: 'phone', clock: 0, entries: [
      { id: 'made-there', ids: ['anilist:30001', 'malmanga:1'], fields: { progress: { value: 9, stamp: { at: 1e12, by: 'phone' } } } },
    ] }])
    const idsOf = async (medium: string) => {
      const subscription = subscribe(target, LISTS_DOCUMENT, { medium })
      live.push(subscription)
      return itemsOf(await subscription.next()).map(({ ids }: { ids: string[] | null }) => ids)
    }

    expect(await idsOf('BOOK')).toEqual([['anilist:30001', 'malmanga:1']])
    expect(await idsOf('VIDEO')).toEqual([null])
  })

  test('lists the manga and the anime with one MyAnimeList number and one title once each, in its own medium', async () => {
    const { target } = stubServer()
    await save(target, MONSTER_ANIME, { status: 'WATCHING', progress: 3 }, { title: 'Monster' })
    await save(target, MONSTER_MANGA, { status: 'WATCHING', progress: 12 }, { title: 'Monster', type: 'MANGA', medium: 'BOOK' })
    const asked = async (medium: string) => {
      const subscription = subscribe(target, LISTS_DOCUMENT, { medium })
      live.push(subscription)
      return itemsOf(await subscription.next()).map(({ entry }: { entry: { title: string, progress: number } }) => [entry.title, entry.progress])
    }

    expect(await asked('BOOK')).toEqual([['Monster', 12]])
    expect(await asked('VIDEO')).toEqual([['Monster', 3]])
  })
})
