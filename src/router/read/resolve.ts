// The chapter a book's own reader address, `/read/<book>`, opens (./book.tsx), from the book's rows, the viewer's count
// and the places kept, so every case is tested without the page.

import type { ChapterPlatform, ChapterRow } from '../home/units'
import type { Tracked } from '../title/facts'
import type { KeptPosition } from '../../utils/watch-positions'

import { platformFor, spokenLanguages } from '../home/units'
import { readRow } from '../title/facts'
import { readEdition } from '../../sources/reading/links'
import { newestKept, newestPosition } from '../../utils/watch-positions'

/**
 * How long the address waits for every tracker's count before it opens a chapter with the count it has. A tracker whose
 * site never answers would otherwise hold the waiting box for good, and the address is replaced once, so a count that
 * comes later is never read. The design's first value, not measured yet.
 */
export const COUNT_WAIT_MS = 5_000

/** The viewer's tracking of the book once its subscription answered for it: the summary, and each tracker's state. */
export type Counted = { summary?: Tracked, answers: readonly { state: string }[] }

/** The chapter to open, at its end or its kept place. A lookup can name a chapter missing from the rows. */
export type Opened = { uri: string, end: boolean, lookup?: { uri: string, after: number } }

const opened = (rows: readonly ChapterRow[], summary: Tracked, kept: KeptPosition[], languages: readonly string[], opens: (platform: ChapterPlatform) => boolean): Opened | null => {
  const readable = (row: ChapterRow) => row.platforms.filter(platform => platform.uri && opens(platform))
  const uris = (row: ChapterRow | undefined) => row ? readable(row).map(platform => platform.uri!) : []
  // the row named among those it opens: a row of another platform alone, listed after the rest, would move the place
  // kept and the first edition
  const opening = rows.filter(row => readable(row).length)
  if (!opening.length) return null
  const { row: named } = readRow(opening, summary)
  // the place is the account's, where the languages are partly the device's: one kept on another device in another
  // language opens there
  const place = newestPosition(uris(named), kept)
  if (place) return { uri: place[0], end: false }
  const count = summary?.progress ?? 0
  const counted = rows.find(row => row.number === count)
  const last = counted && newestKept(uris(counted), kept)
  const holds = (language: string | undefined) => (row: ChapterRow) => readable(row).some(platform => platform.language === language)
  const first = readable(named ?? opening[0]!)[0]!
  const previous = last && readable(counted).find(platform => platform.uri === last[0])
  const language = previous ? previous.language : spokenLanguages(languages).find(spoken => rows.some(holds(spoken))) ?? first.language
  const own = rows.filter(holds(language))
  const at = (row: ChapterRow, end = false): Opened => ({ uri: platformFor(readable(row).filter(platform => platform.language === language), previous)!.uri!, end })
  const next = readRow(own, summary).row
  if (next) return at(next)
  // caught up in that language: the chapter read last in it, at its end, which offers each other language's next one
  const read = own.find(row => row.number !== undefined && row.number <= count)
  if (read) {
    const fallback = at(read, true)
    // A gap between Naver's first and newest 20 rows is not the end of the book. Only ask for the
    // index on opening Continue, never while drawing the button, and only in the reader's language.
    if (language && (last || spokenLanguages(languages).includes(language))) {
      const uri = own.filter(row => row.number !== undefined && row.number > count + 1).flatMap(readable)
        .find(item => item.language === language && item.origin === 'naver' && item.access === 'NONE')?.uri
      if (uri) return { ...fallback, lookup: { uri, after: count } }
    }
    return fallback
  }
  return named ? { uri: first.uri!, end: false } : at(readRow(own, undefined).row!)
}

// Whether every edition stub's reader shows that the book's `links` name has a chapter among `rows`: the platforms answer
// one after another, Naver Webtoon's list before WEBTOON's, so rows that hold some editions alone could open a Korean
// chapter for a reader of English. Not while the links are not known.
const complete = (rows: readonly ChapterRow[], links: readonly { url: string }[] | null | undefined) =>
  !!links && links.every(link => {
    const edition = readEdition(link.url)
    return !edition || rows.some(row => row.platforms.some(platform => platform.origin === edition.origin && platform.language === edition.language))
  })

/**
 * The chapter `/read/<book>` opens among the book's `rows` (`chapterRows`) on a platform stub's reader `opens`, as the
 * book's big button names it (`readRow`) from the count in `tracking`, among the rows holding such a platform:
 *
 * 1. on the named row, the newest place `kept` there that is not finished (`newestPosition`), on any platform and in any
 *    language;
 * 2. else in the language being read, that of the newest place kept on the count's own row, else the first of the viewer's
 *    `languages` the rows hold, else that of the first platform it opens on the named row, in the editions' order (the
 *    book's first edition), else with no row named on the newest row: the row the button names among the rows in that
 *    language, on its platform in it;
 * 3. caught up in that language, the chapter read last in it, the newest of its rows at or under the count, at its end;
 * 4. else the named row's first platform, else the language's first chapter.
 *
 * Undefined while it waits: until every tracker has answered (none `LOADING`) and the rows are complete, each edition
 * stub's reader shows that the book's `links` name holding a chapter (undefined while the links are not known), or have
 * `settled`; or once `late` (COUNT_WAIT_MS), with what it has, as soon as that names a chapter or the rows have settled.
 * Null where no row is on a platform the reader opens. The book's big button reads it too, never `late`, so the chapter
 * it names is the one this address opens.
 */
export const resolveBook = ({ rows, settled, links, tracking, kept, languages, late, opens }: {
  rows: readonly ChapterRow[]
  settled: boolean
  links: readonly { url: string }[] | null | undefined
  tracking: Counted | undefined
  kept: KeptPosition[]
  languages: readonly string[]
  late: boolean
  opens: (platform: ChapterPlatform) => boolean
}): Opened | null | undefined => {
  const counted = tracking !== undefined && !tracking.answers.some(answer => answer.state === 'LOADING')
  if (!late && !(counted && (settled || complete(rows, links)))) return undefined
  const found = opened(rows, tracking?.summary, kept, languages, opens)
  return found ?? (settled ? null : undefined)
}
