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

/**
 * How stub's reader moves through a chapter: `scroll`, the default, the window scrolling the strip; or a page at a time,
 * the reader turning the pages: `gaps`, each page ending at a gap between panels in its last third where it finds one,
 * else as `overlap`; `overlap`, each page a screen of the strip, the next showing again the last 12 percent of the one
 * before; `image`, each of the chapter's pictures a page, whole.
 */
export const READER_MODES = ['scroll', 'gaps', 'overlap', 'image'] as const

export type ReaderMode = typeof READER_MODES[number]

/** The reading modes that turn pages. */
export type PageMode = Exclude<ReaderMode, 'scroll'>

/** The setting holding how the reader moves: `gaps`, `overlap` or `image`, or nothing for `scroll`. */
export const READER_MODE_KEY = 'stub.reader.mode'

/** Scrolling unless the viewer picked another mode, and where storage cannot be read or holds a mode this version does not know. */
export const readReaderMode = (): ReaderMode => READER_MODES.find(mode => mode === settings.getItem(READER_MODE_KEY)) ?? 'scroll'

/** Keeps how the reader moves and tells every watcher. */
export const setReaderMode = (mode: ReaderMode) => {
  try {
    if (mode === 'scroll') settings.removeItem(READER_MODE_KEY)
    else settings.setItem(READER_MODE_KEY, mode)
  } catch {}
}

/** Calls `listener` whenever how the reader moves changes, in this tab, in another one, or on the account. */
export const watchReaderMode = (listener: () => void): () => void => settings.watch(READER_MODE_KEY, listener)

/** Whether the reader lights the margins with the chapter art. No setting means on. */
export const READER_AMBIENT_KEY = 'stub.reader.ambient'

/** An unsupported value, or a browser without storage, follows the default. */
export const readReaderAmbient = () => settings.getItem(READER_AMBIENT_KEY) !== 'off'

/** Save only the viewer's explicit choice. A narrow window or Full width never writes this setting. */
export const setReaderAmbient = (enabled: boolean) => {
  try { settings.setItem(READER_AMBIENT_KEY, enabled ? 'on' : 'off') } catch {}
}

/** Listen for changes in this tab, another tab or the viewer's account. */
export const watchReaderAmbient = (listener: () => void) => settings.watch(READER_AMBIENT_KEY, listener)
