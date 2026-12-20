// Refresh the CC0 Wikidata join keys. Runtime still checks the provider before offering a release.
// Run from the repository root with: node scripts/public-films.mjs
import { writeFile } from 'node:fs/promises'

// Explicit film classes exclude TV episodes, series and music videos that also have an IMDb title id.
const classes = 'Q11424 Q24862 Q17517379 Q20667187 Q202866 Q226730 Q917641 Q506240 Q20650540 Q117209498 Q93204'

const query = async pattern => {
  const url = new URL('https://query.wikidata.org/sparql')
  url.searchParams.set('format', 'json')
  url.searchParams.set('query', `SELECT DISTINCT ?film ?imdb ?tmdb WHERE {
    ${pattern}
    ?film wdt:P345 ?imdb; wdt:P31 ?kind.
    FILTER(?kind IN (${classes.split(' ').map(id => 'wd:' + id).join(', ')}))
    OPTIONAL { ?film wdt:P4947 ?tmdb }
  }`)
  const response = await fetch(url, {
    headers: { 'user-agent': 'StubPlugin/1.0 (https://github.com/banou26/stub-plugin)' },
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok) throw new Error('Wikidata HTTP ' + response.status)
  return (await response.json()).results.bindings
}

// The two bits name Commons and NFB. Keep only the ids, never a media URL or an embed script.
const rows = new Map()
const owners = new Map()
const claim = (key, owner) => {
  if (!owners.has(key)) owners.set(key, owner)
  if (owners.get(key) !== owner) owners.set(key, null)
}

for (const [bit, pattern] of [
  [1, '?v pq:P3831 wd:Q89347362; ps:P10 ?file. ?film p:P10 ?v.'],
  [2, '?film wdt:P4606 ?slug.'],
]) {
  const results = await query(pattern)
  for (const { film, imdb, tmdb } of results) {
    const q = Number(film.value.match(/\/entity\/Q([1-9]\d*)$/)?.[1])
    const id = imdb.value
    const movie = Number(tmdb?.value ?? 0)
    if (!Number.isSafeInteger(q) || !/^tt\d{7,10}$/.test(id) || !Number.isSafeInteger(movie) || movie < 0) continue
    claim(q, id)
    claim(id, q)
    if (movie) {
      claim('m' + movie, id)
      claim('t' + id, movie)
    }
    const flags = (rows.get(id)?.[3] ?? 0) | bit
    rows.set(id, [id, movie, q, flags])
  }
}

const films = [...rows.values()].filter(([id, movie, q]) =>
  owners.get(q) === id && owners.get(id) === q && (!movie || (owners.get('m' + movie) === id && owners.get('t' + id) === movie)),
).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)

for (const [bit, name, min] of [[1, 'Wikimedia Commons', 2000], [2, 'National Film Board of Canada', 1000]]) {
  const count = films.filter(row => row[3] & bit).length
  console.log(`${name}: ${count} candidates`)
  if (count < min) throw new Error('Incomplete index, refusing to replace the previous snapshot')
}
await writeFile('src/sources/streaming/public-films.json', '[\n' + films.map(row => '  ' + JSON.stringify(row)).join(',\n') + '\n]\n')
