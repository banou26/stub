import type { WidgetData } from '@banou/social'

/** The most picks a panel holds and the shelf draws: 12 show whole at every panel width. */
export const MAX_PICKS = 12

/** Social's cap on a panel's data: the UTF-8 bytes of its JSON, every object's keys sorted. */
export const MAX_DATA_BYTES = 2_048

/**
 * A kept title's most bytes as Social counts them, inside its JSON: 120 Latin letters, 40 Japanese characters. With a
 * cover's name of at most 33 characters, 12 picks are at most 1,949 bytes, so they always fit Social's cap.
 */
export const TITLE_BYTES = 120

/**
 * One pick as the panel keeps it: the cover's file name on AniList's picture host, which names the work's AniList id
 * as well (`bx154587-qQTzQnEJJ3oB.jpg` is 154587), or the bare id of a work AniList has no cover file for; and the
 * title the holder saw when picking it.
 */
export type AnimePick = readonly [cover: string | number, title: string]

// AniList's cover file names: a size prefix (`bx`, `nx`, `b`), the id, a hash (12 characters in every one seen)
const COVER = /^[a-z]{0,2}(\d{1,9})-[A-Za-z0-9]{4,16}\.(?:jpg|jpeg|png|gif|webp)$/
const MAX_ID = 999_999_999

// what Social refuses in a string, and the whole save with it: C0 and C1 controls, DEL, and the text direction
// embeddings, overrides and isolates (social src/package/identity/text.ts, `isControl`)
const refused = (code: number) =>
  code <= 0x1f || (code >= 0x7f && code <= 0x9f) || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)

const encoder = new TextEncoder()

/** The bytes Social counts for `text` inside its JSON. */
const bytesIn = (text: string) => encoder.encode(JSON.stringify(text)).length - 2

const ELLIPSIS = '…'

/**
 * `raw` as one line of at most `most` bytes that Social keeps as it is: well formed, NFC, what Social refuses turned to
 * spaces, every run of spaces one. A longer line is cut after its last whole word that fits, or its last whole
 * character where the first word alone is too long, and ends with an ellipsis.
 */
export const cutTitle = (raw: string, most = TITLE_BYTES) => {
  const line = Array.from(raw.toWellFormed(), char => refused(char.codePointAt(0)!) ? ' ' : char).join('')
    .replace(/\s+/gu, ' ').normalize('NFC').trim()
  if (bytesIn(line) <= most) return line
  const budget = most - bytesIn(ELLIPSIS)
  const kept = (granularity: 'word' | 'grapheme') => {
    let text = ''
    for (const { segment } of new Intl.Segmenter(undefined, { granularity }).segment(line)) {
      if (bytesIn(`${text}${segment}`.trimEnd().normalize('NFC')) > budget) break
      text += segment
    }
    return text.trimEnd().normalize('NFC')
  }
  return `${kept('word') || kept('grapheme')}${ELLIPSIS}`
}

/** The work's AniList id, read off its cover's file name. */
export const idOf = (cover: AnimePick[0]) => typeof cover === 'number' ? cover : Number(COVER.exec(cover)?.[1] ?? 0)

const coverOk = (cover: unknown): cover is AnimePick[0] =>
  typeof cover === 'number' ? Number.isInteger(cover) && cover > 0 && cover <= MAX_ID : typeof cover === 'string' && COVER.test(cover)

/** `raw` as a pick, or null when it is not one: a third element, which an older look kept a note in, is left out. */
const pickOf = (raw: unknown): AnimePick | null => {
  if (!Array.isArray(raw)) return null
  const [cover, title] = raw as unknown[]
  const kept = typeof title === 'string' ? cutTitle(title) : ''
  return coverOk(cover) && kept !== '' ? [cover, kept] : null
}

/**
 * The picks a panel's data holds, in order, never more than `MAX_PICKS`: whatever else the data holds (a look an older
 * version kept, a note, a field of a later one, garbage) is left out, and so is a pick that is not one or names a work
 * already picked. Never throws.
 */
export const readPicks = (data: unknown): AnimePick[] => {
  const raw = typeof data === 'object' && data !== null ? (data as { picks?: unknown }).picks : undefined
  if (!Array.isArray(raw)) return []
  const picks: AnimePick[] = []
  for (const item of raw) {
    const pick = pickOf(item)
    if (pick && !picks.some(one => idOf(one[0]) === idOf(pick[0]))) picks.push(pick)
    if (picks.length === MAX_PICKS) break
  }
  return picks
}

/** `picks` as the panel's data, its keys in Social's order, or null for no pick: an emptied list saves no data. */
export const dataOf = (picks: readonly AnimePick[]): WidgetData | null => picks.length === 0 ? null : { picks: picks.map(([cover, title]) => [cover, title]), v: 1 }

/** The bytes Social counts for `data`. */
export const bytesOf = (data: WidgetData | null) => encoder.encode(JSON.stringify(data)).length

/** Whether a panel may hold `picks`: at most `MAX_PICKS`, within Social's cap. */
export const fits = (picks: readonly AnimePick[]) => picks.length <= MAX_PICKS && bytesOf(dataOf(picks)) <= MAX_DATA_BYTES

const HOST = 'https://s4.anilist.co/file/anilistcdn/media/anime/cover'

/**
 * A cover's files on AniList's picture host, for an `<img>`'s src and srcset: `small` is 100 px wide, `medium` 230 and,
 * for a file AniList names with `bx` or `nx`, `large` 460. Null for a bare id.
 */
export const coverSources = (cover: AnimePick[0]) => {
  if (typeof cover === 'number') return null
  const large = /^[a-z]x/.test(cover) ? `, ${HOST}/large/${cover} 460w` : ''
  return { src: `${HOST}/medium/${cover}`, srcSet: `${HOST}/small/${cover} 100w, ${HOST}/medium/${cover} 230w${large}` }
}

/** Where a press on a pick leads: the work's page in Stub, which grows the AniList id into the work's whole cluster. */
export const stubLink = (cover: AnimePick[0]) => `https://stub.fkn.app/title/ag:(anilist:${idOf(cover)})`

/** What an AniList search answers of one work, as far as the picker needs it. */
export type Found = {
  id: number
  title: { english?: string | null, romaji?: string | null, native?: string | null }
  coverImage?: { extraLarge?: string | null } | null
  format?: string | null
  seasonYear?: number | null
}

/**
 * A work AniList found, as a pick: its cover's file name, else its id, and its English title where AniList has one,
 * else the romanised one, as Stub's own pages choose them (src/person/index.ts, `anilistTitleOf`).
 */
export const pickFrom = ({ id, title, coverImage }: Found): AnimePick => {
  const file = coverImage?.extraLarge?.split('/').pop() ?? ''
  const name = title.english?.trim() || title.romaji?.trim() || title.native?.trim() || String(id)
  return [COVER.test(file) && idOf(file) === id ? file : id, cutTitle(name)]
}
