// A book's chapter list as its page draws it, from the slots the engine joined. No imports, so every rule is tested
// alone.

/** One platform's row of a chapter, as the list's query answers a slot's handle. */
export type UnitNode = {
  origin: string
  url?: string | null
  language?: string | null
  access?: string | null
  releaseDate?: string | null
  titles?: readonly { title: string }[] | null
  thumbnails?: readonly { url: string }[] | null
}

/** A chapter as the list's query answers it: one slot, its handles the platforms that list it, joined by number. */
export type UnitSlot = {
  uri?: string | null
  unitNumber?: number | null
  handles?: readonly { relation: string, node: UnitNode }[] | null
}

/** A platform's page for a chapter, and whether it is in the viewer's language. */
export type ChapterPlatform = { origin: string, url: string, language?: string, own: boolean }

/**
 * A row of the list. `platforms` come in reading order: those in the viewer's language first, then free before an
 * account before paid, else as the engine ranked them, and the row opens the first. `pictures` are theirs in that order,
 * to try one after another. `read` is set on a row at or under the viewer's progress.
 */
export type ChapterRow = {
  key: string
  number?: number
  title?: string
  date?: string
  platforms: ChapterPlatform[]
  pictures: string[]
  read: boolean
}

const ACCESS_RANK: Record<string, number> = { ACCOUNT: 1, PAID: 2 }

const rowOf = (slot: UnitSlot, spoken: string): ChapterRow => {
  const rank = (node: UnitNode) => (node.language === spoken ? 0 : 3) + (ACCESS_RANK[node.access ?? ''] ?? 0)
  const nodes = (slot.handles ?? [])
    .flatMap(({ relation, node }) => relation === 'SAME_AS' && node.url ? [node] : [])
    .sort((a, b) => rank(a) - rank(b))
  return {
    key: slot.uri ?? nodes.map(node => node.url).join(),
    number: slot.unitNumber ?? undefined,
    title: nodes.find(node => node.titles?.length)?.titles?.[0]?.title,
    date: nodes.find(node => node.releaseDate)?.releaseDate ?? undefined,
    platforms: nodes.map(node => ({ origin: node.origin, url: node.url!, language: node.language ?? undefined, own: node.language === spoken })),
    pictures: nodes.flatMap(node => node.thumbnails?.map(({ url }) => url) ?? []),
    read: false,
  }
}

const timeOf = (row: ChapterRow) => row.date ? Date.parse(row.date) : Number.NaN

/**
 * Newest first: the numbered rows by number, and each row with no number (a special, a chapter's later part) just above
 * the newest numbered row dated on or before it, the newest of them first; one dated before every numbered row, or not
 * at all, goes last. A list with no number at all is its rows by date.
 */
export const newestFirst = (rows: readonly ChapterRow[]): ChapterRow[] => {
  const numbered = rows.filter(row => row.number !== undefined).sort((a, b) => b.number! - a.number!)
  const specials = rows.filter(row => row.number === undefined).sort((a, b) => (timeOf(b) || 0) - (timeOf(a) || 0))
  const placed = new Map<ChapterRow | undefined, ChapterRow[]>()
  for (const special of specials) {
    const under = numbered.find(row => timeOf(row) <= timeOf(special))
    placed.set(under, [...placed.get(under) ?? [], special])
  }
  return [...numbered.flatMap(row => [...placed.get(row) ?? [], row]), ...placed.get(undefined) ?? []]
}

/**
 * The list a book's page draws from its unit slots: a row each, newest first, read from the newest numbered row the
 * viewer's chapter `progress` reaches down. `language` is the viewer's, a BCP 47 tag, matched on its first subtag.
 */
export const chapterRows = (slots: readonly UnitSlot[], language: string, progress = 0): ChapterRow[] => {
  const spoken = language.split('-')[0]!.toLowerCase()
  const rows = newestFirst(slots.map(slot => rowOf(slot, spoken)).filter(row => row.platforms.length))
  const firstRead = progress > 0 ? rows.findIndex(row => row.number !== undefined && row.number <= progress) : -1
  return firstRead < 0 ? rows : rows.map((row, index) => index >= firstRead ? { ...row, read: true } : row)
}

/** Where the list shows chapter `number`: the newest row numbered at or under it, else the last row. */
export const chapterAt = (rows: readonly ChapterRow[], number: number): number => {
  const at = rows.findIndex(row => row.number !== undefined && row.number <= number)
  return at < 0 ? rows.length - 1 : at
}
