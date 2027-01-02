import type { FetchLike } from '../worker/backoff'

/** Mixed OP/ED play over the story. Only ask for self-contained intervals. */
export const aniskipUrl = (malId: string, episode: number, length: number, autoSkip = false) =>
  `https://api.aniskip.com/v2/skip-times/${encodeURIComponent(malId)}/${episode}?types=ed${autoSkip ? '&types=op&types=recap' : ''}&episodeLength=${length}`

type Marker = { start: number, end: number, length: number }
type Markers = Partial<Record<'op' | 'ed' | 'recap', Marker>>

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** Each interval can have been submitted against a different cut. */
export const aniskipMarkersOf = (answer: unknown): Markers => {
  const results = (answer as { results?: unknown } | null)?.results
  const markers: Markers = {}
  if (!Array.isArray(results)) return markers
  for (const result of results) {
    const { skipType, interval, episodeLength: length } = result ?? {}
    if (skipType !== 'op' && skipType !== 'ed' && skipType !== 'recap') continue
    const { startTime: start, endTime: end } = interval ?? {}
    if (finite(start) && finite(end) && finite(length) && start >= 0 && end > start && end <= length) {
      markers[skipType] ??= { start, end, length }
    }
  }
  return markers
}

export const fetchAniskipMarkers = async (malId: string, episode: number, length: number, fetch: FetchLike, autoSkip = false, signal?: AbortSignal): Promise<Markers> => {
  const response = await fetch(aniskipUrl(malId, episode, length, autoSkip), { credentials: 'omit', signal })
  if (response.status === 404) return {}
  if (!response.ok) throw new Error(`aniskip answered ${response.status}`)
  return aniskipMarkersOf(await response.json())
}
