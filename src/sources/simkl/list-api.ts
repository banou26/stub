import type { ListEntry, ListStatus } from '../../generated/schema/types.generated'

export type SimklTitle = { type: 'anime' | 'movies' | 'tv', id: string }

/** A TV row describes the whole show. Never treat its watched count as a season's progress. */
export type SimklRow = SimklTitle & {
  status: ListStatus
  score: number | null
  progress: number | null
  episodeCount: number | null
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
const count = (link: HTMLAnchorElement, name: string): number | null => {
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
export const readSimklRow = (document: Document, html: string, { type, id }: SimklTitle): SimklRow | null | undefined => {
  if (!/^[1-9]\d*$/.test(id)) return undefined
  const template = document.createElement('template')
  template.innerHTML = html
  const matches = template.content.querySelectorAll<HTMLAnchorElement>(`a.SimklItem[data-id="${id}"]`)
  const link = matches[0]
  if (matches.length !== 1 || !link) return undefined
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

  const film = type === 'movies' || (type === 'anime' && /^(['"]?)movie\1$/i.test(link.style.getPropertyValue('--type-anime')?.trim()))
  if (type === 'movies' && (status === 'WATCHING' || status === 'PAUSED')) return undefined
  // Last episode can be S02E03, or episode 8 of a run with gaps. It is not a count.
  const total = film ? 1 : count(link, '--episodes-total-count')
  const progress = film ? Number(status === 'COMPLETED') : count(link, '--episodes-watched-count')
  return { type, id, status, score: stars ? stars * 10 : null, progress, episodeCount: total || null }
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
