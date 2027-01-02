// The stub tracker served the way every provider is, over a journal kept in memory, and asked the
// questions the app asks it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vite-plus/test'

import type { CatalogLookup } from '../../../../src/tracking/identity'

import { aggregateTracking } from '../../../../src/tracking/aggregate'
import { patchFor, rowOf, rowOfEntry } from '../../../../src/tracking/compact'
import { openJournal, type Journal } from '../../../../src/tracking/journal'
import { stubTrackerResolvers } from '../../../../src/sources/stub/tracker-resolvers'
import { SAVE_LIST_ENTRY_DOCUMENT, TRACKING_DOCUMENT, DELETE_LIST_ENTRY_DOCUMENT, ENTRY_DETAILS_DOCUMENT, LISTS_DOCUMENT } from '../../../../src/worker/tracking-document'
import { memoryStore } from '../../tracking/memory-store'
import * as old from '../../tracking/journal-0.0.111'
import * as oldIdentity from '../../tracking/identity-0.0.111'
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

  test("draws as stub's own mark, the header's, carried in a data URL so nothing is fetched for it", async () => {
    const { target } = stubServer()
    const { icon } = answerOf(await watch(target, 'ag:(anilist:1)').next()).tracker
    const [scheme, markup] = icon.split(/,(.*)/s)
    expect(scheme).toBe('data:image/svg+xml')
    expect(decodeURIComponent(markup)).toBe(readFileSync(join(import.meta.dirname, '../../../../public/icons/icon.svg'), 'utf8'))
  })

  test('answers the volumes a book save carries, keeps its type as bookType, and answers no volumes for a video', async () => {
    const { target, store } = stubServer()
    const saved = await save(target, 'ag:(anilist:30001)', { status: 'WATCHING', progress: 12, progressVolumes: 2 }, { title: 'Monster', type: 'MANGA', medium: 'BOOK' })
    expect(saved.data.saveListEntry).toMatchObject([{ tracker: 'stub', outcome: 'SAVED', entry: { progress: 12, progressVolumes: 2 } }])
    expect(answerOf(await watch(target, 'ag:(anilist:30001)', 'BOOK').next()).entry).toMatchObject({ progress: 12, progressVolumes: 2 })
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

  test('never loads the bundled anime table for a book question', async () => {
    let loads = 0
    const { target } = stubServer(undefined, undefined, async () => { loads += 1; return catalog })
    await save(target, MONSTER_MANGA, { progress: 12 }, { medium: 'BOOK' })
    await watch(target, MONSTER_MANGA, 'BOOK').next()
    await yogaClient(target).mutation(DELETE_LIST_ENTRY_DOCUMENT, { input: { uri: MONSTER_MANGA, trackers: ['stub'], medium: 'BOOK' } }).toPromise()
    expect(loads).toBe(0)

    await watch(target, 'ag:(anilist:30001)').next()
    expect(loads, 'the control: a video question').toBe(1)
  })

  // stub 0.0.113 and older match on ids alone, so an anime address sharing the book's AniList id saves onto the book
  test('keeps an entry an older tab widened with a video id a book: found, listed and removed by a book question only', async () => {
    const ANIME = 'ag:(anilist:30001,mal:777)'
    const { store, target } = stubServer()
    await save(target, MONSTER_MANGA, { status: 'WATCHING', progress: 12 }, { title: 'Monster', type: 'MANGA', medium: 'BOOK' })
    const oldTab = await old.openJournal(store, deps)
    await oldTab.save(oldIdentity.identify(ANIME) as Parameters<typeof oldTab.save>[0], { progress: 3 })
    expect(JSON.parse(store.text()!).entries.map((entry: { ids: string[] }) => entry.ids)).toEqual([['anilist:30001', 'mal:777', 'malmanga:99']])

    const { target: reloaded } = stubServer(store)
    const listed = async (medium: string) => {
      const subscription = subscribe(reloaded, LISTS_DOCUMENT, { medium })
      live.push(subscription)
      return (await subscription.next()).data.viewerLists.lists[0].items.map((item: { entry: { progress: number } }) => item.entry.progress)
    }
    const remove = (uri: string, medium?: string) =>
      yogaClient(reloaded).mutation(DELETE_LIST_ENTRY_DOCUMENT, { input: { uri, trackers: ['stub'], medium } }).toPromise()

    expect(answerOf(await watch(reloaded, MONSTER_MANGA, 'BOOK').next())).toMatchObject({ state: 'LISTED', entry: { progress: 3 } })
    expect(answerOf(await watch(reloaded, ANIME).next()).state).toBe('NOT_LISTED')
    expect(await listed('BOOK')).toEqual([3])
    expect(await listed('VIDEO')).toEqual([])

    await remove(ANIME)
    expect(answerOf(await watch(reloaded, MONSTER_MANGA, 'BOOK').next()).state, 'a video remove leaves it').toBe('LISTED')
    await remove(MONSTER_MANGA, 'BOOK')
    expect(answerOf(await watch(reloaded, MONSTER_MANGA, 'BOOK').next()).state).toBe('NOT_LISTED')
  })

  test('refuses a book save whose entry would hold neither a book type nor a book id, and writes nothing', async () => {
    const { target, open } = stubServer()
    const saved = await save(target, 'ag:(anilist:30001)', { progress: 12 }, { medium: 'BOOK' })
    expect(saved.data.saveListEntry).toMatchObject([{ tracker: 'stub', outcome: 'REFUSED', error: inEnglish('This media names no id stub can track') }])
    expect((await open()).entries()).toEqual([])

    const typed = await save(target, 'ag:(anilist:30001)', { progress: 12 }, { type: 'MANGA', medium: 'BOOK' })
    expect(typed.data.saveListEntry, 'the control: with its type').toMatchObject([{ tracker: 'stub', outcome: 'SAVED' }])
    const marked = await save(target, 'ag:(anilist:30001)', { progress: 13 }, { medium: 'BOOK' })
    expect(marked.data.saveListEntry, 'onto an entry a typed save marked').toMatchObject([{ tracker: 'stub', outcome: 'SAVED' }])
    const named = await save(target, 'ag:(malmanga:40004)', { progress: 1 }, { medium: 'BOOK' })
    expect(named.data.saveListEntry, 'from an address that names a book id').toMatchObject([{ tracker: 'stub', outcome: 'SAVED' }])
  })

  test('refuses a save that names no book medium and carries a book type, and writes nothing', async () => {
    const { target, open } = stubServer()
    const saved = await save(target, 'ag:(anilist:1)', { progress: 1 }, { type: 'MANGA' })
    expect(saved.data.saveListEntry).toMatchObject([{ tracker: 'stub', outcome: 'REFUSED' }])
    expect((await open()).entries()).toEqual([])
  })

  test('a book save marks every entry of no known medium its question finds, so the book lists once', async () => {
    const { store, target, open } = stubServer()
    const oldTab = await old.openJournal(store, deps)
    await oldTab.save(oldIdentity.identify('ag:(anilist:30001)') as Parameters<typeof oldTab.save>[0], { status: 'WATCHING', progress: 3 })
    const journal = await open()
    journal.absorb(journal.device, [{ version: 1, device: 'phone', clock: 0, entries: [
      { id: 'made-there', ids: ['anilist:30001'], fields: { progress: { value: 5, stamp: { at: 1, by: 'phone' } } } },
    ] }])
    const listed = async (medium: string) => {
      const subscription = subscribe(target, LISTS_DOCUMENT, { medium })
      live.push(subscription)
      return (await subscription.next()).data.viewerLists.lists[0].items.map((item: { entry: { progress: number } }) => item.entry.progress)
    }

    await save(target, 'ag:(anilist:30001)', { progress: 6 }, { type: 'MANGA', medium: 'BOOK' })
    expect(JSON.parse(store.text()!).entries.map((entry: { fields: { bookType?: { value: string } } }) => entry.fields.bookType?.value)).toEqual(['MANGA', 'MANGA'])
    expect(await listed('VIDEO')).toEqual([])
    expect(await listed('BOOK')).toEqual([6])
  })

  test('stamps the type a book save carries on an entry an old tab saved from the book\'s address, which then lists as a book only', async () => {
    const { store, target } = stubServer()
    const oldTab = await old.openJournal(store, deps)
    await oldTab.save(oldIdentity.identify('ag:(anilist:30001)') as Parameters<typeof oldTab.save>[0], { status: 'WATCHING', progress: 3 })
    const listed = async (medium: string) => {
      const subscription = subscribe(target, LISTS_DOCUMENT, { medium })
      live.push(subscription)
      return (await subscription.next()).data.viewerLists.lists[0].items.map((item: { entry: { progress: number } }) => item.entry.progress)
    }
    expect(await listed('VIDEO')).toEqual([3])

    await save(target, 'ag:(anilist:30001)', { progress: 4 }, { type: 'MANGA', medium: 'BOOK' })
    const entries = JSON.parse(store.text()!).entries
    expect(entries).toHaveLength(1)
    expect(entries[0].fields).toMatchObject({ bookType: { value: 'MANGA' } })
    expect(await listed('VIDEO')).toEqual([])
    expect(await listed('BOOK')).toEqual([4])
  })

  test('saves a removed book with its type as a book again', async () => {
    const { store, target } = stubServer()
    await save(target, 'ag:(anilist:30001)', { progress: 12 }, { type: 'MANGA', medium: 'BOOK' })
    await yogaClient(target).mutation(DELETE_LIST_ENTRY_DOCUMENT, { input: { uri: 'ag:(anilist:30001)', trackers: ['stub'], medium: 'BOOK' } }).toPromise()
    await save(target, 'ag:(anilist:30001)', { progress: 1 }, { type: 'MANGA', medium: 'BOOK' })

    expect(JSON.parse(store.text()!).entries).toHaveLength(1)
    expect(answerOf(await watch(target, 'ag:(anilist:30001)', 'BOOK').next())).toMatchObject({ state: 'LISTED', entry: { progress: 1 } })
    expect(answerOf(await watch(target, 'ag:(anilist:30001)').next()).state).toBe('NOT_LISTED')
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
    expect(list).toMatchObject({ state: 'LISTED', stubDevice: journal.device, tracker: { id: 'stub' } })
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
    await save(target, 'ag:(anilist:30001)', { status: 'WATCHING' }, { title: 'A manga', type: 'MANGA', medium: 'BOOK' })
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

  // My list reads a Korean or Chinese comic as a webtoon, as its page does, and stops a light novel's + at its last volume
  test("holds the country and the volume count a book's save named, and neither for a video", async () => {
    const { target } = stubServer()
    await save(target, 'ag:(anilist:1)', { status: 'WATCHING' }, { title: 'A show' })
    await save(target, 'ag:(anilist:119257)', { status: 'WATCHING' }, { title: 'Omniscient Reader', type: 'MANGA', countryOfOrigin: 'KR', medium: 'BOOK' })
    await save(target, 'ag:(anilist:85470)', { status: 'WATCHING' }, { title: 'Mushoku Tensei', type: 'NOVEL', volumeCount: 26, medium: 'BOOK' })
    const named = async (medium: string) => {
      const subscription = subscribe(target, LISTS_DOCUMENT, { medium })
      live.push(subscription)
      const items: { entry: { title: string }, countryOfOrigin: string | null, volumeCount: number | null }[] = itemsOf(await subscription.next())
      return Object.fromEntries(items.map(({ entry, countryOfOrigin, volumeCount }) => [entry.title, [countryOfOrigin, volumeCount]]))
    }
    expect(await named('BOOK')).toEqual({ 'Omniscient Reader': ['KR', null], 'Mushoku Tensei': [null, 26] })
    expect(await named('VIDEO')).toEqual({ 'A show': [null, null] })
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

  // the AniList id alone cannot tell two books apart that name two MyAnimeList ids, and the lists join them on it
  test('groups the books sharing any id into one, whatever the order of its entries', async () => {
    const entry = (id: string, ids: string[], bookType?: string) =>
      ({ id, ids, fields: { status: { value: 'WATCHING', stamp: { at: 100, by: 'device-a' } }, ...bookType ? { bookType: { value: bookType, stamp: { at: 100, by: 'device-a' } } } : {} } })
    const entries = [entry('c', ['anilist:1'], 'MANGA'), entry('a', ['anilist:1', 'malmanga:1']), entry('b', ['anilist:1', 'malmanga:2'])]
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      const store = memoryStore()
      await store.write(JSON.stringify({ version: 1, device: 'device-a', clock: 100, entries: order.map(index => entries[index]) }))
      const subscription = subscribe(stubServer(store).target, LISTS_DOCUMENT, { medium: 'BOOK' })
      live.push(subscription)
      expect(itemsOf(await subscription.next()).map(({ ids }: { ids: string[] }) => ids), `order ${order.join()}`).toEqual([['anilist:1', 'malmanga:1', 'malmanga:2']])
    }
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

describe('editing a Stub entry', () => {
  const uri = 'ag:(anilist:1)'
  const detailsOf = async (target: ReturnType<typeof stubServer>['target'], uri: string, medium?: 'BOOK', details = true) => {
    const subscription = subscribe(target, ENTRY_DETAILS_DOCUMENT, { input: { uri, trackers: ['stub'], medium, details } })
    live.push(subscription)
    return answerOf(await subscription.next())
  }

  test('only an explicit detail read identifies the journal to edit', async () => {
    const { target, open } = stubServer()
    await save(target, uri, { progress: 3 })
    expect((await detailsOf(target, uri, undefined, false)).stubDevice).toBeNull()
    expect((await detailsOf(target, uri)).stubDevice).toBe((await open()).device)
  })

  test('edits only the requested book fields and keeps a newer date from another tab', async () => {
    const { target, store } = stubServer()
    const book = 'ag:(anilist:30001)'
    await save(target, book, { progress: 12, progressVolumes: 2, rewatchCount: 2, startedAt: { year: 2020 } },
      { medium: 'BOOK', type: 'MANGA', title: 'Monster', volumeCount: 18 })
    const { entry, stubDevice } = await detailsOf(target, book, 'BOOK')
    await save(stubServer(store).target, book, { completedAt: { year: 2026, month: 11 } }, { medium: 'BOOK' })
    const before = JSON.parse(store.text()!).entries[0].fields
    const saved = await save(target, book, { startedAt: null, rewatchCount: 0 }, {
      medium: 'BOOK', editId: entry._id, stubDevice, type: 'MANGA', title: 'Stale title', volumeCount: 10,
    })
    expect(saved.data.saveListEntry).toMatchObject([{ outcome: 'SAVED', entry: {
      _id: entry._id, startedAt: null, completedAt: { year: 2026, month: 11, day: null },
      rewatchCount: 0, progress: 12, progressVolumes: 2, title: 'Monster',
    } }])
    expect(JSON.parse(store.text()!).entries[0].fields).toEqual({
      ...before, startedAt: expect.objectContaining({ value: null }), rewatchCount: expect.objectContaining({ value: 0 }),
    })
  })

  test.each([false, true])('marks a legacy book only if it still needs a type (typed in another tab: %s)', async typed => {
    const { target, store } = stubServer()
    const book = 'ag:(anilist:30001)'
    const oldTab = await old.openJournal(store, deps)
    await oldTab.save(oldIdentity.identify(book) as Parameters<typeof oldTab.save>[0], { progress: 8 })
    const { entry, stubDevice } = await detailsOf(target, book, 'BOOK')
    if (typed) await save(stubServer(store).target, book, { progress: 8 }, { type: 'NOVEL', medium: 'BOOK' })
    const saved = await save(target, book, { completedAt: { year: 2025 } }, { editId: entry._id, stubDevice, type: 'MANGA', medium: 'BOOK' })
    expect(saved.data.saveListEntry).toMatchObject([{ outcome: 'SAVED', entry: { progress: 8, completedAt: { year: 2025 } } }])
    expect(JSON.parse(store.text()!).entries[0].fields.bookType.value).toBe(typed ? 'NOVEL' : 'MANGA')
    expect(answerOf(await watch(target, book).next()).state).toBe('NOT_LISTED')
  })

  test.each(['deleted', 'recreated', 'other title', 'other account'])('checks the list under the journal lock after a change in another tab (%s)', async change => {
    const { target, store } = stubServer()
    await save(target, uri, { progress: 3 })
    const { entry, stubDevice } = await detailsOf(target, uri)
    const other = stubServer(store).target
    const destination = change === 'other title' ? 'ag:(anilist:2)' : uri
    if (change === 'other account') {
      const copy = store.text()!
      store.move('device-b')
      await store.write(copy)
    } else if (change === 'other title') {
      await save(other, destination, { progress: 1 })
    } else {
      await yogaClient(other).mutation(DELETE_LIST_ENTRY_DOCUMENT, { input: { uri, trackers: ['stub'] } }).toPromise()
      if (change === 'recreated') await save(other, uri, { progress: 1 })
    }
    const before = store.text()
    const stale = await save(target, destination, { startedAt: { year: 2022 } }, { editId: entry._id, stubDevice })
    expect(stale.data.saveListEntry).toMatchObject([{ outcome: 'FAILED', entry: null }])
    expect(store.text()).toBe(before)
    if (change === 'recreated') {
      const fresh = await detailsOf(other, uri)
      expect(fresh.entry._id).toBe(entry._id)
      const saved = await save(other, uri, { startedAt: { year: 2022 } }, { editId: fresh.entry._id, stubDevice: fresh.stubDevice })
      expect(saved.data.saveListEntry).toMatchObject([{ outcome: 'SAVED', entry: { progress: 1, startedAt: { year: 2022 } } }])
    }
  })

  test('refuses a partial guard and any AniList-only field without applying the rest', async () => {
    const { target, store, open } = stubServer()
    const entry = (await save(target, uri, { progress: 1 })).data.saveListEntry[0].entry
    const before = store.text()
    const editId = entry._id
    const stubDevice = (await open()).device
    for (const guard of [{ editId }, { stubDevice }]) {
      const result = await save(target, uri, { rewatchCount: 3 }, guard)
      expect.soft(result.data.saveListEntry).toMatchObject([{ outcome: 'REFUSED' }])
    }
    for (const field of [{ notes: null }, { isPrivate: false }, { customLists: [] }, { favorite: false }]) {
      const result = await save(target, uri, { rewatchCount: 3, ...field }, { editId, stubDevice })
      expect.soft(result.data.saveListEntry).toMatchObject([{ outcome: 'REFUSED' }])
    }
    expect(store.text()).toBe(before)
  })
})

test('a guarded pause only edits an unchanged Stub entry and never recreates a deleted one', async () => {
  const uri = 'ag:(anilist:1)'
  for (const change of ['removed', 'progress', 'unchanged']) {
    const { target } = stubServer()
    const before = (await save(target, uri, { status: 'WATCHING', progress: 2 })).data.saveListEntry[0].entry
    if (change === 'removed') await yogaClient(target).mutation(DELETE_LIST_ENTRY_DOCUMENT, { input: { uri, trackers: ['stub'] } }).toPromise()
    if (change === 'progress') await save(target, uri, { progress: 3 })
    const result = await save(target, uri, { status: 'PAUSED' }, { autoPause: { id: before._id, updatedAt: before.updatedAt, progress: 2 } })
    const shown = answerOf(await watch(target, uri).next())
    expect(result.data.saveListEntry[0].outcome).toBe(change === 'unchanged' ? 'SAVED' : 'FAILED')
    if (change === 'removed') expect(shown.state).toBe('NOT_LISTED')
    else expect(shown.entry).toMatchObject(change === 'progress' ? { status: 'WATCHING', progress: 3 } : { status: 'PAUSED', progress: 2 })
  }
})

test('a later score changes the concurrency guard, but only playback and status reset the inactivity clock', async () => {
  const previous = now
  try {
    const { target } = stubServer()
    const uri = 'ag:(anilist:1)'
    const played = (await save(target, uri, { status: 'WATCHING', progress: 2 })).data.saveListEntry[0].entry
    now = Date.now() - 60_000
    const rated = (await save(target, uri, { score: 75 })).data.saveListEntry[0].entry
    expect(rated.activityAt).toBe(played.updatedAt)
    expect(rated.updatedAt).not.toBe(played.updatedAt)
    const pause = (entry: { _id: string, updatedAt: string }) => save(target, uri, { status: 'PAUSED' },
      { autoPause: { id: entry._id, updatedAt: entry.updatedAt, progress: 2 } })
    expect((await pause(played)).data.saveListEntry[0].outcome).toBe('FAILED')
    const paused = (await pause(rated)).data.saveListEntry[0]
    expect(paused).toMatchObject({ outcome: 'SAVED', entry: { score: 75, progress: 2, status: 'PAUSED' } })
    expect(paused.entry.activityAt).toBe(paused.entry.updatedAt)
  } finally { now = previous }
})
