// Whether the reading page draws its controls in a sidebar, which stub's header reads: the page's bars take the header's
// place, and the sidebar sits under it.

let shown = false
const listeners = new Set<() => void>()

/** Whether the reading page draws its controls in a sidebar, under stub's header. */
export const readerSidebar = () => shown

/** Calls `listener` whenever the reading page starts or stops drawing its sidebar. */
export const watchReaderSidebar = (listener: () => void): () => void => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Says whether the reading page draws its sidebar, telling every watcher of a change. */
export const showReaderSidebar = (next: boolean) => {
  if (next === shown) return
  shown = next
  for (const listener of listeners) listener()
}
