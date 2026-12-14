import type { ListEntry, ListItem, ListStatus } from '../../generated/schema/types.generated'
import type { SimklTitle } from './identity'

/** A TV row describes the whole show. Never treat its watched count as a season's progress. */
export type SimklRow = SimklTitle & {
  status: ListStatus
  score: number | null
  progress: number | null
  episodeCount: number | null
  /** Simkl's last watched episode can differ from the count when a viewer skips an episode. */
  lastEpisode?: number | null
}

const statuses = new Map<string, ListStatus>([
  ['list-watching', 'WATCHING'],
  ['list-plantowatch', 'PLANNING'],
  ['list-completed', 'COMPLETED'],
  ['list-dropped', 'DROPPED'],
  ['list-onhold', 'PAUSED'],
])

// Simkl's discover table stores the viewer's numbers in quoted CSS custom properties.
// Read exactly one property. --rating-imdb and --rating-mal belong to the catalogues.
const count = (link: HTMLElement, name: string): number | null => {
  const raw = link.style.getPropertyValue(name)?.trim()
  const value = raw?.replace(/^(['"])([0-9]+)\1$/, '$2')
  if (!value || !/^\d+$/.test(value)) return null
  const n = Number(value)
  return n <= 2_147_483_647 ? n : null
}

/**
 * Read a specific discover result in a detached template. Only an explicit list-notinlist
 * means the title is absent. Missing, contradictory or unreadable rows cannot confirm a save.
 */
export const readSimklRow = (document: Document, html: string, { type, id, film }: SimklTitle): SimklRow | null | undefined => {
  if (!/^[1-9]\d*$/.test(id)) return undefined
  const template = document.createElement('template')
  template.innerHTML = html
  const matches = template.content.querySelectorAll<HTMLAnchorElement>(`a.SimklItem[data-id="${id}"]`)
  return matches.length === 1 ? rowOf(matches[0]!, type, film) : undefined
}

const rowOf = (link: HTMLAnchorElement, type: SimklTitle['type'], movie = false): SimklRow | null | undefined => {
  const id = link.getAttribute('data-id')
  if (!id || !/^[1-9]\d*$/.test(id)) return undefined
  const href = link.getAttribute('href')
  const path = `/${type}/${id}`
  if (href !== path && !href?.startsWith(path + '/')) return undefined
  const labels = Array.from(link.classList).filter(name => statuses.has(name) || name === 'list-notinlist')
  if (labels.length !== 1) return undefined
  if (labels[0] === 'list-notinlist') return null
  const status = statuses.get(labels[0]!)
  if (!status) return undefined

  const rated = link.classList.contains('has-rating')
  if (rated === link.classList.contains('rating-empty')) return undefined
  const stars = rated ? count(link, '--rating') : null
  if (rated && (!stars || stars > 10)) return undefined

  const film = type === 'movies' || (type === 'anime' && (movie || /^(['"]?)movie\1$/i.test(link.style.getPropertyValue('--type-anime')?.trim() ?? '')))
  if (film && (status === 'WATCHING' || status === 'PAUSED')) return undefined
  // Last episode can be S02E03, or episode 8 of a run with gaps. It is not a count.
  const total = film ? 1 : count(link, '--episodes-total-count')
  const progress = film ? Number(status === 'COMPLETED') : count(link, '--episodes-watched-count')
  const last = link.style.getPropertyValue('--last-episode-watched')?.trim()
  const lastEpisode = /^(['"]?)-\1$/.test(last ?? '') ? 0 : count(link, '--last-episode-watched')
  return {
    type, id, status, score: stars ? stars * 10 : null, progress, episodeCount: total || null,
    ...film ? { film: true } : type === 'anime' ? { lastEpisode } : {},
  }
}

/** Use only for the work the row belongs to, including the show itself for TV. */
export const listEntryOf = (viewer: string, row: SimklRow): ListEntry => ({
  _id: `simkl:${viewer}:${row.id}`,
  tracker: 'simkl',
  mediaUri: `simkl:${row.id}`,
  url: `https://simkl.com/${row.type}/${row.id}`,
  status: row.status,
  score: row.score,
  progress: row.progress,
  episodeCount: row.episodeCount,
})

// The list names the work using Simkl's own ID. Titles and covers are presentation only.
const itemOf = (viewer: string, row: SimklRow, link: HTMLAnchorElement): ListItem => {
  const title = link.style.getPropertyValue('--title')?.trim().match(/^(['"])(.*)\1$/)?.[2]?.replace(/\\(['"\\])/g, '$1')
  const poster = link.getAttribute('data-poster')
  const cover = poster && /^\/\/simkl\.in\/posters\/[\w.-]+$/.test(poster) ? 'https:' + poster : null
  const ended = link.classList.contains('status-ended')
  const airing = link.classList.contains('status-airing')
  return {
    entry: { ...listEntryOf(viewer, row), title: title || null, cover },
    episodeCount: row.episodeCount,
    type: row.film ? 'MOVIE' : row.type === 'tv' ? 'TV' : 'ANIME',
    mediaStatus: ended === airing ? null : ended ? 'FINISHED' : 'RELEASING',
  }
}

/**
 * Simkl paginates each medium independently. Only publish a complete list. A missing count
 * (including a sign-in page), a repeated ID or inconsistent pagination invalidates the read.
 * The caller owns the transport and can keep the last good list if a read fails.
 */
export const readSimklList = async (
  document: Document,
  viewer: string,
  type: SimklTitle['type'],
  load: (page: number) => Promise<string>,
): Promise<ListItem[] | undefined> => {
  const items = new Map<string, ListItem>()
  let expected: number | undefined
  for (let page = 1; ; page++) {
    const template = document.createElement('template')
    template.innerHTML = await load(page)
    const content = template.content
    const counter = content.querySelector<HTMLElement>('[style*="--count-after-filter-results"]')
    const total = counter && count(counter, '--count-after-filter-results')
    if (total == null || (expected != null && total !== expected)) return undefined
    expected = total

    const links = content.querySelectorAll<HTMLAnchorElement>('a.SimklItem')
    for (const link of links) {
      const row = rowOf(link, type)
      if (!row || items.has(row.id)) return undefined
      items.set(row.id, itemOf(viewer, row, link))
    }
    if (!content.querySelector('.pageMore')) return items.size === expected ? [...items.values()] : undefined
    if (!links.length || items.size >= expected) return undefined
  }
}
