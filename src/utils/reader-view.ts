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

/** Where stub's reader draws its controls on a wide screen: in `bars` over the strip, the default, or a `sidebar` beside it. */
export type ReaderDisplay = 'bars' | 'sidebar'

/** The setting holding where the reader's controls are drawn: `sidebar`, or nothing for `bars`. */
export const READER_DISPLAY_KEY = 'stub.reader.display'

/** The bars unless the viewer picked the sidebar, and where storage cannot be read. */
export const readReaderDisplay = (): ReaderDisplay => settings.getItem(READER_DISPLAY_KEY) === 'sidebar' ? 'sidebar' : 'bars'

/** Keeps where the reader's controls are drawn and tells every watcher. */
export const setReaderDisplay = (display: ReaderDisplay) => {
  try {
    if (display === 'sidebar') settings.setItem(READER_DISPLAY_KEY, 'sidebar')
    else settings.removeItem(READER_DISPLAY_KEY)
  } catch {}
}

/** Calls `listener` whenever where the reader's controls are drawn changes, in this tab, in another one, or on the account. */
export const watchReaderDisplay = (listener: () => void): () => void => settings.watch(READER_DISPLAY_KEY, listener)

/** Vertical scroll is the default. Each horizontal choice specifies how to break a long strip. */
export const READER_MODES = ['scroll', 'gaps', 'overlap', 'image'] as const
export type ReaderMode = typeof READER_MODES[number]
export type PageMode = Exclude<ReaderMode, 'scroll'>
export const READER_MODE_KEY = 'stub.reader.mode'

/** Unknown settings from another version keep the usual scrolling reader. */
export const readReaderMode = (): ReaderMode => {
  const value = settings.getItem(READER_MODE_KEY)
  return READER_MODES.find(mode => value === mode) ?? 'scroll'
}

/** Keep the page-turn method with the other display choices. */
export const setReaderMode = (mode: ReaderMode) => {
  try {
    if (mode === 'scroll') settings.removeItem(READER_MODE_KEY)
    else settings.setItem(READER_MODE_KEY, mode)
  } catch {}
}

/** Report a change in this tab, another tab or the viewer's account. */
export const watchReaderMode = (listener: () => void): () => void => settings.watch(READER_MODE_KEY, listener)
