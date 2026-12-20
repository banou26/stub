import type { Fetch } from './types'

type Movie = { '@type'?: string[], url?: string, embedUrl?: string, name?: string }

/** The NFB's own full-film embed, only where the matching page offers Watch Film now. */
export const nfbFilm = async (relayed: Fetch, slug: string, french: boolean) => {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,149}$/.test(slug)) return
  const url = `https://www.${french ? 'onf' : 'nfb'}.ca/film/${slug}/`
  const response = await relayed(url)
  if (!response.ok) return
  const page = await response.text()
  const watch = page.match(/<nfb-work-page-header-watch-button\b[^>]*\bdata-cy="watch-film"[^>]*>/)?.[0]
  if (!watch?.includes(`slug="${slug}"`) || !/<nfb-work-page-title\b[^>]*\bis-unavailable="false"/.test(page)) return
  const script = page.match(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/)?.[1]
  if (!script) return
  const film = JSON.parse(script) as Movie
  if (!Array.isArray(film['@type']) || !film['@type'].includes('Movie') || !film['@type'].includes('VideoObject') ||
    film.url !== url || film.embedUrl !== url + 'embed/player/' || typeof film.name !== 'string' || !film.name.trim()) return
  return { key: `${french ? 'fr' : 'en'}.${slug}`, title: film.name, creditUrl: url, url: film.embedUrl }
}
