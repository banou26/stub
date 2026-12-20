import type { PluginChapter } from '../../plugin-api'

import { useEffect, useMemo, useState } from 'preact/hooks'

import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { usePluginStatuses } from '../../utils/use-plugin-statuses'
import { useSetting } from '../../utils/use-setting'
import { fetchRemoteChapters } from '../../worker'

/** The connected package that listed a chapter of this exact book. It alone knows how to open the key. */
export type ChapterReader = {
  pluginUri: string
  bookUri: string
  origin: string
  name: string
  icon?: string | null
}

/** A reader's answer, ordered by registration even when several packages respond out of order. */
export type ChapterList = { reader: ChapterReader, chapters: PluginChapter[] }

/** Ask readers independently and discard results on book, settings or connection changes. */
export const usePluginChapters = (bookUri?: string) => {
  const plugins = usePluginStatuses()
  const disabled = useSetting(readDisabledSources, watchDisabledSources)
  const readers = useMemo(() => {
    const active: ChapterReader[] = []
    if (!bookUri) return active
    for (const plugin of plugins) {
      if (plugin.state !== 'connected') continue
      for (const { hasReader, origin, name, icon } of plugin.sources ?? []) {
        if (!hasReader || disabled.includes(origin)) continue
        active.push({ pluginUri: plugin.uri, bookUri, origin, name, icon: icon?.startsWith('data:image/') ? icon : undefined })
      }
    }
    return active
  }, [bookUri, plugins, disabled])
  const [answers, setAnswers] = useState(new Map<ChapterReader, PluginChapter[]>())
  useEffect(() => {
    let left = false
    setAnswers(previous => previous.size ? new Map() : previous)
    for (const reader of readers) {
      const receive = (chapters: PluginChapter[]) => {
        if (!left) setAnswers(previous => new Map(previous).set(reader, chapters))
      }
      void fetchRemoteChapters(reader.pluginUri, reader.origin, reader.bookUri).then(receive, () => receive([]))
    }
    return () => { left = true }
  }, [readers])
  const lists = readers.flatMap(reader => {
    const chapters = answers.get(reader)
    return chapters ? [{ reader, chapters }] : []
  })
  return { lists, loading: lists.length < readers.length, connecting: plugins.some(plugin => plugin.state === 'connecting') }
}
