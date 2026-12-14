import { mount, unmount, withIntl } from '../components/dom'
import { memoryStorage } from '../party/fake-room'

import type { DetailsMedia } from '../../../src/router/home/media-details'
import type { PluginStatus } from '../../../src/plugins'

import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

const plugins = vi.hoisted(() => ({
  list: [] as PluginStatus[],
  pick: vi.fn<() => Promise<void>>(),
  player: vi.fn<(origin: string) => Promise<{ pluginUri: string } | null>>(),
}))
vi.mock('@fkn/lib', () => ({ isExtensionExposed: () => false }))
vi.mock('lucide-react', () => ({ LoaderCircle: () => null }))
vi.mock('../../../src/plugins', () => ({
  addPlugins: plugins.pick,
  pluginStatuses: () => plugins.list,
  onPluginsChange: () => () => {},
}))
vi.mock('../../../src/worker', () => ({ remotePlayer: plugins.player }))

const { BrowseSources } = await import('../../../src/router/home/browse-sources')
const { siteStatuses } = await import('../../../src/tracking/site-status')
const { pluginAccounts } = await import('../../../src/plugin-accounts')
const { setSourceEnabled } = await import('../../../src/sources/disabled-sources')

const hosts: HTMLElement[] = []
beforeEach(() => { vi.stubGlobal('localStorage', memoryStorage()) })
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  plugins.list = []
  plugins.pick.mockReset()
  plugins.player.mockReset()
  pluginAccounts.record('spec', undefined)
  vi.unstubAllGlobals()
})

const episode = (origin: string, relation = 'SAME_AS', releaseDate?: string) => ({
  episodeNumber: 1,
  releaseDate,
  handles: [{ relation, node: { origin, url: origin === 'cr' ? 'https://www.crunchyroll.com/watch/GX1' : 'spec:1' } }],
})

const open = (episodes: ReturnType<typeof episode>[], type = 'TV', startDate = '2025-01-01') => {
  const media = { type, startDate, episodes } as unknown as DetailsMedia
  const host = mount(withIntl(<BrowseSources media={media}/>))
  hosts.push(host)
  return host
}
const button = (host: HTMLElement) => host.querySelector('button')

test('no episode or only a catalogue offers the picker, even with other subscriptions', () => {
  siteStatuses.record('crunchyroll', 'signed-in')
  expect(button(open([]))?.textContent).toBe('Browse sources')
  expect(button(open([], 'MOVIE'))?.textContent).toBe('Browse sources')
  expect(button(open([episode('anilist')]))?.textContent).toBe('Browse sources')
  expect(button(open([episode('cr', 'PART_OF')]))?.textContent).toBe('Browse sources')
  expect(button(open([], 'MOVIE', '2999-01-01'))).toBeNull()
  expect(button(open([episode('cr', 'SAME_AS', '2999-01-01')]))).toBeNull()
  expect(plugins.pick).not.toHaveBeenCalled()
})

test('a tracker login does not count as a streaming login, and a matching login or sign-out updates the preview', () => {
  siteStatuses.record('anilist', 'signed-in')
  const host = open([episode('cr')], 'MOVIE')
  expect(button(host)?.textContent).toBe('Browse sources')
  act(() => siteStatuses.record('crunchyroll', 'signed-in'))
  expect(button(host)).toBeNull()
  act(() => siteStatuses.recordSignOut('crunchyroll'))
  expect(button(host)?.textContent).toBe('Browse sources')
})

test('only a connected plugin player with a matching available release takes away the action', async () => {
  const uri = 'npm:spec'
  plugins.list = [{ uri, state: 'connected', sources: [{ origin: 'spec', name: 'Spec', access: 'paid' }] }]
  pluginAccounts.record('spec', 'no-plan')
  expect(button(open([episode('spec')]))).not.toBeNull()
  expect(plugins.player).not.toHaveBeenCalled()
  pluginAccounts.record('spec', 'signed-in')
  plugins.player.mockResolvedValue(null)
  const metadata = open([episode('spec')])
  await act(() => new Promise(resolve => setTimeout(resolve, 0)))
  expect(button(metadata)).not.toBeNull()
  plugins.player.mockResolvedValue({ pluginUri: uri })
  const available = open([episode('spec')])
  await act(() => new Promise(resolve => setTimeout(resolve, 0)))
  expect(button(available)).toBeNull()
  act(() => setSourceEnabled('spec', false))
  expect(button(available)).not.toBeNull()
})

test('an added player needing no account counts only for titles it can play', async () => {
  const uri = 'npm:spec'
  plugins.list = [{ uri, state: 'connected', sources: [
    { origin: 'spec', name: 'Spec', access: 'none' },
    { origin: 'subs', name: 'Captions', subtitlesOnly: true },
  ] }]
  plugins.player.mockResolvedValue({ pluginUri: uri })
  const available = open([episode('spec')])
  const noMatch = open([episode('subs')])
  await act(() => new Promise(resolve => setTimeout(resolve, 0)))
  expect(plugins.player.mock.calls).toEqual([['spec']])
  expect(button(available)).toBeNull()
  expect(button(noMatch)).not.toBeNull()
})

test('Browse sources opens the shared picker on click only, prevents concurrent requests and lets the viewer retry', async () => {
  const host = open([])
  const pick = Promise.withResolvers<void>()
  plugins.pick.mockReturnValueOnce(pick.promise).mockResolvedValue(undefined)
  expect(plugins.pick).not.toHaveBeenCalled()
  act(() => button(host)!.click())
  expect(button(host)!.disabled).toBe(true)
  act(() => button(host)!.click())
  expect(plugins.pick).toHaveBeenCalledTimes(1)
  await act(async () => { pick.reject(new Error('busy')) })
  expect(button(host)!.disabled).toBe(false)
  expect(host.querySelector('[role="status"]')?.textContent).toBe('Could not complete action.')
  await act(async () => { button(host)!.click() })
  expect(plugins.pick).toHaveBeenCalledTimes(2)
  expect(host.querySelector('[role="status"]')).toBeNull()
})
