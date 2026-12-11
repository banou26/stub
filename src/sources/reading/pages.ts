import type { FetchLike } from '../../worker/backoff'

import { site, siteAsks, type Site } from '../../site'
import { disabledOrigins } from '../../worker/disabled-origins'
import { pages as webtoon } from '../webtoon/pages'
import { READING_SITES, type ReadingSite } from './sites'

/** A picture of a chapter: its address, and the size its platform draws it at, a height possibly fractional. */
export type ChapterPicture = { url: string, width: number, height: number }

/**
 * What reading a chapter's page answers:
 *
 * - `pictures`: every picture of the chapter, in reading order;
 * - `gone`: the platform answered that the chapter is not there, as it answers a chapter no longer free and one that
 *   never existed alike;
 * - `not-opened`: the platform answered a page that shows no chapter, or shows another than the one asked.
 *
 * A read that fails (a relay error, a 5xx, no network) throws.
 */
export type ChapterAnswer = { kind: 'pictures', pictures: ChapterPicture[] } | { kind: 'gone' | 'not-opened' }

const PAGES: Partial<Record<ReadingSite['family'], (id: string, fetch: FetchLike, retry?: boolean) => Promise<ChapterAnswer>>> = { webtoon }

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
