// Naver Webtoon's addresses, with no imports, so the reading page builds a chapter's address without the source's code.

/** Naver Webtoon's site, where a chapter's page is read. */
export const originUrl = 'https://comic.naver.com'

// A chapter's id, `ko.747269-316`: its edition's language, Naver's title id and the chapter's own count, its `no`
const CHAPTER = /^([a-z]{2,3})\.(\d+)-(\d+)$/

/**
 * A Naver Webtoon chapter from its id alone (`ko.747269-316`): its language, title id and `no`, and its page's address,
 * the one its list's row names. Nothing for an id naming no chapter.
 */
export const chapterOf = (id: string) => {
  const [, language, title, no] = CHAPTER.exec(id) ?? []
  return language && title && no ? { language, title, no, address: `${originUrl}/webtoon/detail?titleId=${title}&no=${no}` } : undefined
}
