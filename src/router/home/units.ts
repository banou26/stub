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

/**
 * A chapter as the list's query answers it: one slot, its handles the platforms that list it, joined by number. A slot
 * with no number, or numbered by its platform's own count (`unitSequence`), holds one platform's row alone.
 */
export type UnitSlot = {
  uri?: string | null
  unitNumber?: number | null
  unitSequence?: boolean | null
  handles?: readonly { relation: string, node: UnitNode }[] | null
}

// what reading a chapter on its platform needs, the most open first; an access the list does not know reads as NONE
const ACCESSES = ['NONE', 'ACCOUNT', 'PAID'] as const

/** What reading a chapter on its platform needs: nothing (`NONE`, or not known), an account, or a payment. */
export type ChapterAccess = typeof ACCESSES[number]

/** A platform's page for a chapter, whether it is in one of the viewer's languages, and what reading it there needs. */
export type ChapterPlatform = { origin: string, url: string, language?: string, own: boolean, access: ChapterAccess }

/**
 * A row of the list. `platforms` come in the editions' order, each language's from the most open (`chapterRows`), and
 * the row opens the first. `pictures` are theirs in that order, to try one after another. `read` is set on a row at or
 * under the viewer's progress.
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

const nodesOf = (slot: UnitSlot) => (slot.handles ?? []).flatMap(({ relation, node }) => relation === 'SAME_AS' && node.url ? [node] : [])

const accessOf = (node: UnitNode) => ACCESSES.find(access => access === node.access) ?? 'NONE'

const rowOf = (slot: UnitSlot, nodes: readonly UnitNode[], own: readonly string[]): ChapterRow => ({
  key: slot.uri ?? nodes.map(node => node.url).join(),
  number: slot.unitNumber ?? undefined,
  title: nodes.find(node => node.titles?.length)?.titles?.[0]?.title,
  date: nodes.find(node => node.releaseDate)?.releaseDate ?? undefined,
  platforms: nodes.map(node => ({ origin: node.origin, url: node.url!, language: node.language ?? undefined, own: own.includes(node.language ?? ''), access: accessOf(node) })),
  pictures: nodes.flatMap(node => node.thumbnails?.map(({ url }) => url) ?? []),
  read: false,
})

/** The editions' order: the `own` languages in their order, then English, then the others as given. */
const editionOrder = (own: readonly string[]) => {
  const ranked = [...new Set([...own, 'en'])]
  const rank = (node: UnitNode) => {
    const at = ranked.indexOf(node.language ?? '')
    return at < 0 ? ranked.length : at
  }
  return (nodes: readonly UnitNode[]) => [...nodes].sort((a, b) => rank(a) - rank(b))
}

/**
 * `nodes`, in the editions' order, each language's taking that language's places from the most open: the one anyone
 * reads, then one that needs an account, then one that needs a payment.
 */
const openFirst = (nodes: readonly UnitNode[]) => {
  const open = [...nodes].sort((a, b) => ACCESSES.indexOf(accessOf(a)) - ACCESSES.indexOf(accessOf(b)))
  return nodes.map(({ language }) => open.splice(open.findIndex(node => node.language === language), 1)[0]!)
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
 * viewer's chapter `progress` reaches down. `languages` are the viewer's, BCP 47 tags in the viewer's order, matched on
 * their first subtag.
 *
 * One order ranks a book's editions, each a platform in one language: the viewer's languages in their order, then
 * English, then the others in the engine's order. A row's platforms come in it, the platforms of one language among
 * themselves by what reading the chapter there needs, nothing first, then an account, then a payment, so the row opens,
 * and takes its title and date from, the first. A numbered chapter's row carries every edition that has its number. A
 * row that joins no other edition, a special, comes from the book's first edition alone, so the editions never repeat
 * one special. And where any edition numbers its list by its platform's own count, numbers join nothing, so every row
 * comes from that first edition: two editions never list one chapter twice.
 */
export const chapterRows = (slots: readonly UnitSlot[], languages: readonly string[], progress = 0): ChapterRow[] => {
  const own = [...new Set(languages.map(tag => tag.split('-')[0]!.toLowerCase()))]
  const ordered = editionOrder(own)
  const first = ordered(slots.flatMap(nodesOf))[0]
  const joins = !slots.some(slot => slot.unitSequence)
  const rows = newestFirst(slots.flatMap(slot => {
    const nodes = openFirst(ordered(nodesOf(slot).filter(node => (joins && slot.unitNumber != null) || (node.origin === first?.origin && node.language === first.language))))
    return nodes.length ? [rowOf(slot, nodes, own)] : []
  }))
  const firstRead = progress > 0 ? rows.findIndex(row => row.number !== undefined && row.number <= progress) : -1
  return firstRead < 0 ? rows : rows.map((row, index) => index >= firstRead ? { ...row, read: true } : row)
}

/** Where the list shows chapter `number`: the newest row numbered at or under it, else the last row. */
export const chapterAt = (rows: readonly ChapterRow[], number: number): number => {
  const at = rows.findIndex(row => row.number !== undefined && row.number <= number)
  return at < 0 ? rows.length - 1 : at
}
