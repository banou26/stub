import type { KeptPosition } from '../../utils/watch-positions'
import type { Tracked } from '../title/facts'
import type { ChapterRow } from '../home/units'

import { chooseIssue, issueKey, type ListedIssue, MANGA_PLUS, PAGE_UNITS } from '../../sources/reading/manga-plus'
import { editionOf } from '../home/units'

/** A manual choice overrides Continue only when this edition still lists the exact chapter. */
export const openIssue = (title: string, issues: ListedIssue[], summary: Tracked, kept: KeptPosition[], selected?: string) => {
  if (!selected) return chooseIssue(title, issues, summary, kept)
  const issue = issues.find(({ id }) => /^[1-9]\d*$/.test(id) && selected === issueKey(title, id))
  if (!issue) return
  const point = kept.findLast(([key]) => key === selected)
  return { ...issue, page: point?.length === 4 ? Math.max(1, Math.round(point[1] / PAGE_UNITS)) : 1 }
}

/** The chapter picker uses the publisher's current edition, including both ends of a partial list. */
export const issueList = (title: string, issues: ListedIssue[], progress = 0): ChapterRow[] => {
  const seen = new Set<string>()
  const rows: ChapterRow[] = []
  for (const { id, number } of issues) {
    if (!/^[1-9]\d*$/.test(id) || seen.has(id) || !Number.isFinite(number) || number < 0) continue
    seen.add(id)
    const uri = issueKey(title, id)
    rows.push({
      key: uri, number, pictures: [], read: progress > 0 && number <= progress,
      platforms: [{ origin: 'mangaplus', uri, url: MANGA_PLUS + '/viewer/' + id, own: true, access: 'NONE' }],
    })
  }
  return rows.sort((a, b) => b.number! - a.number!)
}

/** Keep the current publisher and language. A missing middle of a catalogue is never one Next press. */
export const publisherSteps = (rows: readonly ChapterRow[], uri: string) => {
  const edition = editionOf(rows, uri, platform => uri.startsWith(platform.origin + ':'))
  if (!edition) return
  const near = (to: typeof edition.next) => {
    const here = edition.row.number
    const there = to?.row.number
    if (here !== undefined && there !== undefined && Math.abs(there - here) <= 1) return to
  }
  return { row: edition.row, previous: near(edition.previous), next: near(edition.next) }
}
