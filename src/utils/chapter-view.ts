import { settings } from '../settings-store'

/** How a book's chapter rows are drawn: `compact`, one line each, or `normal`, as an anime's episode rows are. */
export type ChapterView = 'compact' | 'normal'

/** The setting holding how a book's chapter rows are drawn: `normal`, or nothing for `compact`. */
export const CHAPTER_VIEW_KEY = 'stub.chapters.view'

/** Compact unless the viewer picked normal, and compact when storage cannot be read. */
export const readChapterView = (): ChapterView => settings.getItem(CHAPTER_VIEW_KEY) === 'normal' ? 'normal' : 'compact'

/** Keeps how a book's chapter rows are drawn, and tells every watcher. */
export const setChapterView = (view: ChapterView) => {
  try {
    if (view === 'normal') settings.setItem(CHAPTER_VIEW_KEY, 'normal')
    else settings.removeItem(CHAPTER_VIEW_KEY)
  } catch {}
}

/** Calls `listener` whenever how a book's chapter rows are drawn changes, in this tab, in another one, or on the account. */
export const watchChapterView = (listener: () => void): () => void => settings.watch(CHAPTER_VIEW_KEY, listener)
