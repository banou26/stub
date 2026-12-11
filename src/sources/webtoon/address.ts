// WEBTOON's addresses, with no imports, so the reading page builds a chapter's address without the source's code.

/** WEBTOON's site, where a chapter's page is read. */
export const originUrl = 'https://www.webtoons.com'

// A chapter's id, `en.2154-315`: its edition's language, title number and episode number
const CHAPTER = /^([a-z]{2,3})\.(\d+)-(\d+)$/

// Where an edition's path is not its id's language: the Traditional Chinese edition's is `/zh-hant/` (2026-12-11)
const PATHS: Record<string, string> = { zh: 'zh-hant' }

/**
 * A WEBTOON chapter from its id alone (`en.2154-315`): its title and episode numbers, and an address of its page built
 * with made-up slugs, which WEBTOON answered with one redirect to the chapter's real address in every language asked
 * (2026-12-11). Nothing for an id naming no chapter.
 */
export const chapterOf = (id: string) => {
  const [, language, title, episode] = CHAPTER.exec(id) ?? []
  return language && title && episode
    ? { title, episode, address: `${originUrl}/${PATHS[language] ?? language}/x/x/x/viewer?title_no=${title}&episode_no=${episode}` }
    : undefined
}
