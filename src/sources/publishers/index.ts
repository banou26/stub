import type { FetchLike } from '../../worker/backoff'
import type { Entry, ReaderSite } from './types'
import { providers } from './providers'

type Member = {
  relation: string
  node: {
    origin: string
    id: string
    type?: string | null
    streamingLinks?: readonly { url: string, reads?: boolean | null }[] | null
  }
}
export type PublisherPage = { bookId: string, publisher: ReaderSite, url: URL }
export type PublisherChapter = Entry & { uri: string, language: string }
export type PublisherList = { publisher: ReaderSite, chapters: PublisherChapter[] }

// A plugin or another catalogue can supply its own streaming links. Only the matching AniList book's
// own reading links can authorize a request. Aliases never become network destinations.
const byHost = new Map(providers.flatMap(site => [site.host, ...site.aliases ?? []].map(host => [host, site] as const)))

/** The distinct catalogues linked by this book, in AniList order. Info links and disabled sources never trigger a fetch. */
export const publisherPages = (handles: readonly Member[], disabled: readonly string[]): PublisherPage[] => {
  if (disabled.includes('anilist')) return []
  const books = handles.filter(({ relation, node }) => relation === 'SAME_AS' && node.origin === 'anilist')
  const book = books[0]?.node
  if (books.length !== 1 || !book || !/^[1-9]\d*$/.test(book.id) || (book.type !== 'MANGA' && book.type !== 'ONE_SHOT')) return []
  const pages = new Map<string, PublisherPage>()
  for (const link of book.streamingLinks ?? []) {
    if (!link.reads) continue
    const url = URL.parse(link.url)
    if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) continue
    const publisher = byHost.get(url.hostname)
    if (!publisher || disabled.includes(publisher.origin)) continue
    url.hostname = publisher.host
    url.hash = ''
    if (!publisher.series(url)) continue
    const page = publisher.catalogue?.(url) ?? url
    if (publisher.series(page)) pages.set(page.href, { bookId: book.id, publisher, url: page })
  }
  return [...pages.values()]
}

// The same key as existing bookmarks. The reader always obtains its destination from this book's
// current validated catalogue. No publisher path, query or title is accepted from the route.
const keyOf = async (origin: string, url: string) => {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url))
  return origin + ':' + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Read only the signed-out public series page. The publisher opens chapter pages itself. */
export const publisherChapters = async ({ publisher, url }: PublisherPage, fetch: FetchLike, signal: AbortSignal): Promise<PublisherChapter[]> => {
  if (!publisher.series(url)) return []
  signal.throwIfAborted()
  const response = await fetch(url.href, { credentials: 'omit', referrerPolicy: 'no-referrer', signal })
  if (!response.ok) return []
  const html = await response.text()
  signal.throwIfAborted()
  const seen = new Set<string>()
  const result: PublisherChapter[] = []
  for (const entry of publisher.parse(html, url)) {
    signal.throwIfAborted()
    const chapter = URL.parse(entry.url)
    if (!chapter || !publisher.chapter(chapter) || seen.has(chapter.href)) continue
    seen.add(chapter.href)
    result.push({
      ...entry, title: entry.title.slice(0, 512), url: chapter.href, uri: await keyOf(publisher.origin, chapter.href),
      language: (entry.language ?? publisher.language).split('-')[0]!.toLowerCase(),
    })
    if (result.length >= 5000) break
  }
  return result
}
