// Tapas's addresses, with no imports, so the reading page builds a chapter's address without the source's code.

/** Tapas's site, where an episode's page is read. */
export const originUrl = 'https://tapas.io'

// An episode's id, `en.solo_leveling_comic-2095753`: its series' id, the edition's language and the series' slug with
// each `-` written `_` (src/sources/reading/links.ts), then Tapas's own episode id after the last `-`
const CHAPTER = /^([a-z]{2,3}\.\w+)-(\d+)$/

/**
 * A Tapas episode from its id alone (`en.solo_leveling_comic-2095753`): its series' id, its episode id and its page's
 * address, which Tapas answered with no redirect (2026-12-12). Nothing for an id naming no episode.
 */
export const chapterOf = (id: string) => {
  const [, series, episode] = CHAPTER.exec(id) ?? []
  return series && episode ? { series, episode, address: `${originUrl}/episode/${episode}` } : undefined
}
