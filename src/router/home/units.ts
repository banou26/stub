import type { PublisherList } from '../../sources/publishers'
import type { ReaderSite } from '../../sources/publishers/types'
import type { ChapterList, ChapterReader } from './plugin-chapters'

/** One platform's row of a chapter, as the list's query answers a slot's handle. */
export type UnitNode = {
  reader?: ChapterReader
  publisher?: ReaderSite
  uri?: string | null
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
type ChapterAccess = typeof ACCESSES[number]

/**
 * A chapter on one platform. A built-in supplies the page URL and an added reader supplies a package identity.
 * In either case, only the chapter uri goes into the /read route.
 */
export type ChapterPlatform = { origin: string, uri?: string, title?: string, url?: string, language?: string, own: boolean, access: ChapterAccess, reader?: ChapterReader, publisher?: ReaderSite }

/**
 * A row of the list. `platforms` come in the editions' order, each language's from the most open (`chapterRows`), and
 * the row opens the first; its icons draw each platform once (`onceEach`). `pictures` are theirs in that order, to try
 * one after another. `read` is set on a row at or under the viewer's progress.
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
  platforms: nodes.map(node => ({
    origin: node.origin, uri: node.uri ?? undefined, title: node.titles?.[0]?.title, url: node.url ?? undefined, language: node.language ?? undefined,
    ...node.reader ? { reader: node.reader } : {},
    ...node.publisher ? { publisher: node.publisher } : {},
    own: own.includes(node.language ?? ''), access: accessOf(node),
  })),
  pictures: nodes.flatMap(node => node.thumbnails?.map(({ url }) => url) ?? []),
  read: false,
})

/** The viewer's `languages`, BCP 47 tags in their order, as a chapter's platform is matched on them: each first subtag once. */
export const spokenLanguages = (languages: readonly string[]): string[] => [...new Set(languages.map(tag => tag.split('-')[0]!.toLowerCase()))]

/** Only a known language can put two sites in the same group when choosing a chapter. */
export const languageKey = ({ language, origin }: Pick<UnitNode, 'language' | 'origin'>) => language || `origin:${origin}`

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
  return nodes.map(node => {
    const key = languageKey(node)
    return open.splice(open.findIndex(other => languageKey(other) === key), 1)[0]!
  })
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
 * comes from that first edition. Added readers join on a published number only. Their unnumbered chapters
 * remain separate, as do their numbered chapters when the built-in rows use local sequences.
 */
export const chapterRows = (slots: readonly UnitSlot[], languages: readonly string[], progress = 0, lists: readonly (ChapterList | PublisherList)[] = []): ChapterRow[] => {
  const own = spokenLanguages(languages)
  const ordered = editionOrder(own)
  const first = ordered(slots.flatMap(nodesOf))[0]
  const joins = !slots.some(slot => slot.unitSequence)
  const groups = slots.flatMap(slot => {
    const nodes = nodesOf(slot).filter(node => (joins && slot.unitNumber != null) || (node.origin === first?.origin && node.language === first.language))
    return nodes.length ? [{ slot, nodes }] : []
  })
  if (lists.length) {
    // A publisher's sequence is local. Never join by it, by title or by an absent number.
    const byNumber = new Map<number, UnitNode[]>()
    if (joins) for (const { slot, nodes } of groups) if (slot.unitNumber != null) byNumber.set(slot.unitNumber, nodes)
    for (const list of lists) {
      const publisher = 'publisher' in list ? list.publisher : undefined
      const reader = 'reader' in list ? list.reader : undefined
      const origin = 'reader' in list ? list.reader.origin : list.publisher.origin
      for (const chapter of list.chapters) {
        const { uri, number, title, language, access, releaseDate } = chapter
        let nodes = number === undefined ? undefined : byNumber.get(number)
        if (!nodes) {
          nodes = []
          groups.push({ slot: { uri, unitNumber: number }, nodes })
          if (number !== undefined) byNumber.set(number, nodes)
        }
        const url = publisher && 'url' in chapter ? chapter.url : undefined
        nodes.push({ publisher, reader, uri, origin, url, language, access: access?.toUpperCase(), releaseDate, titles: title ? [{ title }] : [] })
      }
    }
  }
  const rows = newestFirst(groups.map(({ slot, nodes }) => rowOf(slot, openFirst(ordered(nodes)), own)))
  const firstRead = progress > 0 ? rows.findIndex(row => row.number !== undefined && row.number <= progress) : -1
  return firstRead < 0 ? rows : rows.map((row, index) => index >= firstRead ? { ...row, read: true } : row)
}

/**
 * A row's `platforms` with each platform once: the edition of it the row's order puts first, the icon the row draws for
 * it. Its other editions are reached in the reader's language menu.
 */
export const onceEach = (platforms: readonly ChapterPlatform[]): ChapterPlatform[] =>
  platforms.filter((platform, index) => platforms.findIndex(other => other.origin === platform.origin) === index)

/** Where the list shows chapter `number`: the newest row numbered at or under it, else the last row. */
export const chapterAt = (rows: readonly ChapterRow[], number: number): number => {
  const at = rows.findIndex(row => row.number !== undefined && row.number <= number)
  return at < 0 ? rows.length - 1 : at
}

/**
 * Among the reader's copies of a single chapter in one language, stay with the current platform
 * while it opens the chapter. Otherwise take the first free copy in the row's order. If none opens,
 * leave the reader on the requested site where they can still sign in or open the publisher's page.
 */
export const platformFor = (copies: readonly ChapterPlatform[], current?: ChapterPlatform, refused?: ReadonlySet<string>) => {
  const here = current && (copies.find(item => item.uri === current.uri) ?? copies.find(item => item.origin === current.origin))
  const free = (item: ChapterPlatform) => item.access === 'NONE' && item.uri && !refused?.has(item.uri)
  return here && free(here) ? here : copies.find(free) ?? here ?? copies[0]
}

/**
 * Chapter `uri` on its own platform and the preferred copy on arrival. Previous and Next stay in
 * the same language. Each other language has one choice on the menu and one next chapter at the end.
 * Only the copies in the language being read share a place. A list numbered by a platform's own
 * sequence has only that platform on each row (`chapterRows`).
 */
export const editionOf = (
  rows: readonly ChapterRow[], uri: string, opens: (platform: ChapterPlatform) => boolean, refused?: ReadonlySet<string>,
) => {
  const at = rows.findIndex(row => row.platforms.some(platform => platform.uri === uri))
  if (at < 0) return undefined
  const row = rows[at]!
  const platform = row.platforms.find(item => item.uri === uri)!
  const language = languageKey(platform)
  const available = (item: ChapterPlatform) => item.uri && opens(item)
  const copies = (row: ChapterRow, key: string) => row.platforms.filter(item => languageKey(item) === key && available(item))
  const found = (range: readonly ChapterRow[], key: string) => {
    for (const row of range) {
      const source = platformFor(copies(row, key), key === language ? platform : undefined, refused)
      if (source) return { row, platform: source }
    }
  }
  const choices = (row: ChapterRow) => row.platforms.filter(available).map(languageKey)
  const menu = new Set(choices(row))
  const others = new Set([...menu, ...rows.flatMap(choices)])
  others.delete(language)
  const newer = rows.slice(0, at).reverse()
  const same = copies(row, language)
  return {
    row, platform,
    preferred: platformFor(same, platform, refused) ?? platform,
    addresses: same.map(item => item.uri!),
    previous: found(rows.slice(at + 1), language),
    next: found(newer, language),
    others: [...others].flatMap(key => found(newer, key) ?? []),
    editions: [...menu].map(key => key === language ? platform : platformFor(copies(row, key), undefined, refused)!),
  }
}
