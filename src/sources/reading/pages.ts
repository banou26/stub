import type { FetchLike } from '../../worker/backoff'

import { site, siteAsks, type Site } from '../../site'
import { disabledOrigins } from '../../worker/disabled-origins'
import { pages as naver } from '../naver/pages'
import { pages as tapas } from '../tapas/pages'
import { pages as webtoon } from '../webtoon/pages'
import { READING_SITES, type ReadingSite } from './sites'

/**
 * A picture of a chapter: its address, and the size its platform draws it at, a height possibly fractional. `exact` is
 * false where the platform's page gives no size, so the size is a stand-in the picture's own replaces once it loads.
 */
export type ChapterPicture = { url: string, width: number, height: number, exact?: false }

/** A chapter listed on the chapter page itself, including those outside the book's first and latest rows. */
export type ListedChapter = { uri: string, title: string, number?: number, locked: boolean }

/**
 * What reading a chapter's page answers:
 *
 * - `pictures`: every picture of the chapter, in reading order, and where the platform's page names them, the chapter's
 *   `title`, its `previous` and `next` chapters in the platform's own order as unit uris (none at either end), and
 *   whether that next chapter is locked, `nextLocked`, and the chapter index on the page, `list`;
 * - `gone`: the platform answered that the chapter is not there, as it answers a chapter no longer free and one that
 *   never existed alike;
 * - `not-opened`: the platform answered a page that shows no chapter, or shows another than the one asked; where that
 *   page names the chapter asked and its `previous` and `next` chapters, they are given as for `pictures`; on a read with
 *   the viewer's own session, `signedIn` is whether that page said the session is logged in to the platform, where it
 *   said.
 *
 * A read that fails (a relay error, a 5xx, no network) throws.
 */
export type ChapterAnswer =
  | { kind: 'pictures', pictures: ChapterPicture[], previous?: string, next?: string, nextLocked?: boolean, title?: string, list?: ListedChapter[] }
  | { kind: 'gone' }
  | { kind: 'not-opened', previous?: string, next?: string, signedIn?: boolean }

const PAGES: Partial<Record<ReadingSite['family'], (id: string, fetch: FetchLike, retry?: boolean) => Promise<ChapterAnswer>>> = { webtoon, tapas, naver }

/**
 * A chapter's read on the viewer's own session on its platform, by the chapter's id: the platform's answer, or nothing
 * where the viewer has not connected the platform on this device, so nothing was sent.
 */
export type SessionRead = (id: string) => Promise<ChapterAnswer | undefined>

/** The reads on the viewer's own session, by platform. */
export type SessionReads = Partial<Record<ReadingSite['family'], SessionRead>>

/**
 * A chapter's pictures for stub's own reader, by its unit's uri (`webtoon:en.2154-315`), read through `fetch`; `retry`
 * asks the platform afresh rather than an answer a cache holds. Answers `refused`, before any request, for a platform
 * the viewer turned off, a platform stub's own reader does not read, and on a site of stub's that asks no reading
 * platform (`siteAsks`); otherwise the platform's answer. Where the platform did not open the chapter and `sessions`
 * reads the platform on the viewer's own session, the chapter is read again there and that read's answer stands, unless
 * it sent nothing; a page it reads that names no chapter before or after keeps those the signed out page named. Only a
 * chapter the viewer opened themselves is given `sessions`, never one read ahead.
 */
export const readChapter = async (uri: string, fetch: FetchLike, retry = false, current: Site = site, sessions: SessionReads = {}): Promise<ChapterAnswer | { kind: 'refused' }> => {
  const at = uri.indexOf(':')
  const [origin, id] = [uri.slice(0, Math.max(at, 0)), uri.slice(at + 1)]
  const family = READING_SITES.find(row => row.origin === origin)?.family
  const read = family && !disabledOrigins().has(origin) && siteAsks(origin, current) ? PAGES[family] : undefined
  if (!read) return { kind: 'refused' }
  const answer = await read(id, fetch, retry)
  const own = answer.kind === 'not-opened' ? await sessions[family!]?.(id) : undefined
  if (!own) return answer
  if (answer.kind !== 'not-opened' || own.kind !== 'not-opened') return own
  return { ...own, previous: own.previous ?? answer.previous, next: own.next ?? answer.next }
}
