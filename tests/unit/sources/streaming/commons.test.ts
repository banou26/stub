import { expect, test, vi } from 'vite-plus/test'

import { publicMovie } from '../../../../src/sources/streaming/extractor'
import { resolveVideo } from '../../../../src/sources/streaming/resolve'
import { playerUrl } from '../../../../src/sources/playable'

const filename = 'Big Buck Bunny 4K.webm'
const file = 'Big_Buck_Bunny_4K.webm'
const host = 'https://upload.wikimedia.org/wikipedia/commons'
const source = `${host}/c/c0/${file}`
const rendition = (height: number) => ({
  src: `${host}/transcoded/c/c0/${file}/${file}.${height}p.vp9.webm`, height, type: 'video/webm; codecs="vp9, opus"',
})
const credits = {
  Artist: { value: '<b>Blender</b> Foundation' }, LicenseShortName: { value: 'CC BY 3.0' },
  License: { value: 'cc-by-3.0' }, Restrictions: { value: '' }, ObjectName: { value: 'Big Buck Bunny' },
}
const video = {
  duration: 634.553, width: 4000, height: 2250, url: source, mime: 'video/webm',
  derivatives: [rendition(240), rendition(1080), rendition(480), { ...rendition(720), type: 'video/quicktime' }],
  extmetadata: credits,
}
const claim = (name: string, id: string, rank = 'normal') => ({
  rank, mainsnak: { datavalue: { value: name } }, qualifiers: { P3831: [{ datavalue: { value: { id } } }] },
})
const full = claim(filename, 'Q89347362')
const trailer = claim('Preview.webm', 'Q622550')
const page = (info: unknown) => ({ query: { pages: [{ title: 'File:' + filename, pageid: 40108642, videoinfo: [info] }] } })
const fixture = (claims = [trailer, full], info: unknown = video) => {
  const direct = vi.fn(async (url: string) => {
    if (new URL(url).hostname === 'www.wikidata.org') return Response.json({ claims: { P10: claims } })
    return Response.json(page(info))
  })
  return direct
}
const read = (fetch: ReturnType<typeof fixture>, uri: string) => publicMovie('wikicommons', uri, { fetch: input => fetch(input instanceof Request ? input.url : input.toString()), language: 'en' })
const uri = 'wikicommons:tt1254207.40108642'
const credit = 'https://commons.wikimedia.org/wiki/File:' + file

test('Commons matches a precise film identity, and a cold address for that film still works', async () => {
  const fetch = fixture()
  for (const address of ['ag:(omdb:tt1375666)', 'ag:(tmdb:10378)', 'tmdb:10378-s1', 'jw:123-456',
    'ag:(tmdb:movie-653,imdb:tt1254207)', 'ag:(imdb:tt1254207,omdb:tt0063350)']) {
    expect(await read(fetch, address)).toBeNull()
  }
  expect(fetch).not.toHaveBeenCalled()
  for (const address of ['omdb:tt1254207', 'imdb:tt1254207', 'tmdb:movie-10378', 'wikicommons:tt1254207']) {
    const media = await read(fetch, 'ag:(' + address + ')')
    expect(media?.episodes).toMatchObject([{ episodeNumber: 1, uri, url: credit, videoQualities: ['1080p'] }])
    if (!address.startsWith('wikicommons')) expect(media?.handles[0]?.node.uri).toBe(address)
  }
  expect(fetch.mock.calls[0]![0]).toContain('entity=Q282456&property=P10')
  const query = new URL(fetch.mock.calls[1]![0])
  expect(query.hostname).toBe('commons.wikimedia.org')
  expect(query.searchParams.get('titles')).toBe('File:' + filename)
  expect(query.searchParams.get('origin')).toBe('*')
})

test('the player rechecks the requested edition, address and credits', async () => {
  const fetch = fixture()
  for (const key of [uri + '1', 'other:tt1254207.40108642', 'wikicommons:tt0044958.40108642', uri + '/x']) {
    expect(await resolveVideo('wikicommons', key, credit, fetch)).toBeUndefined()
  }
  expect(playerUrl('wikicommons', credit)).toBe(true)
  expect(playerUrl('wikicommons', source)).toBe(false)
  expect(await resolveVideo('wikicommons', uri, credit + '.webm', fetch)).toBeUndefined()
  expect(await resolveVideo('wikicommons', uri, credit, fetch)).toMatchObject({
    title: 'Big Buck Bunny', url: rendition(1080).src, creditUrl: credit,
    attribution: 'Blender Foundation · CC BY 3.0 · https://creativecommons.org/licenses/by/3.0/',
  })
})

test('no unqualified, deprecated, trailer or path-like statement reaches Commons', async () => {
  const direct = fixture([trailer, claim('Trailer.webm', 'Q89347362'), claim('a/b.webm', 'Q89347362'), claim(filename, 'Q89347362', 'deprecated')])
  expect(await read(direct, 'imdb:tt1254207')).toBeNull()
  expect(direct).toHaveBeenCalledOnce()
})

test('missing attribution, restrictions and an off-host or wrong-file URL suppress the release', async () => {
  for (const change of [
    { extmetadata: { ...credits, Artist: undefined } },
    { extmetadata: { ...credits, License: { value: 'unknown' } } },
    { extmetadata: { ...credits, Restrictions: { value: 'restricted' } } },
    { url: 'https://elsewhere.invalid/' + file },
    { derivatives: [{ ...rendition(1080), src: rendition(1080).src.replaceAll(file, 'Unrelated.webm') }] },
    { derivatives: [{ ...rendition(1080), src: rendition(1080).src.replace('upload.wikimedia.org', 'invalid.example') }] },
    { duration: 0 },
  ]) {
    const api = fixture([full], { ...video, ...change })
    expect(await read(api, 'omdb:tt1254207')).toBeNull()
  }
})

test('a public-domain film can play the original WebM if the only derivatives are manifests', async () => {
  const api = fixture([full], {
    ...video, height: 1080, derivatives: [{ type: 'application/dash+xml' }],
    extmetadata: { License: { value: 'pd' }, Copyrighted: { value: 'False' }, LicenseShortName: { value: 'Public domain' } },
  })
  expect(await resolveVideo('wikicommons', uri, credit, api)).toMatchObject({ url: source, attribution: 'Public domain' })
})

test('each snapshot entry has distinct film keys and one or both known providers', async () => {
  const entries = (await import('../../../../src/sources/streaming/public-films.json')).default as [string, number, number, number][]
  expect(entries.length).toBeGreaterThan(3_000)
  expect(entries.every(([id, movie, q, mask]) =>
    /^tt\d{7,10}$/.test(String(id)) && Number.isSafeInteger(movie) && +movie >= 0 &&
    Number.isSafeInteger(q) && +q > 0 && [1, 2, 3].includes(+mask))).toBe(true)
  for (const field of [0, 1, 2]) {
    const ids = entries.map(row => row[field]).filter(Boolean)
    expect(new Set(ids).size).toBe(ids.length)
  }
})
