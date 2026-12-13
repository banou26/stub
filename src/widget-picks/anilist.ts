import type { Found } from './data'

// AniList's public API answers with open CORS, so the holder's own browser asks it, as stub's pages do
// (src/worker/direct-fetch.ts), and the package names graphql.anilist.co among its sites
const ENDPOINT = 'https://graphql.anilist.co'

const QUERY = 'query($search:String){Page(perPage:8){media(search:$search,type:ANIME,isAdult:false,sort:[SEARCH_MATCH]){id title{romaji english native} coverImage{extraLarge} format seasonYear}}}'

/** The page's rules refused the request (a Content Security Policy): asking again cannot help. */
export class Refused extends Error {}

/**
 * The anime AniList finds for `search`, best first, at most 8. Asked with no cookie and no referrer. Rejects when
 * AniList does not answer, with `Refused` when the page's rules kept the request from leaving.
 */
export const searchAnime = async (search: string, signal?: AbortSignal): Promise<Found[]> => {
  // a refused request and a lost one reject alike; only the page's report of the refusal tells them apart
  let refused = false
  const report = (event: SecurityPolicyViolationEvent) => { if (event.blockedURI.startsWith(ENDPOINT)) refused = true }
  document.addEventListener('securitypolicyviolation', report)
  try {
    const response = await fetch(`${ENDPOINT}/`, {
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ query: QUERY, variables: { search } }),
      signal,
    })
    const body = await response.json() as { data?: { Page?: { media?: Found[] } } | null }
    const found = body.data?.Page?.media
    if (!response.ok || !Array.isArray(found)) throw new Error(`anilist: ${response.status}`)
    return found
  } catch (error) {
    // Chromium queues the report beside the rejection, in either order
    await new Promise(resolve => setTimeout(resolve, 50))
    throw refused ? new Refused('anilist: refused by the page') : error
  } finally {
    document.removeEventListener('securitypolicyviolation', report)
  }
}
