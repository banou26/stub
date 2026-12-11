// The chapter a book's own reader address, `/read/<book>`, opens (./book.tsx), from the book's rows, the viewer's count
// and the places kept, so every case is tested without the page.

import type { ChapterPlatform, ChapterRow } from '../home/units'
import type { Tracked } from '../title/facts'
import type { KeptPosition } from '../../utils/watch-positions'

import { spokenLanguages } from '../home/units'
import { readRow } from '../title/facts'
import { newestKept, newestPosition } from '../../utils/watch-positions'

/**
 * How long the address waits for every tracker's count before it opens a chapter with the count it has. A tracker whose
 * site never answers would otherwise hold the waiting box for good, and the address is replaced once, so a count that
 * comes later is never read. The design's first value, not measured yet.
 */
export const COUNT_WAIT_MS = 5_000

/** The viewer's tracking of the book once its subscription answered for it: the summary, and each tracker's state. */
export type Counted = { summary?: Tracked, answers: readonly { state: string }[] }

/** A chapter to open: its uri, and whether at its end rather than at its top or its kept place. */
export type Opened = { uri: string, end: boolean }

const opened = (rows: readonly ChapterRow[], summary: Tracked, kept: KeptPosition[], languages: readonly string[], opens: (platform: ChapterPlatform) => boolean): Opened | null => {
  const readable = (row: ChapterRow) => row.platforms.filter(platform => platform.uri && opens(platform))
  const uris = (row: ChapterRow | undefined) => row ? readable(row).map(platform => platform.uri!) : []
  if (!rows.some(row => readable(row).length)) return null
  const { row: named } = readRow(rows, summary)
  // the place is the account's, where the languages are partly the device's: one kept on another device in another
  // language opens there
  const place = newestPosition(uris(named), kept)
  if (place) return { uri: place[0], end: false }
  const count = summary?.progress ?? 0
  const counted = rows.find(row => row.number === count)
  const last = counted && newestKept(uris(counted), kept)
  const holds = (language: string | undefined) => (row: ChapterRow) => readable(row).some(platform => platform.language === language)
  const first = (named && readable(named)[0]) ?? rows.flatMap(readable)[0]!
  const language = last
    ? readable(counted).find(platform => platform.uri === last[0])!.language
    : spokenLanguages(languages).find(spoken => rows.some(holds(spoken))) ?? first.language
  const own = rows.filter(holds(language))
  const at = (row: ChapterRow, end = false): Opened => ({ uri: readable(row).find(platform => platform.language === language)!.uri!, end })
  const next = readRow(own, summary).row
  if (next) return at(next)
  // caught up in that language: the chapter read last in it, at its end, which offers each other language's next one
  const read = own.find(row => row.number !== undefined && row.number <= count)
  if (read) return at(read, true)
  return named && readable(named).length ? { uri: first.uri!, end: false } : at(readRow(own, undefined).row!)
}

/**
 * The chapter `/read/<book>` opens among the book's `rows` (`chapterRows`) on a platform stub's reader `opens`, as the
 * book's big button names it (`readRow`) from the count in `tracking`:
 *
 * 1. on the named row, the newest place `kept` there that is not finished (`newestPosition`), on any platform and in any
 *    language;
 * 2. else in the language being read, that of the newest place kept on the count's own row, else the first of the viewer's
 *    `languages` the rows hold, else the named row's first platform's (the book's first edition), the row the button names
 *    among the rows in that language, on its platform in it;
 * 3. caught up in that language, the chapter read last in it, the newest of its rows at or under the count, at its end;
 * 4. else the named row's first platform, else the language's first chapter.
 *
 * Undefined while it waits: until the rows have `settled` and every tracker has answered (none `LOADING`), or once
 * `late` (COUNT_WAIT_MS), with what it has, as soon as that names a chapter or the rows have settled. Null where no row is
 * on a platform the reader opens.
 */
export const resolveBook = ({ rows, settled, tracking, kept, languages, late, opens }: {
  rows: readonly ChapterRow[]
  settled: boolean
  tracking: Counted | undefined
  kept: KeptPosition[]
  languages: readonly string[]
  late: boolean
  opens: (platform: ChapterPlatform) => boolean
}): Opened | null | undefined => {
  const counted = tracking !== undefined && !tracking.answers.some(answer => answer.state === 'LOADING')
  if (!late && !(settled && counted)) return undefined
  const found = opened(rows, tracking?.summary, kept, languages, opens)
  return found ?? (settled ? null : undefined)
}
