import { mount, unmount } from '../components/dom'

import type { PluginChapter } from '../../../src/plugin-sdk'
import type { PluginStatus } from '../../../src/plugins'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vite-plus/test'

const state = vi.hoisted(() => ({
  plugins: [] as PluginStatus[],
  disabled: [] as string[],
  list: vi.fn<(plugin: string, origin: string, book: string) => Promise<PluginChapter[]>>(),
}))
vi.mock('../../../src/worker', () => ({ fetchRemoteChapters: state.list }))
vi.mock('../../../src/utils/use-plugin-statuses', () => ({ usePluginStatuses: () => state.plugins }))
vi.mock('../../../src/utils/use-setting', () => ({ useSetting: () => state.disabled }))
const { usePluginChapters } = await import('../../../src/router/home/plugin-chapters')

const active: PluginStatus = {
  uri: 'npm:reader', state: 'connected',
  sources: [
    { origin: 'video', name: 'Video' },
    { origin: 'pages', name: 'Pages', hasReader: true, icon: 'https://example.org/ignored' },
    { origin: 'reader', name: 'Reader', hasReader: true },
  ],
}

let result: ReturnType<typeof usePluginChapters>
const Read = ({ uri }: { uri?: string }) => {
  result = usePluginChapters(uri)
  return null
}
let host: HTMLElement | undefined
const show = (uri?: string) => {
  if (!host) host = mount(<Read uri={uri}/>)
  else act(() => render(<Read uri={uri}/>, host!))
}
const settled = () => act(async () => { await Promise.resolve() })
afterEach(() => {
  if (host) unmount(host)
  host = undefined
  state.list.mockReset()
  state.plugins = []
  state.disabled = []
})

test('a slow reader does not hold a sibling back or reorder it, and a stale response cannot reopen a disabled reader', async () => {
  const slow = Promise.withResolvers<PluginChapter[]>()
  state.list.mockReturnValueOnce(slow.promise).mockResolvedValue([{ uri: 'reader:4' }])
  state.plugins = [active]
  show()
  expect(state.list).not.toHaveBeenCalled()
  show('ag:(anilist:1)')
  await settled()
  expect(state.list.mock.calls).toEqual([['npm:reader', 'pages', 'ag:(anilist:1)'], ['npm:reader', 'reader', 'ag:(anilist:1)']])
  expect(result.loading).toBe(true)
  expect(result.lists).toMatchObject([{ reader: { name: 'Reader' } }])
  await act(async () => slow.resolve([{ uri: 'pages:7' }]))
  expect(result.loading).toBe(false)
  expect(result.lists.map(list => list.reader.origin)).toEqual(['pages', 'reader'])
  expect(result.lists[0]!.reader.icon).toBeUndefined()

  const stale = Promise.withResolvers<PluginChapter[]>()
  state.list.mockReturnValueOnce(stale.promise)
  show('ag:(anilist:2)')
  expect(result.lists).toEqual([])
  state.disabled = ['pages']
  show('ag:(anilist:2)')
  await settled()
  await act(async () => stale.resolve([{ uri: 'pages:late' }]))
  expect(result.lists).toMatchObject([{ reader: { origin: 'reader', bookUri: 'ag:(anilist:2)' } }])
  expect(result.loading).toBe(false)
  state.plugins = []
  show('ag:(anilist:2)')
  expect(result.lists).toEqual([])
})

test('a disconnected catalogue cannot populate another book or a newly attached package', async () => {
  const earlier = Promise.withResolvers<PluginChapter[]>()
  state.list.mockReturnValueOnce(earlier.promise).mockRejectedValue(new Error('missing'))
  state.plugins = [active]
  show('ag:(anilist:9)')
  state.plugins = [{ uri: active.uri, state: 'connecting' }]
  show('ag:(anilist:1)')
  expect(result.connecting).toBe(true)
  state.plugins = [active]
  show('ag:(anilist:1)')
  await settled()
  await act(async () => earlier.resolve([{ uri: 'pages:late' }]))
  expect(result.loading).toBe(false)
  expect(result.lists).toHaveLength(2)
  expect(result.lists.every(list => list.reader.bookUri === 'ag:(anilist:1)' && list.chapters.length === 0)).toBe(true)
})
