import type { MediaChapter } from '@banou/media-player'
import type { PlaybackLink } from '../../party/bridge'
import type { FallbackMarkers } from './fallback-ending'
import type { SkipKind } from './skip-markers'

import { useEffect, useLayoutEffect, useMemo, useState } from 'preact/hooks'

import { fetchThemeRanges, repeatedThemes } from '../../sources/animethemes/episode-ranges'
import { extractAggregatedUriOrigin } from '../../utils/uri'
import { sameCut, skipMarkers } from './skip-markers'

const useThemes = (uri: string | undefined) => {
  const target = uri ? extractAggregatedUriOrigin(uri, 'mal') ?? extractAggregatedUriOrigin(uri, 'anilist') : undefined
  const { origin, id } = target ?? {}
  const [loaded, setLoaded] = useState<{ origin: string, id: string, themes: Awaited<ReturnType<typeof fetchThemeRanges>> }>()
  const current = loaded && loaded.origin === origin && loaded.id === id ? loaded.themes : undefined
  useEffect(() => {
    if (current || !origin || !id || !/^[1-9]\d*$/.test(id)) return
    const controller = new AbortController()
    void fetchThemeRanges(origin, id, controller.signal).then(themes => {
      if (!controller.signal.aborted) setLoaded({ origin, id, themes })
    }, () => {})
    return () => controller.abort()
  }, [origin, id, current])
  return current
}

type AutoSkip = {
  link?: PlaybackLink
  enabled: boolean
  episode?: string
  number?: number | null
  mediaUri?: string
  chapters?: MediaChapter[]
  fallback: FallbackMarkers
  resuming?: { current: boolean }
}

/** Skip each named segment once, so rewinding into it lets the viewer watch it. */
export const useAutoSkip = ({ link, enabled, episode, number, mediaUri, chapters, fallback, resuming }: AutoSkip) => {
  const active = enabled && !!episode && number != null && number > 1 && Number.isInteger(number)
  const themes = useThemes(active && link ? mediaUri : undefined)
  const repeats = useMemo(() => themes && number ? repeatedThemes(themes, number) : undefined, [themes, number])
  const skipped = useMemo(() => new Set<SkipKind>(), [episode, link])
  useLayoutEffect(() => {
    if (!active || !link) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let revision = 0
    const stop = link.onReport(({ paused, time, rate }) => {
      if (revision < 0) return
      clearTimeout(timer)
      const report = ++revision
      const duration = link.duration?.()
      if (paused || rate <= 0 || resuming?.current || !duration || !Number.isFinite(duration) || link.ended?.()) return
      const own = skipMarkers(chapters ?? link.chapters?.() ?? [], duration)
      const markers = skipMarkers(sameCut(fallback.duration, duration) ? fallback.chapters : [], duration)
      for (const [kind, marker] of own) markers.set(kind, marker)
      const opening = markers.get('opening')
      const recap = markers.get('recap')
      if (opening && recap && recap.start < opening.end && opening.start < recap.end) markers.delete('recap')
      const next = [...markers]
        .filter(([kind, { end }]) => !skipped.has(kind) && end > time && (kind === 'recap' || repeats?.has(kind)))
        .sort(([, a], [, b]) => a.start - b.start)[0]
      if (!next) return
      const [kind, { start, end }] = next
      const skip = () => {
        const current = link.duration?.()
        const measured = own.has(kind) ? duration : fallback.duration
        if (resuming?.current || !current || end > current || !sameCut(measured, current) || link.ended?.()) return
        skipped.add(kind)
        link.seek(end)
      }
      if (time >= start) skip()
      // Heartbeats are seconds apart. Check actual playback at the boundary in case the stream stalled.
      else if (link.buffer) timer = setTimeout(async () => {
        if (resuming?.current) return
        const now = await link.buffer?.()
        if (report === revision && now && now.time >= start && now.time < end) skip()
      }, Math.ceil((start - time) / rate * 1000))
    })
    return () => {
      revision = -1
      clearTimeout(timer)
      stop()
    }
  }, [active, link, skipped, repeats, chapters, fallback, resuming])
}
