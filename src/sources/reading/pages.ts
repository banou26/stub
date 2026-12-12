import type { FetchLike } from '../../worker/backoff'

import { site, siteAsks, type Site } from '../../site'
import { disabledOrigins } from '../../worker/disabled-origins'
import { pages as tapas } from '../tapas/pages'
import { pages as webtoon } from '../webtoon/pages'
import { READING_SITES, type ReadingSite } from './sites'

/**
 * A picture of a chapter: its address, and the size its platform draws it at, a height possibly fractional. `exact` is
 * false where the platform's page gives no size, so the size is a stand-in the picture's own replaces once it loads.
 */
export type ChapterPicture = { url: string, width: number, height: number, exact?: false }

/**
 * What reading a chapter's page answers:
 *
 * - `pictures`: every picture of the chapter, in reading order, and where the platform's page names them, the chapter's
 *   `title`, its `previous` and `next` chapters in the platform's own order as unit uris (none at either end), and
 *   whether that next chapter is locked, `nextLocked`;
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
  | { kind: 'pictures', pictures: ChapterPicture[], previous?: string, next?: string, nextLocked?: boolean, title?: string }
  | { kind: 'gone' }
  | { kind: 'not-opened', previous?: string, next?: string, signedIn?: boolean }

const PAGES: Partial<Record<ReadingSite['family'], (id: string, fetch: FetchLike, retry?: boolean) => Promise<ChapterAnswer>>> = { webtoon, tapas }

/**
 * A chapter's pictures for stub's own reader, by its unit's uri (`webtoon:en.2154-315`), read through `fetch`; `retry`
 * asks the platform afresh rather than an answer a cache holds. Answers `refused`, before any request, for a platform
 * the viewer turned off, a platform stub's own reader does not read, and on a site of stub's that asks no reading
 * platform (`siteAsks`); otherwise the platform's answer.
 */
export const readChapter = async (uri: string, fetch: FetchLike, retry = false, current: Site = site): Promise<ChapterAnswer | { kind: 'refused' }> => {
  const at = uri.indexOf(':')
  const [origin, id] = [uri.slice(0, Math.max(at, 0)), uri.slice(at + 1)]
  const family = READING_SITES.find(row => row.origin === origin)?.family
  const read = family && !disabledOrigins().has(origin) && siteAsks(origin, current) ? PAGES[family] : undefined
  return read ? await read(id, fetch, retry) : { kind: 'refused' }
}
