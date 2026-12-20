import type { Fetch } from './types'
import { commonsFilm } from './commons-file'
import { nfbFilm } from './nfb'
import { films } from './services'
import rows from './public-films.json'

// IMDb id, TMDB movie id (zero when absent), Wikidata id, provider bits. See scripts/public-films.mjs.
export type Film = [string, number, number, number]
const imdb = new Map<string, Film>()
const tmdb = new Map<string, Film>()
for (const film of rows as Film[]) {
  imdb.set(film[0], film)
  if (film[1]) tmdb.set('movie-' + film[1], film)
}

type Edition = Awaited<ReturnType<typeof commonsFilm | typeof nfbFilm>>

type Statement = {
  rank?: string
  mainsnak?: { datavalue?: { value: unknown } }
  qualifiers?: Record<string, { datavalue?: { value?: { id?: string } } }[]>
}

const qualifier = (claim: Statement, property: string, id: string) =>
  claim.qualifiers?.[property]?.some(item => item.datavalue?.value?.id === id)


/** Only identical movie keys may select an edition. A bare TMDB number could also identify a series. */
export const matchFilm = (ids: { origin: string, id: string }[]) => {
  const candidates = new Set(ids.filter(key => ['omdb', 'imdb', 'tmdb', 'wikicommons', 'nfb'].includes(key.origin))
    .map(({ origin, id }) => (origin === 'tmdb' ? tmdb : imdb).get(id)))
  if (candidates.size === 1) return candidates.values().next().value
}

/** A release pins the provider's page. Check the current licence or embed again on play. */
export const filmEdition = async (origin: string, film: Film, fetch: Fetch, language?: string, key?: string): Promise<Edition> => {
  const source = films.find(item => item.origin === origin)
  if (!source) return
  const { bit, property } = source
  if (!(film[3] & bit)) return
  const url = `https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=Q${film[2]}&property=${property}&format=json&origin=*`
  const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!response.ok) return
  const data = await response.json() as { claims?: Record<string, Statement[]> }
  const claims = (data.claims?.[property] ?? []).filter(row => row.rank === 'normal' || row.rank === 'preferred')
  const preferred = language?.split('-')[0] === 'fr' ? 'Q150' : 'Q1860'
  claims.sort((a, b) => Number(!!qualifier(b, 'P407', preferred)) - Number(!!qualifier(a, 'P407', preferred)))
  // P10 also names trailers and clips. Only this role identifies the full film on Commons.
  const candidates = property === 'P10' ? claims.filter(row => qualifier(row, 'P3831', 'Q89347362')) : claims
  for (const claim of candidates.slice(0, 3)) {
    const id = claim.mainsnak?.datavalue?.value
    if (typeof id !== 'string') continue
    const item = property === 'P10' ? await commonsFilm(fetch, id) : await nfbFilm(fetch, id, !!qualifier(claim, 'P407', 'Q150'))
    if (item && (!key || item.key === key)) return item
  }
}
