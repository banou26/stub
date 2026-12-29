import { describe, expect, test, vi } from 'vite-plus/test'

import { ACCOUNT_WAIT_MS, askAccount, readPluginChapters, readPluginPayload, readPluginSources } from '../../../src/worker/plugin-sources'

test('reader answers stay in one source and route segment, and only chapter metadata crosses', () => {
  const entries = [
    { uri: 'book:zero', title: ' Chapter 0 ', number: 0, language: 'EN-us', releaseDate: '2026-07-11', access: 'account', url: 'https://unrelated.test', reader: {} },
    { uri: 'book:en.s-02~half', number: 2.5, access: 'paid' },
    { uri: 'book:special', number: null, title: 'Extra', language: 'not a tag', releaseDate: 'bad' },
    { uri: 'book:zero', title: 'Duplicate' }, { uri: 'other:1' }, { uri: 'book:' }, { uri: 'book:a/b' },
    { uri: 'book:j?x' }, { uri: 'book:a:b' }, { uri: 'book:+b#c' }, { uri: 'book:%2F' }, { uri: 'book:a,b' },
    { uri: 'book:' + 'x'.repeat(513) }, { uri: 'book:bad', number: -1 }, { uri: 'book:bad', number: Infinity },
    { uri: 'book:bad', number: '4' }, { uri: 'book:bad', access: 'unknown' }, undefined,
  ]
  expect(readPluginChapters('book', entries)).toEqual([
    { uri: 'book:zero', number: 0, title: 'Chapter 0', language: 'en', releaseDate: '2026-07-11', access: 'account' },
    { uri: 'book:en.s-02~half', number: 2.5, access: 'paid' },
    { uri: 'book:special', title: 'Extra' },
  ])
  expect(readPluginChapters('book', { entries })).toEqual([])
})

const source = (origin: string, name?: string) => ({
  origin,
  originUrl: `https://${origin}.test`,
  name,
  isApiOnly: false,
  resolvers: { Subscription: {} },
})

const origins = (result: ReturnType<typeof readPluginSources>) =>
  result.sources.map(entry => entry.meta.origin)

describe('readPluginSources', () => {
  test('the single-source shape still works, which is what every existing plugin sends', () => {
    const result = readPluginSources(source('solo', 'Solo'), 'https:x/solo')
    expect(origins(result)).toEqual(['solo'])
    expect(result.sources[0]!.meta.name).toBe('Solo')
    expect(result.rejected).toEqual([])
  })

  test('one package can declare a family of sources, each keeping its own name', () => {
    const result = readPluginSources(
      { sources: [source('altsrc', 'AltSource'), source('extsrc', 'ExtSource')] },
      'https:x/sources'
    )
    expect(origins(result)).toEqual(['altsrc', 'extsrc'])
    expect(result.sources.map(entry => entry.meta.name)).toEqual(['AltSource', 'ExtSource'])
  })

  test('a malformed source costs ONLY itself; its siblings still register', () => {
    const result = readPluginSources(
      { sources: [source('good', 'Good'), source('BAD ORIGIN', 'Bad'), source('alsogood', 'Also')] },
      'https:x/mixed'
    )
    expect(origins(result)).toEqual(['good', 'alsogood'])
    expect(result.rejected).toEqual([{ origin: 'BAD ORIGIN', reason: 'origin must be a short lowercase token' }])
  })

  test('a source with no origin at all is named in the rejection rather than lost', () => {
    const result = readPluginSources({ sources: [source('ok'), { name: 'nameless' }] }, 'https:x/n')
    expect(origins(result)).toEqual(['ok'])
    expect(result.rejected[0]!.origin).toBe('(none)')
  })

  test('a repeated origin keeps the first and rejects only the repeat', () => {
    const result = readPluginSources(
      { sources: [source('dup', 'First'), source('dup', 'Second'), source('other', 'Other')] },
      'https:x/dup'
    )
    expect(origins(result)).toEqual(['dup', 'other'])
    expect(result.sources[0]!.meta.name).toBe('First')
    expect(result.rejected[0]).toMatchObject({ origin: 'dup' })
    expect(result.rejected[0]!.reason).toContain('twice')
  })

  test('every source being bad yields nothing, which the caller turns into a failed connection', () => {
    const result = readPluginSources({ sources: [source('BAD'), source('ALSO BAD')] }, 'https:x/all')
    expect(result.sources).toEqual([])
    expect(result.rejected.length).toBe(2)
  })

  test('an empty sources list falls back to the payload itself rather than registering nothing', () => {
    const result = readPluginSources({ ...source('solo'), sources: [] }, 'https:x/solo')
    expect(origins(result)).toEqual(['solo'])
  })

  test('the resolvers of each source are carried through, not merged', () => {
    const a = source('a1')
    const b = source('b1')
    const result = readPluginSources({ sources: [a, b] }, 'https:x/fam')
    expect(result.sources[0]!.source).toBe(a)
    expect(result.sources[1]!.source).toBe(b)
  })

  test('name defaults to the origin, and is capped so a long one cannot blow up the UI', () => {
    expect(readPluginSources(source('bare'), 'u').sources[0]!.meta.name).toBe('bare')
    const long = readPluginSources({ ...source('x'), name: 'n'.repeat(200) }, 'u')
    expect(long.sources[0]!.meta.name.length).toBe(64)
  })

  test('an icon handed as a data url is kept as it is, and none reads as no icon', () => {
    const icon = 'data:image/png;base64,iVBORw0KGgo='
    const result = readPluginSources({ sources: [{ ...source('extsrc'), icon }, source('filmsrc')] }, 'https:source.test')
    expect(result.sources.map(entry => entry.meta.icon)).toEqual([icon, null])
  })

  test('access is read as declared, and as none when left out, as every older plugin does, or of any other value', () => {
    const access = (value?: unknown) => readPluginSources({ ...source('s'), ...value === undefined ? {} : { access: value } }, 'u').sources[0]!.meta.access
    expect(access('account')).toBe('account')
    expect(access('paid')).toBe('paid')
    expect(access('none')).toBe('none')
    expect(access()).toBe('none')
    for (const value of ['Paid', 'free', true, 1, null, {}]) expect(access(value), JSON.stringify(value)).toBe('none')
  })

  test('supportedUris keeps distinct valid tokens and omits missing or empty lists', () => {
    const plain = readPluginSources(source('s'), 'u').sources[0]!.meta
    expect(plain.supportedUris).toBeUndefined()
    const empty = readPluginSources({ ...source('s'), supportedUris: [] }, 'u').sources[0]!.meta
    expect(empty.supportedUris).toBeUndefined()
    const valid = readPluginSources(
      { ...source('tvsrc'), supportedUris: ['jw', 'tmdb', 'jw', 'BAD TOKEN', 42, ''] },
      'u'
    ).sources[0]!.meta
    expect(valid.supportedUris).toEqual(['jw', 'tmdb'])
  })
})

describe('askAccount', () => {
  test('passes the three answers through', async () => {
    for (const state of ['signed-in', 'signed-out', 'no-plan']) expect(await askAccount(async () => state)).toBe(state)
  })

  test('reads any other value, a rejection and a throw as no answer', async () => {
    for (const value of ['signed in', 'SIGNED-IN', true, undefined, null, { state: 'signed-in' }]) {
      expect(await askAccount(async () => value), JSON.stringify(value)).toBeUndefined()
    }
    expect(await askAccount(() => Promise.reject(new Error('the frame went away')))).toBeUndefined()
    expect(await askAccount(() => { throw new Error('not a promise') })).toBeUndefined()
  })

  test('an answer that never comes is no answer once ACCOUNT_WAIT_MS is out, and not before', async () => {
    vi.useFakeTimers()
    try {
      let settled: unknown = 'waiting'
      void askAccount(() => new Promise(() => {})).then(state => { settled = state })
      await vi.advanceTimersByTimeAsync(ACCOUNT_WAIT_MS - 1)
      expect(settled).toBe('waiting')
      await vi.advanceTimersByTimeAsync(1)
      expect(settled).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })
})

// `stub-source@1` plugins were written against `handles: [Media!]!`, a bare list of the rows a media
// is the same as, and every one of them still sends it: a catalog plugin restates the cluster's
// handles as bare rows. The schema made a handle an edge, `{ node, relation }`, on 2026-09-04 and the
// worker read `handle.node` from then on, so a plugin row's handles were edges with no node.
describe('readPluginPayload', () => {
  const row = (uri: string, extra: Record<string, unknown> = {}) => ({
    uri, origin: uri.slice(0, uri.indexOf(':')), id: uri.slice(uri.indexOf(':') + 1), handles: [], episodes: [], ...extra,
  })

  test('a bare row in handles reads as the SAME_AS edge it always meant', () => {
    const out = readPluginPayload('media', { media: row('extsrc:1', { handles: [row('anilist:2'), row('mal:3')] }) })
    expect(out.media.handles.map((h: any) => [h.relation, h.node.uri])).toEqual([['SAME_AS', 'anilist:2'], ['SAME_AS', 'mal:3']])
  })

  test('an edge passes through untouched, and a bare row inside its node is converted too', () => {
    const inner = row('anilist:2', { handles: [row('kitsu:4')] })
    const out = readPluginPayload('media', { media: row('extsrc:1', { handles: [{ node: inner, relation: 'PART_OF' }] }) })
    expect(out.media.handles[0].relation).toBe('PART_OF')
    expect(out.media.handles[0].node.handles).toEqual([{ node: expect.objectContaining({ uri: 'kitsu:4' }), relation: 'SAME_AS' }])
  })

  test('a row with only origin and id gains its uri, and anything that is neither row nor edge is dropped', () => {
    const out = readPluginPayload('media', { media: row('extsrc:1', { handles: [{ origin: 'anilist', id: '2' }, null, 'junk', { relation: 'SAME_AS' }] }) })
    expect(out.media.handles).toEqual([{ node: expect.objectContaining({ uri: 'anilist:2', origin: 'anilist', id: '2' }), relation: 'SAME_AS' }])
  })

  test('episode handles and every mediaPage node are read the same way, and a null media passes through', () => {
    const page = readPluginPayload('mediaPage', { mediaPage: { nodes: [row('extsrc:1', { handles: [row('anilist:2')] }), row('extsrc:5')] } })
    expect(page.mediaPage.nodes[0].handles[0]).toEqual({ node: expect.objectContaining({ uri: 'anilist:2' }), relation: 'SAME_AS' })
    expect(page.mediaPage.nodes[1].handles).toEqual([])
    const media = readPluginPayload('similarMedia', { similarMedia: row('extsrc:1', { episodes: [{ uri: 'extsrc:1-1', origin: 'extsrc', id: '1-1', mediaUri: 'extsrc:1', handles: [{ uri: 'anilist:2-1', origin: 'anilist', id: '2-1' }] }] }) })
    expect(media.similarMedia.episodes[0].handles).toEqual([{ node: expect.objectContaining({ uri: 'anilist:2-1' }), relation: 'SAME_AS' }])
    expect(readPluginPayload('media', { media: null })).toEqual({ media: null })
  })
})

test('built-in sites are recognized by origin and host regardless of the package address', () => {
  const edition = (origin: string, host: string) => ({ ...source(origin), originUrl: 'https://' + host + '/' })
  const family = { sources: [
    edition('omoi', 'www.omoi.com'), edition('omoi', 'www.azuki.co'),
    edition('stream-plx', 'watch.plex.tv'), edition('plex', 'watch.plex.tv'),
    edition('stream-lin', 'www.linetv.tw'), edition('nfb', 'www.nfb.ca'),
    edition('wikicommons', 'commons.wikimedia.org'), source('another'),
  ] }
  for (const uri of ['https:source.test', 'npm:@example/catalogue']) {
    const result = readPluginSources(family, uri)
    expect(origins(result)).toEqual(['another'])
    expect(result.rejected).toEqual([])
  }
  const distinct = { sources: [source('stream-plx'), edition('alternative', 'watch.plex.tv'), source('another')] }
  expect(origins(readPluginSources(distinct, 'npm:example'))).toEqual(['stream-plx', 'alternative', 'another'])
})
