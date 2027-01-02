import { mount, unmount } from '../../components/dom'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vite-plus/test'

import type { GetMediaDetailsSubscription } from '../../../../src/generated/graphql'
import { offlineList } from '../../../../src/sources/stub/offline-list'
import { accountLink, journalStoreOver } from '../../../../src/tracking/account-link'
import { fknTrackerCloud } from '../../../../src/tracking/fkn-cloud'
import { openJournal } from '../../../../src/tracking/journal'
import { fknWorld, memoryDisk, mutex } from '../../tracking/fkn-fake'
import { forgetOfflineBrowse, recentTitles, sameTitle, summaryOf, useOffline, useRememberTitle } from '../../../../src/router/offline/store'
import { useOfflineRows } from '../../../../src/router/offline/use-rows'

type Media = NonNullable<GetMediaDetailsSubscription['media']>

const worker = vi.hoisted(() => ({ openOfflineList: vi.fn() }))
vi.mock('../../../../src/worker', () => worker)

const media = (uri: string, fields: object = {}) => ({
  uri, type: 'TV', categories: ['ANIME', 'SERIES'], startDate: '2024-02-22', genres: ['Adventure'],
  episodeCount: 12, descriptions: [{ description: '<b>A</b> &amp; B' }],
  ...fields,
}) as Media

const screens: HTMLElement[] = []
afterEach(() => {
  act(() => { window.dispatchEvent(new Event('online')) })
  while (screens.length) unmount(screens.pop()!)
  forgetOfflineBrowse()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

test('the summary contains plain display metadata only and skips private and ambiguous sources', () => {
  const shown = summaryOf(media('ag:(anilist:1,mal:2)', {
    trailers: [{ url: 'https://example.test/movie' }], streamingLinks: [{ url: 'https://example.test/playlist' }],
    episodes: [{ progress: 2 }], notes: 'personal', tags: ['Spoiler'], covers: [{ url: 'https://example.test/picture' }],
  }), 'Title')
  expect(shown).toEqual({
    uri: 'ag:(anilist:1,mal:2)', type: 'TV', categories: ['ANIME', 'SERIES'], startDate: '2024-02-22', genres: ['Adventure'],
    title: 'Title', description: 'A & B', episodeCount: 12, book: false,
  })
  for (const uri of ['ag:(private:1)', 'ag:(anilist:1,private:2)', 'ag:(anilist:1,anilist:2)', 'anilist:1?source=2', 'https://example.test/item']) {
    expect(summaryOf(media(uri), 'Private'), uri).toBeUndefined()
  }
  expect(summaryOf(media('anilist:1', { categories: [] }), 'Unclassified')).toBeUndefined()
  expect(summaryOf(media('anilist:1'), undefined)).toBeUndefined()
  expect(summaryOf(media('anilist:1', { descriptions: [{ description: 'A'.repeat(8000) }] }), 'Title')?.description.length).toBe(2500)
})

test('an address can grow, but a shared parent cannot join two seasons', () => {
  expect(sameTitle('anilist:1', 'ag:(anilist:1,mal:2)')).toBe(true)
  expect(sameTitle('ag:(anilist:1,cr:A)', 'ag:(anilist:2,cr:A)')).toBe(false)
  expect(sameTitle('ag:(anilist:1,cr:A)', 'ag:(mal:2,cr:A)')).toBe(false)
  expect(sameTitle('ag:(cr:A,cr:A-1)', 'ag:(cr:A,cr:A-2)')).toBe(false)
  expect(sameTitle('malmanga:1', 'mal:1')).toBe(false)
  expect(sameTitle('bad,title', 'anilist:1')).toBe(false)
})

const View = ({ uri, title, asked = uri }: { uri: string, title: string, asked?: string }) => {
  useRememberTitle(asked, media(uri), title)
  return null
}

test('the tab keeps at most 50 distinct summaries, clears on switch and rejects the old open title’s late answer', () => {
  const screen = mount(<View uri="anilist:1" title="First"/>)
  screens.push(screen)
  const visit = (uri: string, title: string, asked?: string) => act(() => { render(<View uri={uri} title={title} asked={asked}/>, screen) })
  visit('ag:(anilist:1,mal:100)', 'Newer title')
  expect(recentTitles().map(m => m.title)).toEqual(['Newer title'])
  for (let i = 2; i <= 53; i++) visit('anilist:' + i, 'Title ' + i)
  expect(recentTitles()).toHaveLength(50)
  expect(recentTitles().at(-1)?.title).toBe('Title 4')
  forgetOfflineBrowse()
  visit('ag:(anilist:53,mal:50)', 'Late answer', 'anilist:53')
  expect(recentTitles()).toHaveLength(0)
  visit('anilist:55', 'Other title')
  expect(recentTitles().map(m => m.title)).toEqual(['Other title'])
})

const Sheet = () => {
  const { offline } = useOffline()
  const rows = useOfflineRows()
  return <div>{offline ? rows?.[0]?.summary.title ?? (rows === null ? 'Unavailable' : 'Pending') : 'Online'}</div>
}

const goOffline = async () => {
  vi.stubGlobal('navigator', { onLine: false })
  await act(async () => { window.dispatchEvent(new Event('offline')) })
}

test.each([true, false])('a switch hides previous rows and retires late replies, already displayed: %s', async displayed => {
  const delay = Promise.withResolvers<unknown>()
  const close = vi.fn()
  const read = vi.fn(() => delay.promise)
  worker.openOfflineList.mockResolvedValue({ read, close })
  const screen = mount(<Sheet/>)
  screens.push(screen)
  expect(screen.textContent).toBe('Online')
  await goOffline()
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1))
  const answer = () => delay.resolve([{ summary: { title: 'Personal' } }])
  if (displayed) {
    await act(async () => { answer() })
    await vi.waitFor(() => expect(screen.textContent).toBe('Personal'))
  }
  await act(async () => { forgetOfflineBrowse() })
  expect(screen.textContent).toBe('Unavailable')
  if (!displayed) await act(async () => { answer() })
  expect(screen.textContent).toBe('Unavailable')
  expect(close).toHaveBeenCalledTimes(1)
  expect(worker.openOfflineList).toHaveBeenCalledTimes(1)
})

test('reconnect disposes a late worker connection before its first read', async () => {
  const delay = Promise.withResolvers<unknown>()
  const close = vi.fn()
  const read = vi.fn()
  worker.openOfflineList.mockReturnValueOnce(delay.promise)
  const screen = mount(<Sheet/>)
  screens.push(screen)
  await goOffline()
  await vi.waitFor(() => expect(worker.openOfflineList).toHaveBeenCalledTimes(1))
  await act(async () => { window.dispatchEvent(new Event('online')) })
  await act(async () => { delay.resolve({ read, close }) })
  expect(screen.textContent).toBe('Online')
  expect(close).toHaveBeenCalledTimes(1)
  expect(read).not.toHaveBeenCalled()
})

test('a worker mismatch clears displayed rows and recent visits before a page account notification', async () => {
  const browser = fknWorld().browser({ account: 'alice' })
  const realm = browser.realm()
  let next = 0
  const deps = { now: Date.now, uuid: () => String(++next) }
  const disk = memoryDisk(deps.uuid)
  const journal = await openJournal(journalStoreOver(disk), deps)
  const link = accountLink({
    disk, journal, cloud: fknTrackerCloud(realm.lib), onAccountChange: realm.onChange, lock: mutex(),
    clearBrowse: forgetOfflineBrowse, ...deps,
  })
  await link.check()
  await journal.save({ kind: 'catalogue', ids: ['mal:2'], keys: [] }, { title: 'Personal', progress: 1 })
  await link.idle()
  worker.openOfflineList.mockImplementation(async changed => offlineList({ disk, journal, link }, changed))
  const screen = mount(<><View uri="anilist:1" title="Visited"/><Sheet/></>)
  screens.push(screen)
  expect(recentTitles().map(item => item.title)).toEqual(['Visited'])
  await goOffline()
  await vi.waitFor(() => expect(screen.textContent).toBe('Personal'))
  browser.state.account = 'bob'
  await act(async () => { await link.check() })
  expect(browser.state.refused).toBe(1)
  expect(screen.textContent).toBe('Unavailable')
  expect(recentTitles()).toEqual([])
  await act(async () => { window.dispatchEvent(new Event('online')) })
  expect(screen.textContent).toBe('Online')
  await goOffline()
  await vi.waitFor(() => expect(screen.textContent).toBe('Unavailable'))
  expect(recentTitles()).toEqual([])
})
