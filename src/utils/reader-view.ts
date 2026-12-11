import { settings } from '../settings-store'

/** The widths stub's reader draws a chapter at on a wide screen, narrowest first; `chapter`, its own, is the default. */
export const READER_WIDTHS = ['narrow', 'chapter', 'full'] as const

export type ReaderWidth = typeof READER_WIDTHS[number]

/** The setting holding the reader's width: `narrow` or `full`, or nothing for `chapter`. */
export const READER_WIDTH_KEY = 'stub.reader.width'

/** The chapter's own width unless the viewer picked another, and where storage cannot be read or holds a width this version does not know. */
export const readReaderWidth = (): ReaderWidth => READER_WIDTHS.find(width => width === settings.getItem(READER_WIDTH_KEY)) ?? 'chapter'

/** Keeps the reader's width and tells every watcher. */
export const setReaderWidth = (width: ReaderWidth) => {
  try {
    if (width === 'chapter') settings.removeItem(READER_WIDTH_KEY)
    else settings.setItem(READER_WIDTH_KEY, width)
  } catch {}
}

/** Calls `listener` whenever the reader's width changes, in this tab, in another one, or on the account. */
export const watchReaderWidth = (listener: () => void): () => void => settings.watch(READER_WIDTH_KEY, listener)
