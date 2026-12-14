import { parseHTML } from 'linkedom'
import { describe, expect, test } from 'vite-plus/test'

import { listEntryOf, readSimklRow, type SimklTitle } from '../../../../src/sources/simkl/list-api'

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
