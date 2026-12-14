import { parseHTML } from 'linkedom'
import { describe, expect, test } from 'vite-plus/test'

import type { SimklTitle } from '../../../../src/sources/simkl/identity'
import { listEntryOf, readSimklList, readSimklRow } from '../../../../src/sources/simkl/list-api'

// Reduced discover markup from the Simkl capture. IDs and counts below are test data.
const { document } = parseHTML('<html></html>')
const title: SimklTitle = { type: 'anime', id: '40002' }
const row = `<a class="SimklItem has-rating list-watching" href="/anime/40002/example" data-id="40002"
  style="--rating-imdb:'9';--rating:'8';--last-episode-watched:'8';--episodes-watched-count:'3';--episodes-total-count:'12';--type-anime:'TV'"></a>`
const read = (html: string, ref = title) => readSimklRow(document, html, ref)

describe('Simkl discover results', () => {
  test('finds one exact item in a batch and uses the viewer rating and watched count', () => {
    const result = read(row.replaceAll('40002', '400020') + row)
    if (!result) throw new Error('missing anime')
    expect(listEntryOf('sample', result)).toEqual({
      _id: 'simkl:sample:40002', tracker: 'simkl', mediaUri: 'simkl:40002',
      url: 'https://simkl.com/anime/40002', status: 'WATCHING', score: 80, progress: 3, episodeCount: 12,
    })
  })

  test.each([
    ['plantowatch', 'PLANNING'], ['completed', 'COMPLETED'], ['dropped', 'DROPPED'], ['onhold', 'PAUSED'],
  ])('maps %s without inventing a rating', (name, expected) => {
    expect(read(row.replace('watching', name).replace('has-rating', 'rating-empty'))).toMatchObject({ status: expected, score: null })
  })

  test('only a matching explicit absence means not listed', () => {
    expect(read(row.replace('watching', 'notinlist'))).toBeNull()
    for (const invalid of [
      '', '<form>Log in</form>', row + row, row.replace('40002/', '400020/'),
      row.replace('anime/', 'tv/'), row.replace('watching', 'unknown'), row.replace('watching', 'watching list-notinlist'),
      row.replace('has-rating', 'has-rating rating-empty'), row.replace('has-rating', ''),
      row.replace("--rating:'8'", "--rating:'11'"), row.replace("--rating:'8'", "--rating:'1.5'"),
      row.replace("--rating:'8';", ''), row.replace('/anime/', 'https://other.invalid/anime/'),
    ]) expect(read(invalid)).toBeUndefined()
    expect(read(row, { ...title, id: '40002"]' })).toBeUndefined()
  })

  test('keeps TV counts at show scope and leaves unknown totals empty', () => {
    const tv = row.replace('/anime/', '/tv/').replace("watched:'8'", "watched:'S02E03'").replace("count:'12'", "count:'-'")
    expect(read(tv, { type: 'tv', id: title.id })).toMatchObject({ type: 'tv', progress: 3, episodeCount: null })
    expect(read(tv)).toBeUndefined()
  })

  test('distinguishes unknown progress from zero and handles the ends of the rating scale', () => {
    expect(read(row.replace("count:'3'", "count:'0'").replace("rating:'8'", "rating:'1'"))).toMatchObject({ progress: 0, score: 10 })
    expect(read(row.replace("count:'3'", "count:'-'").replace("rating:'8'", "rating:'10'"))).toMatchObject({ progress: null, score: 100 })
    expect(read(row.replace("count:'3'", "count:'2147483648'"))).toMatchObject({ progress: null })
  })

  test('a movie has one viewing and only its supported list states', () => {
    const film = row.replace('/anime/', '/movies/')
    const ref: SimklTitle = { type: 'movies', id: title.id }
    expect(read(film, ref)).toBeUndefined()
    expect(read(film.replace('watching', 'onhold'), ref)).toBeUndefined()
    for (const label of ['plantowatch', 'dropped', 'completed']) {
      expect(read(film.replace('watching', label), ref)).toMatchObject({ progress: label === 'completed' ? 1 : 0, episodeCount: 1 })
    }
    expect(read(row.replace("'TV'", "'Movie'").replace('watching', 'completed'))).toMatchObject({ type: 'anime', progress: 1, episodeCount: 1 })
  })
})

describe('a whole Simkl list', () => {
  const first = row.replace('has-rating', 'status-airing has-rating')
    .replace('style="', `data-poster="//simkl.in/posters/one_m.webp" style="--title:'A &amp; B';`)
  const second = first.replaceAll('40002', '40003').replace('status-airing', 'status-ended')
    .replace('simkl.in/', 'elsewhere.invalid/')
  const page = (n: number, body: string, more = false) =>
    `<div style="--count-after-filter-results: '${n}';">${body}</div>${more ? '<a class="pageMore"></a>' : ''}`
  const list = (...pages: string[]) => readSimklList(document, 'sample', 'anime', async number => {
    const html = pages[number - 1]
    if (html == null) throw new Error('read past the end')
    return html
  })

  test('combines distinct records in site order and keeps only Simkl covers', async () => {
    const items = await list(page(2, first, true), page(2, second))
    expect(items).toMatchObject([
      { entry: { mediaUri: 'simkl:40002', cover: 'https://simkl.in/posters/one_m.webp', title: 'A & B' }, mediaStatus: 'RELEASING' },
      { entry: { mediaUri: 'simkl:40003', cover: null, title: 'A & B' }, mediaStatus: 'FINISHED' },
    ])
  })

  test('only a confirmed zero is an empty list', async () => {
    expect(await list(page(0, ''))).toEqual([])
    for (const html of ['', '<form>Sign in</form>', page(0, first), page(1, ''), page(1, '', true), page(1, first, true)]) {
      expect(await list(html)).toBeUndefined()
    }
  })

  test('rejects a partial, repeated, changed or mixed list instead of returning a prefix', async () => {
    for (const last of [
      page(2, ''), page(2, first), page(3, second), page(2, second.replace('/anime/', '/tv/')),
      page(2, second.replace('list-watching', 'list-notinlist')), '<form>Sign in</form>',
    ]) expect(await list(page(2, first, true), last)).toBeUndefined()
  })
})
