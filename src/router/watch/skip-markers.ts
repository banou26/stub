import type { ChapterKind, MediaChapter } from '@banou/media-player/chapters'

export type SkipKind = ChapterKind | 'recap'

// Files of Crunchyroll's cut sit -0.002 to +1.633 s from its length, Netflix's 2.000 s or more.
export const sameCut = (a: number, b: number | undefined) => b !== undefined && b > 0 && Math.abs(a - b) < 2

// The player's manual classifier also offers guesses such as Intro, Outro and unnamed 90 s chapters.
const namedSegment = (title: string): SkipKind | undefined => {
  if (/^(?:op|ncop|opening(?: theme)?|オープニング|op主題歌)\s*\d*$/i.test(title)) return 'opening'
  if (/^(?:ed|nced|ending(?: theme)?|(?:end |closing )?credits|エンディング|ed主題歌)\s*\d*$/i.test(title)) return 'ending'
  if (/^recap$/i.test(title)) return 'recap'
}

/** Automatic seeks require one clear, bounded interval for each kind. */
export const skipMarkers = (chapters: MediaChapter[], duration: number) => {
  const markers = new Map<SkipKind, MediaChapter>()
  const ambiguous = new Set<SkipKind>()
  for (const chapter of chapters) {
    const { title, start, end } = chapter
    const kind = namedSegment(title.trim())
    if (!kind || !(start >= 0 && end > start && end <= duration)) continue
    const length = end - start
    if (kind === 'recap' ? length > 180 : length < 15 || length > 120) continue
    if (kind === 'ending' ? start < duration * 0.6 : end > duration / 2) continue
    const previous = markers.get(kind)
    if (previous && (previous.start !== start || previous.end !== end)) ambiguous.add(kind)
    markers.set(kind, chapter)
  }
  for (const kind of ambiguous) markers.delete(kind)
  return markers
}
