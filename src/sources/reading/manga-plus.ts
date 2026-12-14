import type { KeptPosition } from '../../utils/watch-positions'
import type { Tracked } from '../../router/title/facts'

export const MANGA_PLUS = 'https://mangaplus.shueisha.co.jp'
export const MANGA_PLUS_HOSTS = ['mangaplus.shueisha.co.jp', 'jumpg-webapi.tokyo-cdn.com', 'jumpg-assets.tokyo-cdn.com']

/** A title id names a specific language edition. Only an official title link can select one. */
export const mangaPlusTitle = (url?: string) =>
  /^https:\/\/mangaplus\.shueisha\.co\.jp\/titles\/([1-9]\d*)\/?$/.exec(url ?? '')?.[1]

export type ListedIssue = { id: string, number: number }

/**
 * Runs inside the publisher's title page. Rows have no anchor. The thumbnail path names
 * both the edition and the chapter. Return just the public identifiers and printed numbers.
 */
export const listedIssues = (title: string): ListedIssue[] => {
  if (location.origin !== 'https://mangaplus.shueisha.co.jp' || location.pathname !== '/titles/' + title) return []
  const issues: ListedIssue[] = []
  for (const row of document.querySelectorAll('[class*="ChapterListItem-module_chapterListItem_"]')) {
    const name = row.querySelector('[class*="ChapterListItem-module_name_"]')?.textContent?.trim()
    const number = name && /^#(\d+(?:\.\d+)?)$/.exec(name)?.[1]
    const cover = row.querySelector('img[alt="thumbnail"]')
    const url = cover?.getAttribute('data-src') || cover?.getAttribute('src')
    if (!number || !url || !URL.canParse(url)) continue
    const { origin, pathname } = new URL(url)
    if (origin !== 'https://jumpg-assets.tokyo-cdn.com') continue
    const match = /^\/secure\/title\/(\d+)\/chapter\/([1-9]\d*)\/chapter_thumbnail\//.exec(pathname)
    if (match?.[1] === title && match[2]) issues.push({ id: match[2], number: Number(number) })
  }
  return issues
}

export const issueKey = (title: string, id: string) => `mangaplus:${title}-${id}`

// Reader positions below 30 units are discarded by the shared store. A page is 100 units.
export const PAGE_UNITS = 100

/** Resume a listed chapter, or open the first unread number. Never jump across a gap in the publisher's list. */
export const chooseIssue = (title: string, issues: ListedIssue[], summary: Tracked, kept: KeptPosition[]) => {
  const list = issues.filter(item => /^[1-9]\d*$/.test(item.id) && Number.isFinite(item.number) && item.number >= 0)
    .sort((a, b) => a.number - b.number)
  const count = summary?.status === 'COMPLETED' ? 0 : summary?.progress ?? 0
  const next = list.find(issue => (!count || issue.number > count) && issue.number <= count + 1)
  if (summary?.status === 'COMPLETED') return next && { ...next, page: 1 }
  // The publisher rotates chapters out of the list. Do not mistake an older save
  // for the current one when that happens. A tracked count can still name the next chapter.
  const point = kept.findLast(([key]) => key.startsWith(issueKey(title, '')))
  const active = point && list.find(item => issueKey(title, item.id) === point[0])
  if (point && !active && !count) return
  if (point && active && (active.number > count || !count)) {
    if (point.length === 4) return { ...active, page: Math.max(1, Math.round(point[1] / PAGE_UNITS)) }
    const after = list.find(item => item.number > active.number && item.number <= active.number + 1)
    return after && { ...after, page: 1 }
  }
  return next && { ...next, page: 1 }
}

/**
 * Read the publisher's own page counter. Its vertical viewer adds pages as they approach
 * the viewport, so advance only through the containers that have actually appeared.
 */
export const viewerPlace = ({ id, page }: { id: string, page?: number }) => {
  const chapter = /^\/viewer\/([1-9]\d*)$/.exec(location.pathname)?.[1]
  if (location.origin !== 'https://mangaplus.shueisha.co.jp' || !chapter) return
  const text = document.querySelector('[class*="Viewer-module_pageNumber_"]')?.textContent
  const match = text?.trim().match(/^(\d+)\s*\/\s*(\d+)$/)
  if (!match) return
  const current = Number(match[1])
  const total = Number(match[2])
  if (!current || current > total) return
  if (chapter === id && page && page <= total) {
    // A resize can tear down every page container and reset the counter. Only
    // actual input ends the seek early. Keep this flag on the document, which
    // survives those rebuilds, and discard the listeners together on first use.
    const viewer = document as Document & { stubResume?: AbortSignal }
    if (!viewer.stubResume) {
      const stop = new AbortController()
      viewer.stubResume = stop.signal
      const done = () => stop.abort()
      for (const event of ['keydown', 'pointerdown', 'wheel', 'touchstart']) {
        document.addEventListener(event, done, { capture: true, passive: true, signal: stop.signal })
      }
      setTimeout(done, 30_000)
    }
    if (viewer.stubResume.aborted) return { chapter, current, total, interacted: true }
    if (current >= page) return { chapter, current, total }
    const surface = document.querySelector<HTMLElement>('.zao-surface')
    const items = surface?.querySelectorAll<HTMLElement>('.zao-container')
    const target = items?.[Math.min(page, items.length) - 1]
    if (surface && target && target.offsetHeight > 0) {
      const offset = target.getBoundingClientRect().top - surface.getBoundingClientRect().top
      if (offset > 0) surface.scrollTop += offset
    }
  }
  return { chapter, current, total }
}
