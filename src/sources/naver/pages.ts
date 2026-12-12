import type { FetchLike } from '../../worker/backoff'
import type { ChapterAnswer, ChapterPicture, ListedChapter } from '../reading/pages'

import { asking, attribute, GONE, isRedirect, NOT_OPENED, opened } from '../reading/chapter-page'
import { numberUnits } from '../reading/units'
import { chapterOf } from './address'
import { origin, PICTURES } from './extractor'

// Where the page names its pictures. This host refused one with no Referer, where `PICTURES` answered the same bytes at
// the same path (2026-12-12).
const LISTED = 'https://image-comic.pstatic.net/webtoon/'

// The page sizes no picture. Each picture measured was 690 wide: a recent chapter's 1600 tall but its last, an old
// chapter's anything from 805 to 14,300 tall (2026-12-12), so the strip takes each one's own height once it loads.
const STAND_IN = { width: 690, height: 1600, exact: false } as const

const pictureOf = (tag: string): ChapterPicture | undefined => {
  const url = URL.parse(attribute(tag, 'src') ?? '')
  // by its whole start, not its origin: an address carrying a name before the host has the host's origin
  return url?.href.startsWith(LISTED) ? { url: `${PICTURES}${url.pathname}`, ...STAND_IN } : undefined
}

// The page's script writes its state: `titleId: 747269,` in its title, its chapter as one line of JSON,
// `article: {"no":316,"subtitle":"...",...},`, and its neighbours as script, `no: '315'`, with `no: ''` for none and the
// next one's `charge` (2026-12-12)
const articleOf = (page: string): { no?: unknown, subtitle?: unknown } | undefined => {
  try {
    return JSON.parse(/^\s*article: (\{.*\}),$/m.exec(page)?.[1] ?? '')
  } catch {
    return undefined
  }
}

// The book lists two windows of 20 chapters. The reader page lists the free chapters between them too.
// Keep only an ordered index containing this chapter. A broken index must never cost the reader the pictures.
const listOf = (page: string, edition: string, current: string): ListedChapter[] | undefined => {
  const text = /^\s*articleList: (\[.*\]),$/m.exec(page)?.[1]
  if (!text) return
  try {
    const rows = JSON.parse(text) as { no: number, subtitle: string, charge: boolean }[]
    let previous = 0
    for (const row of rows) {
      if (!Number.isSafeInteger(row?.no) || row.no <= previous || typeof row.subtitle !== 'string' || typeof row.charge !== 'boolean') return
      previous = row.no
    }
    if (!rows.some(row => String(row.no) === current)) return
    const numbers = numberUnits(rows.map(row => ({ title: row.subtitle, sequence: row.no })))
    return rows.map((row, index) => ({
      uri: `${edition}-${row.no}`, title: row.subtitle, number: numbers[index]!.unitNumber, locked: row.charge,
    }))
  } catch {
    return undefined
  }
}

const answerOf = (page: string, { language, title, no }: NonNullable<ReturnType<typeof chapterOf>>): ChapterAnswer => {
  const article = articleOf(page)
  const named = /\btitleId: (\d+),/.exec(page)?.[1] === title && String(article?.no) === no
  // `content_image_` only: the age rating an old chapter shows above them is no picture of the chapter (2026-12-12)
  const pictures = [...page.matchAll(/<img\b[^>]*>/g)]
    .filter(([tag]) => /^content_image_\d+$/.test(attribute(tag, 'id') ?? ''))
    .map(([tag]) => pictureOf(tag))
  const neighbour = (name: string) => new RegExp(`\\b${name}: \\{([^}]*)\\}`).exec(page)?.[1] ?? ''
  const uriOf = (block: string) => {
    const at = /\bno: '(\d+)'/.exec(block)?.[1]
    return at ? `${origin}:${language}.${title}-${at}` : undefined
  }
  const next = neighbour('nextArticle')
  const list = named && listOf(page, `${origin}:${language}.${title}`, no)
  return opened(named, pictures, {
    ...(list && { list }),
    previous: uriOf(neighbour('prevArticle')),
    next: uriOf(next),
    nextLocked: /\bcharge: true\b/.test(next),
    title: typeof article?.subtitle === 'string' ? article.subtitle : undefined,
  })
}

/**
 * A Naver Webtoon chapter's pictures, read from its id alone (`ko.747269-316`) through `fetch`, signed out.
 *
 * The page is asked at the address `chapterOf` builds, with no header of stub's own, so every viewer's request is the
 * same and shares the relay's cached answer. A `retry` adds one throwaway `_` parameter, so no cache answers it.
 *
 * - The pictures, when the page names the id's title and chapter and lists at least one picture, each on
 *   image-comic.pstatic.net under `/webtoon/`, in reading order, each moved to the host that answers it with no Referer
 *   with its path, at a stand-in size of 690 by 1600 that is not `exact`, as the page sizes none. Beside them the
 *   chapter's title, the chapters before and after it in Naver's own order, and whether that next one is charged.
 *   A chapter's music is not read.
 * - Gone for a 404, and for an id naming no chapter, which asks nothing.
 * - Not opened for any redirect, never followed: a paid early chapter, a charged one, one that never existed and a work
 *   for adults are all answered one (2026-12-12). Not opened for any other page either.
 * - Any other status throws, as a fetch that fails does.
 */
export const pages = async (id: string, fetch: FetchLike, retry = false): Promise<ChapterAnswer> => {
  const chapter = chapterOf(id)
  if (!chapter) return GONE
  const response = await asking(fetch, retry)(chapter.address)
  if (response.status === 404) return GONE
  if (isRedirect(response)) return NOT_OPENED
  if (!response.ok) throw new Error(`HTTP ${response.status} for Naver Webtoon's chapter ${id}`)
  return answerOf(await response.text(), chapter)
}
