import type { GetMediaUnitsSubscription } from '../../generated/graphql'
import type { PublisherChapter, PublisherList, PublisherPage } from '../../sources/publishers'

import { useEffect, useMemo, useState } from 'preact/hooks'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { publisherChapters, publisherPages } from '../../sources/publishers'
import { fetch } from '../../utils/fetch'
import { useSetting } from '../../utils/use-setting'

/**
 * Keep each site independent. A late answer for the previous book or a disabled source cannot
 * supply an address to the reader. The same subscription may publish unchanged links repeatedly.
 */
export const usePublisherChapters = (book?: GetMediaUnitsSubscription['media']) => {
  const disabled = useSetting(readDisabledSources, watchDisabledSources)
  const links = publisherPages(book?.handles ?? [], disabled)
  const key = links.map(link => link.url.href).join('\n')
  const pages = useMemo(() => links, [links[0]?.bookId, key])
  const [answers, setAnswers] = useState(new Map<PublisherPage, PublisherChapter[]>())
  useEffect(() => {
    setAnswers(previous => previous.size ? new Map() : previous)
    if (!pages.length) return
    const controller = new AbortController()
    const { signal } = controller
    // A permission prompt or an offline host must not hold Read open forever.
    const timeout = setTimeout(() => {
      controller.abort()
      setAnswers(previous => new Map(pages.map(page => [page, previous.get(page) ?? []])))
    }, 10_000)
    let remaining = pages.length
    for (const page of pages) {
      void publisherChapters(page, fetch, signal).catch(() => []).then(chapters => {
        if (signal.aborted) return
        setAnswers(previous => new Map(previous).set(page, chapters))
        if (--remaining === 0) clearTimeout(timeout)
      })
    }
    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [pages])
  const lists: PublisherList[] = pages.flatMap(page => {
    const chapters = answers.get(page)
    return chapters ? [{ publisher: page.publisher, chapters }] : []
  })
  return { lists, loading: lists.length < pages.length }
}
