import type { EntryDetailsSubscription, FuzzyDateInput, ListEntryInput } from '../generated/graphql'

export const supportsEntryDetails = (tracker: string) => tracker === 'stub' || tracker === 'anilist'

export type DetailAnswer = NonNullable<EntryDetailsSubscription['tracking']>['answers'][number]
type Entry = NonNullable<DetailAnswer['entry']>

const dateText = (date?: FuzzyDateInput | null) => date?.year
  ? [String(date.year).padStart(4, '0'), ...[date.month, date.day].flatMap(part => part == null ? [] : String(part).padStart(2, '0'))].join('-')
  : ''

// Never fill in a missing month or day. Both services can keep partial dates.
export const parseEntryDate = (value: string): FuzzyDateInput | null | undefined => {
  if (!value) return null
  if (!/^\d{4}(-\d{2}(-\d{2})?)?$/.test(value)) return
  const [year, month, day] = value.split('-').map(Number)
  if (!year || (month != null && (month < 1 || month > 12))) return
  if (day != null && (day < 1 || day > new Date(Date.UTC(year + 400, month!, 0)).getUTCDate())) return
  return { year, ...month && { month }, ...day && { day } }
}

export const draftOf = (entry: Entry) => ({
  rewatchCount: String(entry.rewatchCount ?? 0),
  startedAt: dateText(entry.startedAt),
  completedAt: dateText(entry.completedAt),
  notes: entry.notes,
  isPrivate: entry.isPrivate,
  favorite: entry.favorite,
  customLists: entry.customLists,
})

type Draft = ReturnType<typeof draftOf>

export const changedFields = (before: Draft, next: Draft) => {
  const patch: ListEntryInput = {}
  if (before.rewatchCount !== next.rewatchCount) {
    if (!/^\d+$/.test(next.rewatchCount) || Number(next.rewatchCount) > 2_147_483_647) return
    patch.rewatchCount = Number(next.rewatchCount)
  }
  for (const key of ['startedAt', 'completedAt'] as const) {
    if (before[key] === next[key]) continue
    const date = parseEntryDate(next[key])
    if (date === undefined) return
    patch[key] = date
  }
  if (before.notes != null && next.notes !== before.notes) patch.notes = next.notes
  if (before.isPrivate != null && next.isPrivate !== before.isPrivate) patch.isPrivate = next.isPrivate
  if (before.favorite != null && next.favorite !== before.favorite) patch.favorite = next.favorite
  if (before.customLists && next.customLists && (before.customLists.length !== next.customLists.length
    || before.customLists.some(name => !next.customLists!.includes(name)))) patch.customLists = next.customLists
  return patch
}
