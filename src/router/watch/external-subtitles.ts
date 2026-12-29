import type { ExternalSubtitleSelection } from '@banou/media-player'
import type { SubtitleQueryContext } from '../../plugin-api'

import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks'

import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import {
  capPluginSubtitles,
  extractAniId,
  extractImdbId,
  extractReleaseName,
  extractSeasonNumber,
  loadSubtitleCandidate,
  resolveImdbIdForMedia,
  searchExternalSubtitles,
  toRemoteExternalTracks,
  type EpisodeHandleLike,
  type EpisodeLike,
  type ExternalSubtitleBundle,
  type MediaLike,
  type SubtitleCandidate,
} from '../../subtitles'
import { languagePreferenceIndex, normalizeSubtitleLanguage } from '../../subtitles/languages'
import { fetch as relayFetch } from '../../utils/fetch'
import { usePluginStatuses } from '../../utils/use-plugin-statuses'
import { useSetting } from '../../utils/use-setting'
import { viewerLanguages } from '../../viewer-languages'
import { findRemoteSubtitles, loadRemoteSubtitle } from '../../worker'
import { browserFetch } from '../../worker/browser-fetch'
import { withDirectFetch } from '../../worker/direct-fetch'

const viewerFetch = withDirectFetch(relayFetch, browserFetch)

export type WatchExternalSubtitles = {
  canBrowse: boolean
  bundle: ExternalSubtitleBundle | undefined
  context: SubtitleQueryContext
  selectRequest: ExternalSubtitleSelection | undefined
  pickSubtitle: (candidate: SubtitleCandidate) => void
  pickSubtitles: (candidates: readonly SubtitleCandidate[]) => void
  search: (query: string, signal?: AbortSignal) => Promise<SubtitleCandidate[]>
}

export function useExternalSubtitles(options: {
  enabled: boolean
  mediaUri?: string
  episodeUri?: string
  media?: MediaLike | null
  episode?: EpisodeLike | null
  selected?: EpisodeHandleLike | null
  film: boolean
  locale: string
}): WatchExternalSubtitles {
  const { enabled, mediaUri = '', episodeUri = '', media, episode, selected, film, locale } = options
  const [resolvedImdbId, setResolvedImdbId] = useState<string>()
  const [resolvedForKey, setResolvedForKey] = useState('')
  // Check on render, before the player can ask for a reused track id. Picks belong to the
  // episode, while automatic matches and a plugin's track ids belong to a particular release.
  const episodeKey = `${mediaUri}\0${episodeUri}`
  const releaseKey = `${episodeKey}\0${selected?.uri ?? ''}\0${selected?.url ?? ''}`
  const files = useMemo(() => new Map<string, Promise<string>>(), [episodeKey])
  const loads = useMemo(() => new Map<string, Promise<string>>(), [releaseKey])
  const [found, setFound] = useState<{ releaseKey: string, tracks: SubtitleCandidate[] }>()
  const [picks, setPicks] = useState<{ episodeKey: string, tracks: SubtitleCandidate[], request: ExternalSubtitleSelection }>()
  const pluginCandidates = found?.releaseKey === releaseKey ? found.tracks : undefined
  const picked = picks?.episodeKey === episodeKey ? picks : undefined
  const seqRef = useRef(0)
  const episodeSeqRef = useRef(0)

  const plugins = usePluginStatuses()
  const disabled = useSetting(readDisabledSources, watchDisabledSources)
  const subtitlePlugins = plugins
    .flatMap(plugin => plugin.state === 'connected' ? plugin.sources ?? [] : [])
    .filter(source => (source.hasSubtitles || source.hasSubtitlePicker) && !disabled.includes(source.origin))
  const canBrowse = enabled && subtitlePlugins.length > 0
  const searchablePluginOriginsKey = subtitlePlugins
    .filter(source => source.hasSubtitles)
    .map(source => source.origin)
    .sort()
    .join(',')

  const imdbId = extractImdbId(media)
  const ani = extractAniId(media)
  const aniProvider = ani?.providerId
  const aniId = ani?.id
  const isAnime = Boolean(media?.categories?.some(category => category === 'ANIME') || aniId)
  const season = extractSeasonNumber(media)
  const episodeNumber = episode?.episodeNumber ?? undefined
  const title = media?.titles?.find(entry => entry?.title?.trim())?.title?.trim() || undefined
  const releaseName = extractReleaseName(selected, episode)
  const imdbResolveKey = canBrowse && isAnime && !imdbId && aniId
    ? `${episodeUri}\0${aniProvider ?? ''}\0${aniId}`
    : ''
  const imdbPending = Boolean(imdbResolveKey && resolvedForKey !== imdbResolveKey)
  const effectiveImdbId = imdbId ?? (imdbResolveKey && !imdbPending ? resolvedImdbId : undefined)

  const viewer = viewerLanguages()
  const preferred = [viewer.subtitles, viewer.language, viewer.audio].filter((lang): lang is string => Boolean(lang))
  const preferredKey = preferred.join(',')

  const context = useMemo<SubtitleQueryContext>(() => ({
    mediaUri,
    episodeUri,
    ...(effectiveImdbId ? { imdbId: effectiveImdbId } : {}),
    ...(aniProvider && aniId ? { aniId: { providerId: aniProvider, id: aniId } } : {}),
    isAnime,
    film,
    ...(season !== undefined ? { season } : {}),
    ...(episodeNumber !== undefined ? { episode: episodeNumber } : {}),
    ...(title ? { title } : {}),
    ...(releaseName ? { releaseName } : {}),
    preferredLanguages: preferredKey ? preferredKey.split(',') : [],
    locale,
  }), [
    mediaUri,
    episodeUri,
    effectiveImdbId,
    aniProvider,
    aniId,
    isAnime,
    film,
    season,
    episodeNumber,
    title,
    releaseName,
    preferredKey,
    locale,
  ])

  useEffect(() => {
    episodeSeqRef.current += 1
    setPicks(undefined)
    setResolvedImdbId(undefined)
    setResolvedForKey('')
  }, [episodeKey])

  useEffect(() => {
    if (!imdbResolveKey || !aniProvider || !aniId) return
    const controller = new AbortController()
    void resolveImdbIdForMedia({
      fetch: viewerFetch,
      aniId: { providerId: aniProvider, id: aniId },
      signal: controller.signal,
    }).then(id => {
      if (controller.signal.aborted) return
      setResolvedImdbId(id)
      setResolvedForKey(imdbResolveKey)
    })
    return () => controller.abort()
  }, [imdbResolveKey, aniProvider, aniId])

  useEffect(() => {
    if (!enabled || !searchablePluginOriginsKey || imdbPending) {
      setFound(undefined)
      return
    }
    let active = true
    const normalizedPreferred = (preferredKey ? preferredKey.split(',') : [])
      .map(lang => normalizeSubtitleLanguage(lang))
      .filter(lang => lang !== 'und')

    void findRemoteSubtitles(context)
      .then(tracks => {
        if (!active) return
        setFound({ releaseKey, tracks: capPluginSubtitles(tracks, normalizedPreferred) })
      })
      .catch(() => {
        if (!active) return
        setFound(undefined)
      })

    return () => { active = false }
  }, [
    enabled,
    releaseKey,
    searchablePluginOriginsKey,
    context,
    preferredKey,
    imdbPending,
  ])

  const bundle = useMemo<ExternalSubtitleBundle | undefined>(() => {
    const merged = new Map<string, SubtitleCandidate>()
    for (const candidate of pluginCandidates ?? []) merged.set(candidate.id, candidate)
    for (const candidate of picked?.tracks ?? []) merged.set(candidate.id, candidate)
    if (merged.size === 0) return undefined

    const normalizedPreferred = (preferredKey ? preferredKey.split(',') : [])
      .map(lang => normalizeSubtitleLanguage(lang))
      .filter(lang => lang !== 'und')

    const allCandidates = [...merged.values()].sort(
      (a, b) => languagePreferenceIndex(a.language, normalizedPreferred) - languagePreferenceIndex(b.language, normalizedPreferred),
    )
    const byId = new Map(allCandidates.map(candidate => [candidate.id, candidate]))

    return {
      tracks: toRemoteExternalTracks(allCandidates),
      candidates: allCandidates,
      load: (trackId: string) => {
        const candidate = byId.get(trackId)
        if (!candidate) return Promise.reject(new Error(`Unknown external subtitle track: ${trackId}`))
        if (candidate.content !== undefined) return Promise.resolve(candidate.content)
        // Two players for one episode can request the same file. Its language determines decoding.
        const url = !candidate.hasLoader && candidate.url
        const cache = url ? files : loads
        const key = url ? `${candidate.language}\0${url}` : trackId
        const existing = cache.get(key)
        if (existing) return existing
        const pending = loadSubtitleCandidate(candidate, {
          fetch: viewerFetch,
          loadPluginSubtitle: (origin, remoteTrackId) => loadRemoteSubtitle(origin, remoteTrackId),
        }).catch(err => {
          cache.delete(key)
          throw err
        })
        cache.set(key, pending)
        return pending
      },
    }
  }, [pluginCandidates, picked, preferredKey, files, loads])

  const pickSubtitles = useCallback((candidates: readonly SubtitleCandidate[]) => {
    if (!candidates.length) return
    const request = { id: candidates[0]!.id, seq: ++seqRef.current }
    setPicks(prev => {
      const previous = prev?.episodeKey === episodeKey ? prev.tracks : []
      const nextMap = new Map(previous.map(entry => [entry.id, entry]))
      for (const candidate of candidates) nextMap.set(candidate.id, candidate)
      return { episodeKey, tracks: [...nextMap.values()], request }
    })
  }, [episodeKey])

  const pickSubtitle = useCallback((candidate: SubtitleCandidate) => {
    pickSubtitles([candidate])
  }, [pickSubtitles])

  const search = useCallback(async (query: string, signal?: AbortSignal): Promise<SubtitleCandidate[]> => {
    if (!enabled || !searchablePluginOriginsKey) return []
    const episodeSeq = episodeSeqRef.current
    const { candidates } = await searchExternalSubtitles({
      ...context,
      fetch: viewerFetch,
      query,
      signal,
      onImdbResolved: id => {
        if (id && episodeSeqRef.current === episodeSeq && imdbResolveKey) {
          setResolvedImdbId(id)
          setResolvedForKey(imdbResolveKey)
        }
      },
      findPluginSubtitles: ctx => findRemoteSubtitles(ctx),
      loadPluginSubtitle: (origin, trackId) => loadRemoteSubtitle(origin, trackId),
    })
    return candidates
  }, [enabled, searchablePluginOriginsKey, context, imdbResolveKey])

  return {
    canBrowse,
    bundle,
    context,
    selectRequest: picked?.request,
    pickSubtitle,
    pickSubtitles,
    search,
  }
}
