// FIRST: ../../components/dom installs the document @emotion/react / preact hooks environment
import { mount, unmount } from '../../components/dom'

import type { WatchExternalSubtitles } from '../../../../src/router/watch/external-subtitles'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'

const mocks = vi.hoisted(() => ({
  relayFetch: vi.fn<(input: string) => Promise<Response>>(),
  directFetch: vi.fn<(input: string) => Promise<Response>>(),
  findRemoteSubtitles: vi.fn(),
  loadRemoteSubtitle: vi.fn<(origin: string, trackId: string) => Promise<string>>(),
  statuses: [] as { uri: string, state: 'connecting' | 'connected' | 'error', sources?: { origin: string, name: string, hasSubtitles?: true, subtitlesOnly?: true, hasSubtitlePicker?: true }[] }[],
  listeners: new Set<() => void>(),
  disabled: [] as string[],
}))

vi.mock('../../../../src/utils/fetch', () => ({ fetch: mocks.relayFetch }))
vi.mock('../../../../src/worker/browser-fetch', () => ({ browserFetch: mocks.directFetch }))
vi.mock('../../../../src/worker', () => ({
  findRemoteSubtitles: mocks.findRemoteSubtitles,
  loadRemoteSubtitle: mocks.loadRemoteSubtitle,
}))
vi.mock('../../../../src/plugins', () => ({
  pluginStatuses: () => mocks.statuses,
  onPluginsChange: (listener: () => void) => {
    mocks.listeners.add(listener)
    return () => { mocks.listeners.delete(listener) }
  },
}))
vi.mock('../../../../src/sources/disabled-sources', () => ({
  readDisabledSources: () => mocks.disabled,
  watchDisabledSources: () => () => {},
}))
vi.mock('../../../../src/viewer-languages', () => ({
  viewerLanguages: () => ({ language: 'en', audio: 'en', subtitles: 'en' }),
}))

const { useExternalSubtitles } = await import('../../../../src/router/watch/external-subtitles')

const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
})

beforeEach(() => {
  mocks.relayFetch.mockReset()
  mocks.directFetch.mockReset()
  mocks.findRemoteSubtitles.mockReset()
  mocks.loadRemoteSubtitle.mockReset()
  mocks.statuses = []
  mocks.disabled = []
  mocks.listeners.clear()

  mocks.relayFetch.mockImplementation(async () => new Response('', { status: 404 }))
  mocks.directFetch.mockImplementation(async () => new Response('', { status: 404 }))
  mocks.findRemoteSubtitles.mockResolvedValue([])
})

describe('useExternalSubtitles', () => {
  test('without an enabled subtitle plugin, opening and searching an anime asks no external service', async () => {
    mocks.disabled = ['disabled']
    mocks.statuses = [
      { uri: 'npm:video', state: 'connected', sources: [{ origin: 'video', name: 'Video' }] },
      { uri: 'npm:loading', state: 'connecting', sources: [{ origin: 'loading', name: 'Loading', hasSubtitles: true }] },
      { uri: 'npm:disabled', state: 'connected', sources: [{ origin: 'disabled', name: 'Disabled', hasSubtitles: true }] },
    ]
    let current!: WatchExternalSubtitles
    const Harness = () => {
      current = useExternalSubtitles({
        enabled: true, film: false, locale: 'en',
        mediaUri: 'ag:(anilist:154587)', episodeUri: 'ag:(anilist:154587-1)',
        media: { uri: 'ag:(anilist:154587)', titles: [{ title: 'Show' }], categories: ['ANIME'] },
        episode: { episodeNumber: 1 },
      })
      return null
    }
    hosts.push(mount(<Harness/>))
    expect(current.canBrowse).toBe(false)
    expect(await current.search('English')).toEqual([])
    expect(mocks.directFetch).not.toHaveBeenCalled()
    expect(mocks.relayFetch).not.toHaveBeenCalled()
    expect(mocks.findRemoteSubtitles).not.toHaveBeenCalled()
    expect(current.bundle).toBeUndefined()
  })

  test('preserves picked subtitles across source switches and searches only connected subtitle plugins', async () => {
    let current!: WatchExternalSubtitles
    const Harness = ({ sourceUri }: { sourceUri: string }) => {
      current = useExternalSubtitles({
        enabled: true,
        mediaUri: 'ag:(imdb:tt1234567)',
        episodeUri: 'ag:(imdb:tt1234567-1)',
        media: { uri: 'ag:(imdb:tt1234567)', titles: [{ title: 'Show' }] },
        episode: { episodeNumber: 1, titles: [{ title: 'Ep 1' }] },
        selected: { uri: sourceUri, origin: sourceUri.split(':')[0]!, shortDescriptions: [{ shortDescription: 'Release One' }] },
        film: false,
        locale: 'en',
      })
      return null
    }

    const picker = {
      uri: 'npm:@spec/picked', state: 'connected' as const,
      sources: [{ origin: 'picked', name: 'Picked', hasSubtitlePicker: true as const }],
    }
    mocks.statuses = [picker]
    const host = mount(<Harness sourceUri="cr:GX1" />)
    hosts.push(host)

    expect(current.bundle).toBeUndefined()
    expect(mocks.directFetch).not.toHaveBeenCalled()
    expect(mocks.findRemoteSubtitles).not.toHaveBeenCalled()

    expect(current.canBrowse).toBe(true)
    expect(await current.search('English')).toEqual([])
    expect(mocks.findRemoteSubtitles).not.toHaveBeenCalled()

    // Viewer picks a custom subtitle; switching video source within the same episode keeps it and refetches nothing
    act(() => {
      current.pickSubtitle({
        id: 'picked:1',
        language: 'ja',
        label: 'Japanese (Picked)',
        format: 'srt',
        content: 'picked-content',
        source: 'plugin',
        sourceName: 'Picked',
        pluginOrigin: 'picked',
        remoteTrackId: 'one',
      })
    })
    await vi.waitFor(() => expect(current.selectRequest?.id).toBe('picked:1'))

    const prevRelayCalls = mocks.relayFetch.mock.calls.length
    act(() => { render(<Harness sourceUri="extsrc:a" />, host) })
    await act(async () => { await Promise.resolve() })
    expect(mocks.directFetch).not.toHaveBeenCalled()
    expect(mocks.relayFetch).toHaveBeenCalledTimes(prevRelayCalls)
    expect(current.selectRequest?.id).toBe('picked:1')
    expect(current.bundle?.tracks.some(t => t.id === 'picked:1')).toBe(true)

    // Asynchronous connection of a searchable subtitlesOnly plugin queries plugins alone and merges tracks cleanly
    mocks.findRemoteSubtitles.mockResolvedValue([{
      id: 'plugin:subsonly:p1',
      language: 'en',
      label: 'English (SubsOnly)',
      format: 'srt',
      content: 'subsonly-content',
      source: 'plugin',
      sourceName: 'SubsOnly',
      pluginOrigin: 'subsonly',
      remoteTrackId: 'p1',
    }])
    act(() => {
      mocks.statuses = [picker, {
        uri: 'npm:@spec/subsonly',
        state: 'connected',
        sources: [{ origin: 'subsonly', name: 'SubsOnly', subtitlesOnly: true, hasSubtitles: true }],
      }]
      for (const listener of mocks.listeners) listener()
    })

    await vi.waitFor(() => expect(current.bundle?.tracks.some(t => t.id === 'plugin:subsonly:p1')).toBe(true))
    expect(mocks.directFetch).not.toHaveBeenCalled()
    expect(mocks.findRemoteSubtitles).toHaveBeenCalledTimes(1)
    expect(current.bundle?.tracks.map(t => t.id)).toEqual(['plugin:subsonly:p1', 'picked:1'])
    expect(await current.bundle!.load('picked:1')).toBe('picked-content')

    const search = await current.search('remux')
    expect(search.map(c => c.id)).toEqual(['plugin:subsonly:p1'])
    expect(mocks.findRemoteSubtitles).toHaveBeenLastCalledWith(expect.objectContaining({
      query: 'remux', imdbId: 'tt1234567', releaseName: 'Release One',
    }))
    expect(mocks.directFetch).not.toHaveBeenCalled()
    expect(mocks.relayFetch).not.toHaveBeenCalled()
  })

  test.each(['episode', 'release'])('the next %s drops previous search results and pending loads even with the same track id', async change => {
    mocks.statuses = [{ uri: 'npm:subs', state: 'connected', sources: [{ origin: 'subs', name: 'Subs', hasSubtitles: true }] }]
    const track = { id: 'shared', language: 'en', label: 'English', format: 'srt' as const, source: 'plugin' as const, sourceName: 'Subs', pluginOrigin: 'subs', remoteTrackId: 'same' }
    const second = Promise.withResolvers<typeof track[]>()
    const firstLoad = Promise.withResolvers<string>()
    mocks.findRemoteSubtitles.mockResolvedValueOnce([track]).mockReturnValueOnce(second.promise)
    mocks.loadRemoteSubtitle.mockReturnValueOnce(firstLoad.promise).mockResolvedValue('second')
    let current!: WatchExternalSubtitles
    const seen: string[] = []
    const Harness = ({ file }: { file: string }) => {
      current = useExternalSubtitles({
        enabled: true, episodeUri: change === 'episode' ? file : 'same', film: false, locale: 'en',
        selected: { uri: 'video:' + file },
      })
      if (file === 'two' && current.bundle?.tracks.some(t => t.id === 'shared')) seen.push(file)
      return null
    }
    const host = mount(<Harness file="one"/>)
    hosts.push(host)
    await vi.waitFor(() => expect(current.bundle).toBeDefined())
    const pending = current.bundle!.load('shared')
    act(() => { current.pickSubtitle({ ...track, id: 'picked' }) })
    act(() => { render(<Harness file="two"/>, host) })
    expect(seen).toEqual([])
    expect(current.selectRequest?.id).toBe(change === 'episode' ? undefined : 'picked')
    expect(current.bundle?.tracks.map(t => t.id)).toEqual(change === 'episode' ? undefined : ['picked'])
    await act(async () => { second.resolve([track]) })
    await vi.waitFor(() => expect(current.bundle?.tracks.some(t => t.id === 'shared')).toBe(true))
    expect(await current.bundle!.load('shared')).toBe('second')
    firstLoad.reject(new Error('previous episode'))
    await expect(pending).rejects.toThrow()
    expect(await current.bundle!.load('shared')).toBe('second')
    expect(mocks.loadRemoteSubtitle).toHaveBeenCalledTimes(2)
  })

  test('defers anime plugin auto-search until AniZip resolves imdbId so plugins are queried once, not twice', async () => {
    let finishAnizip!: (res: Response) => void
    mocks.directFetch.mockImplementation(url => {
      if (url.startsWith('https://api.ani.zip/mappings?anilist_id=154587')) {
        return new Promise<Response>(resolve => { finishAnizip = resolve })
      }
      return Promise.resolve(new Response('', { status: 404 }))
    })
    mocks.statuses = [{
      uri: 'npm:@spec/subsonly',
      state: 'connected',
      sources: [{ origin: 'subsonly', name: 'SubsOnly', subtitlesOnly: true, hasSubtitles: true }],
    }]

    let current!: WatchExternalSubtitles
    const AnimeHarness = () => {
      current = useExternalSubtitles({
        enabled: true,
        mediaUri: 'ag:(anilist:154587)',
        episodeUri: 'ag:(anilist:154587-1)',
        media: { uri: 'ag:(anilist:154587)', categories: ['ANIME'], titles: [{ title: 'Frieren' }] },
        episode: { episodeNumber: 1, titles: [{ title: 'Ep 1' }] },
        selected: { uri: 'cr:GX1', origin: 'cr', shortDescriptions: [{ shortDescription: 'Frieren.S01E01' }] },
        film: false,
        locale: 'en',
      })
      return null
    }
    const host = mount(<AnimeHarness />)
    hosts.push(host)

    await act(async () => { await Promise.resolve() })
    expect(mocks.findRemoteSubtitles).toHaveBeenCalledTimes(0)

    finishAnizip(Response.json({ mappings: { imdb_id: 'tt21209876' }, episodes: {} }))
    await vi.waitFor(() => expect(mocks.findRemoteSubtitles).toHaveBeenCalledTimes(1))
    expect(mocks.findRemoteSubtitles.mock.calls[0]![0]).toMatchObject({ imdbId: 'tt21209876' })
    expect(current.context.imdbId).toBe('tt21209876')
  })

  test('keeps search IMDb across pickSubtitle on the same episode and ignores results from previous episodes', async () => {
    let finishAnizip!: (res: Response) => void
    const searchAnizipResolvers: Array<(res: Response) => void> = []
    let holdSearch = false
    let autoLookupCalls = 0
    let heldInitial154587 = false
    mocks.directFetch.mockImplementation(url => {
      if (url.startsWith('https://api.ani.zip/mappings?anilist_id=154587')) {
        if (!heldInitial154587) {
          heldInitial154587 = true
          return new Promise<Response>(resolve => { finishAnizip = resolve })
        }
        return Promise.resolve(new Response('', { status: 404 }))
      }
      if (url.startsWith('https://api.ani.zip/mappings?anilist_id=222222')) {
        if (holdSearch) {
          return new Promise<Response>(resolve => { searchAnizipResolvers.push(resolve) })
        }
        autoLookupCalls += 1
        return Promise.resolve(new Response('', { status: 404 }))
      }
      return Promise.resolve(new Response('', { status: 404 }))
    })
    mocks.statuses = [{
      uri: 'npm:@spec/subsonly',
      state: 'connected',
      sources: [{ origin: 'subsonly', name: 'SubsOnly', subtitlesOnly: true, hasSubtitles: true }],
    }]

    let current!: WatchExternalSubtitles
    const AnimeHarness = ({ mediaId, epUri }: { mediaId: string, epUri: string }) => {
      current = useExternalSubtitles({
        enabled: true,
        mediaUri: `ag:(anilist:${mediaId})`,
        episodeUri: epUri,
        media: { uri: `ag:(anilist:${mediaId})`, categories: ['ANIME'], titles: [{ title: 'Show' }] },
        episode: { episodeNumber: 1, titles: [{ title: 'Ep 1' }] },
        selected: { uri: 'cr:GX1', origin: 'cr', shortDescriptions: [{ shortDescription: 'Show.S01E01' }] },
        film: false,
        locale: 'en',
      })
      return null
    }
    const host = mount(<AnimeHarness mediaId="154587" epUri="ag:(anilist:154587-1)" />)
    hosts.push(host)

    await act(async () => { await Promise.resolve() })
    expect(mocks.findRemoteSubtitles).toHaveBeenCalledTimes(0)

    finishAnizip(Response.json({ mappings: { imdb_id: 'tt21209876' }, episodes: {} }))
    await vi.waitFor(() => expect(mocks.findRemoteSubtitles).toHaveBeenCalledTimes(1))
    expect(current.context.imdbId).toBe('tt21209876')

    // Switch to a second episode whose AniZip failed during automatic lookup, then trigger search() which resolves IMDb while pickSubtitle increments seqRef.
    act(() => { render(<AnimeHarness mediaId="222222" epUri="ag:(anilist:222222-1)" />, host) })
    await vi.waitFor(() => expect(autoLookupCalls).toBe(1))

    holdSearch = true
    let searching!: Promise<unknown>
    act(() => { searching = current.search('') })
    act(() => {
      current.pickSubtitle({
        id: 'picked:same-ep',
        language: 'en',
        label: 'Picked',
        format: 'srt',
        content: '1',
        source: 'plugin',
        sourceName: 'Picked',
        pluginOrigin: 'picked',
        remoteTrackId: 'one',
      })
    })
    await vi.waitFor(() => expect(searchAnizipResolvers.length).toBeGreaterThan(0))
    holdSearch = false
    searchAnizipResolvers.shift()!(Response.json({ mappings: { imdb_id: 'tt9998887' }, episodes: {} }))
    await searching
    await vi.waitFor(() => expect(current.context.imdbId).toBe('tt9998887'))

    // Switching episodeUri while an earlier search() IMDb lookup is in flight must drop the stale resolution.
    let staleSearch!: Promise<unknown>
    act(() => { render(<AnimeHarness mediaId="222222" epUri="ag:(anilist:222222-2)" />, host) })
    await vi.waitFor(() => expect(autoLookupCalls).toBe(2))
    holdSearch = true
    act(() => { staleSearch = current.search('again') })
    await vi.waitFor(() => expect(searchAnizipResolvers.length).toBeGreaterThan(0))
    holdSearch = false
    act(() => { render(<AnimeHarness mediaId="222222" epUri="ag:(anilist:222222-3)" />, host) })
    await vi.waitFor(() => expect(autoLookupCalls).toBe(3))
    searchAnizipResolvers.shift()!(Response.json({ mappings: { imdb_id: 'tt0000111' }, episodes: {} }))
    await staleSearch
    expect(current.context.imdbId).toBeUndefined()
  })
})
