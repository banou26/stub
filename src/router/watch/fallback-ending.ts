import type { MediaChapter } from '@banou/media-player'
import type { PlaybackLink } from '../../party/bridge'

import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'

import { fetchAniskipMarkers } from '../../sources/aniskip'
import { crunchyrollLength } from '../../sources/crunchyroll/relay-check'
import { crunchyrollEpisodeId, fetchSkipEvents, skipEventsToChapters } from '../../sources/crunchyroll/skip-events'
import { fetch as relayFetch } from '../../utils/fetch'
import { hasEnding } from '../../utils/next-offer'
import { browserFetch } from '../../worker/browser-fetch'
import { withDirectFetch } from '../../worker/direct-fetch'
import { sameCut, skipMarkers } from './skip-markers'

export { sameCut }

export type EndingSources = {
  episode?: string
  crunchyroll?: string
  mal?: { id: string, episode: number }
  autoSkip?: boolean
  chapters?: MediaChapter[]
}

const fromCrunchyroll = async (url: string, length: number, signal?: AbortSignal) => {
  const theirs = await crunchyrollLength(url)
  if (signal?.aborted || !sameCut(length, theirs)) return []
  return skipEventsToChapters(await fetchSkipEvents(crunchyrollEpisodeId(url)!), length, 'automatic')
}

const viewerFetch = withDirectFetch(relayFetch, browserFetch)

const fromAniskip = async ({ id, episode }: { id: string, episode: number }, length: number, autoSkip: boolean, signal?: AbortSignal) => {
  const { ed, op, recap } = await fetchAniskipMarkers(id, episode, length, viewerFetch, autoSkip, signal)
  const intro = autoSkip && op && sameCut(op.length, length) && op.end <= length / 2 ? op : undefined
  return skipEventsToChapters({
    // Some AniSkip entries labelled "ed" are actually the opening.
    credits: ed && sameCut(ed.length, length) && ed.start >= length * 0.6 ? ed : undefined,
    intro,
    recap: autoSkip && recap && sameCut(recap.length, length) && recap.end <= length / 2 ? recap : undefined,
  }, length, 'automatic')
}

const complete = (chapters: MediaChapter[], length: number) => skipMarkers(chapters, length).size === 3

/** Next uses the first reliable ending. Auto-skip can also use partial sources, with Crunchyroll taking precedence. */
export const fallbackEnding = async (length: number, { crunchyroll, mal, autoSkip = false }: EndingSources, signal?: AbortSignal): Promise<MediaChapter[]> => {
  const theirs = crunchyroll ? await fromCrunchyroll(crunchyroll, length, signal).catch(() => []) : []
  if (signal?.aborted) return []
  if (!autoSkip && hasEnding(theirs, length)) return theirs
  if (autoSkip && (!mal || complete(theirs, length))) return theirs
  const other = mal ? await fromAniskip(mal, length, autoSkip, signal).catch(() => []) : []
  if (!autoSkip || !theirs.length) return other
  const preferred = skipMarkers(theirs, length)
  const kept = theirs.filter(({ title }) => title !== 'Episode')
  for (const [kind, marker] of skipMarkers(other, length)) {
    if (preferred.has(kind)) continue
    const index = kept.findIndex(({ title }) => title === marker.title)
    if (index >= 0) kept[index] = marker
    else kept.push(marker)
  }
  return kept.sort((a, b) => a.start - b.start)
}

export type FallbackMarkers = { duration: number, chapters: MediaChapter[] }
const NONE: FallbackMarkers = { duration: 0, chapters: [] }

/** Ask once per cut. A player may correct its duration without changing the episode or link. */
export const useFallbackEnding = (link: PlaybackLink | undefined, { episode, crunchyroll, mal, autoSkip, chapters }: EndingSources): FallbackMarkers => {
  const source = useMemo(() => ({ link, episode, crunchyroll, mal, autoSkip }), [link, episode, crunchyroll, mal?.id, mal?.episode, autoSkip])
  const current = useRef(chapters)
  current.current = chapters
  const [loaded, setLoaded] = useState<{ source: typeof source, markers: FallbackMarkers }>()
  useLayoutEffect(() => {
    if (!link || (!crunchyroll && !mal)) return
    const cuts: FallbackMarkers[] = []
    let requests = 0
    let active: { duration: number, controller: AbortController } | undefined
    let gone = false
    const stop = link.onReport(({ paused, rate }) => {
      if (gone) return
      const duration = link.duration?.()
      if (active) {
        if (sameCut(active.duration, duration)) return
        active.controller.abort()
        active = undefined
        setLoaded(undefined)
      }
      if (paused || rate <= 0 || link.ended?.() || !duration || !Number.isFinite(duration) || duration < 0) return
      const own = current.current ?? link.chapters?.() ?? NONE.chapters
      if (autoSkip ? complete(own, duration) : hasEnding(own, duration)) return
      const previous = cuts.find(cut => sameCut(cut.duration, duration))
      // Allow the initial measurement and one correction, even on streams whose length changes every heartbeat.
      if (!previous && requests >= 2) return
      const controller = new AbortController()
      active = { duration: previous?.duration ?? duration, controller }
      if (previous) {
        setLoaded({ source, markers: previous })
        return
      }
      requests++
      void fallbackEnding(duration, source, controller.signal).then(chapters => {
        if (controller.signal.aborted) return
        const markers = { duration, chapters }
        cuts.push(markers)
        if (sameCut(duration, link.duration?.())) setLoaded({ source, markers })
        else active = undefined
      })
    })
    return () => {
      gone = true
      active?.controller.abort()
      stop()
    }
  }, [source])
  return loaded?.source === source && sameCut(loaded.markers.duration, link?.duration?.()) ? loaded.markers : NONE
}
