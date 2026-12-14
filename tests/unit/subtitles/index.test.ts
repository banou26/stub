import { describe, expect, test, vi } from 'vite-plus/test'

import {
  capPluginSubtitles,
  extractAniId,
  extractImdbId,
  extractReleaseName,
  extractSeasonNumber,
  loadSubtitleCandidate,
  searchExternalSubtitles,
} from '../../../src/subtitles'

describe('subtitle metadata extractors', () => {
  test('extracts imdbId from direct uri or nested handles', () => {
    expect(extractImdbId({ uri: 'ag:(imdb:tt0944947,tmdb:1399)' })).toBe('tt0944947')
    expect(extractImdbId({
      uri: 'ag:(tmdb:1399)',
      handles: [{
        relation: 'SAME_AS',
        node: {
          uri: 'tmdb:1399',
          handles: [{ relation: 'SAME_AS', node: { uri: 'imdb:tt0944947', origin: 'imdb', id: 'tt0944947' } }],
        },
      }],
    })).toBe('tt0944947')
  })

  test('extracts aniId preferring anilist then mal then anidb', () => {
    expect(extractAniId({ uri: 'ag:(mal:5114,anilist:5114)' })).toEqual({ providerId: 'anilist', id: '5114' })
    expect(extractAniId({
      uri: 'ag:(cr:G1)',
      handles: [{ relation: 'SAME_AS', node: { origin: 'mal', id: '21' } }],
    })).toEqual({ providerId: 'mal', id: '21' })
  })

  test('extracts season number matching the active media uri', () => {
    expect(extractSeasonNumber({
      uri: 'ag:(tmdb:1399-3)',
      seasons: [
        { number: 1, uri: 'ag:(tmdb:1399-1)' },
        { number: 3, uri: 'tmdb:1399-3' },
      ],
    })).toBe(3)
    expect(extractSeasonNumber({ uri: 'ag:(anilist:1)', seasons: [] })).toBe(1)
  })

  test('extracts release name from handle shortDescription, handle title, or episode title', () => {
    expect(extractReleaseName({ shortDescriptions: [{ shortDescription: 'Show.1080p.WEB' }] }, { titles: [{ title: 'Ep 1' }] })).toBe('Show.1080p.WEB')
    expect(extractReleaseName({ titles: [{ title: 'Movie.2024.Remux' }] }, { titles: [{ title: 'Ep 1' }] })).toBe('Movie.2024.Remux')
    expect(extractReleaseName(undefined, { titles: [{ title: 'Episode 1' }] })).toBe('Episode 1')
  })
})

describe('external plugin subtitles', () => {
  test('without a plugin, search sends neither title nor release information anywhere', async () => {
    const fetch = vi.fn()
    const result = await searchExternalSubtitles({
      fetch, aniId: { providerId: 'anilist', id: '154587' }, isAnime: true,
      title: 'Show', releaseName: 'Show.S01E03', query: 'Japanese',
    })
    expect(result.candidates).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })

  test('search maps anime IDs for the plugin, ranks its results and only fetches subtitles on demand', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.startsWith('https://api.ani.zip/mappings?anilist_id=154587')) {
        return Response.json({ mappings: { imdb_id: 'tt21209876' }, episodes: {} })
      }
      if (url === 'https://subs.example/zh.ass') {
        // GB18030 "中文"
        return new Response(new Uint8Array([0xd6, 0xd0, 0xce, 0xc4]))
      }
      return new Response('', { status: 404 })
    })
    const base = { source: 'plugin' as const, sourceName: 'Subs', pluginOrigin: 'subs', format: 'ass' as const }
    const english = { ...base, id: 'plugin:subs:en', label: 'English', language: 'en', remoteTrackId: 'en', content: 'Text' }
    const chinese = { ...base, id: 'plugin:subs:zh', label: 'Chinese', language: 'zh-Hans', remoteTrackId: 'zh', url: 'https://subs.example/zh.ass' }
    const findPluginSubtitles = vi.fn(async () => [english, chinese, english])
    const result = await searchExternalSubtitles({
      fetch, findPluginSubtitles, aniId: { providerId: 'anilist', id: '154587' }, isAnime: true,
      season: 1, episode: 3, title: 'Show', preferredLanguages: ['zh-Hans'], query: '  release  ',
    })
    expect(findPluginSubtitles).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      imdbId: 'tt21209876', title: 'Show', season: 1, episode: 3, query: 'release',
    }))
    expect(result.candidates).toEqual([chinese, english])
    expect(await result.load(english)).toBe('Text')
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await result.load(chinese)).toBe('中文')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  test('auto-populates up to 2 tracks per language per plugin while searchExternalSubtitles returns uncapped results with custom query', async () => {
    const loadPluginSubtitle = vi.fn(async (_origin: string, trackId: string) => `plugin-text:${trackId}`)
    const pluginTracks = Array.from({ length: 4 }, (_, idx) => ({
      id: `plugin:p1:t${idx}`,
      language: 'en',
      label: `English (Plugin #${idx + 1})`,
      format: 'srt' as const,
      source: 'plugin' as const,
      sourceName: 'PluginOne',
      pluginOrigin: 'p1',
      remoteTrackId: `t${idx}`,
    }))

    const findPluginSubtitles = vi.fn(async (ctx: { query?: string }) =>
      ctx.query ? pluginTracks.slice(0, 3) : pluginTracks,
    )

    expect(capPluginSubtitles(pluginTracks, ['en']).map(t => t.id)).toEqual(['plugin:p1:t0', 'plugin:p1:t1'])

    const searched = await searchExternalSubtitles({
      fetch: async () => new Response('', { status: 404 }),
      mediaUri: 'ag:(imdb:tt1)',
      episodeUri: 'ag:(imdb:tt1)',
      film: true,
      title: 'Movie',
      query: 'Remux',
      preferredLanguages: ['en'],
      locale: 'en',
      findPluginSubtitles,
      loadPluginSubtitle,
    })

    expect(searched.candidates.map(c => c.id)).toEqual(['plugin:p1:t0', 'plugin:p1:t1', 'plugin:p1:t2'])
    expect(await searched.load(searched.candidates[2]!)).toBe('plugin-text:t2')
    expect(loadPluginSubtitle).toHaveBeenCalledWith('p1', 't2')
  })

  test('loads URL-only plugin candidates via fetch without invoking loadPluginSubtitle, and uses loader when hasLoader is set', async () => {
    const loadPluginSubtitle = vi.fn(async (_origin: string, trackId: string) => `loader:${trackId}`)
    const mockFetch = vi.fn(async (url: string) => new Response(`fetched:${url}`, { status: 200 }))

    const urlOnly = await loadSubtitleCandidate({
      id: 'plugin:urlp:u1',
      language: 'en',
      label: 'English URL',
      format: 'srt',
      url: 'https://subs.example/en.srt',
      source: 'plugin',
      sourceName: 'UrlPlugin',
      pluginOrigin: 'urlp',
      remoteTrackId: 'u1',
    }, { fetch: mockFetch, loadPluginSubtitle })
    expect(urlOnly).toBe('fetched:https://subs.example/en.srt')
    expect(loadPluginSubtitle).not.toHaveBeenCalled()

    const withLoader = {
      id: 'plugin:loaderp:l1',
      language: 'en',
      label: 'English Loader',
      format: 'srt' as const,
      url: 'https://subs.example/ignored.srt',
      hasLoader: true as const,
      source: 'plugin' as const,
      sourceName: 'LoaderPlugin',
      pluginOrigin: 'loaderp',
      remoteTrackId: 'l1',
    }
    expect(await loadSubtitleCandidate(withLoader, { fetch: mockFetch, loadPluginSubtitle })).toBe('loader:l1')
    expect(loadPluginSubtitle).toHaveBeenCalledExactlyOnceWith('loaderp', 'l1')
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  test('rejects remote subtitle downloads exceeding 5 MiB by Content-Length or streamed body bytes', async () => {
    const cancelByHeader = vi.fn(async () => {})
    const oversizedHeaderResponse = {
      ok: true,
      status: 200,
      headers: new Headers({ 'content-length': String(5 * 1024 * 1024 + 1) }),
      body: { cancel: cancelByHeader },
      arrayBuffer: async () => new ArrayBuffer(0),
    } as unknown as Response

    await expect(loadSubtitleCandidate({
      id: 'plugin:subs:header',
      pluginOrigin: 'subs',
      remoteTrackId: 'header',
      language: 'en',
      label: 'Huge Header',
      format: 'srt',
      url: 'https://subs.example/huge-header.srt',
      source: 'plugin',
      sourceName: 'Subs',
    }, { fetch: async () => oversizedHeaderResponse })).rejects.toThrow(/5 MiB|size|limit|large/i)
    expect(cancelByHeader).toHaveBeenCalledTimes(1)

    let pulls = 0
    const streamed = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++
        controller.enqueue(new Uint8Array(1024 * 1024))
        if (pulls >= 10) controller.close()
      },
    })
    await expect(loadSubtitleCandidate({
      id: 'plugin:subs:stream',
      pluginOrigin: 'subs',
      remoteTrackId: 'stream',
      language: 'en',
      label: 'Huge Stream',
      format: 'srt',
      url: 'https://subs.example/huge-stream.srt',
      source: 'plugin',
      sourceName: 'Subs',
    }, { fetch: async () => new Response(streamed, { status: 200 }) })).rejects.toThrow(/5 MiB|size|limit|large/i)
    expect(pulls).toBeLessThan(10)
  })
})
