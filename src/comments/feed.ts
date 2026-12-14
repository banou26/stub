import type { CommentSnapshot, ReaderComment, CommentSource } from './model'

type Page = { comments: ReaderComment[], next?: string }
/** One source of paged comments. Only the adapter for that source interprets its cursor. */
export type Edition = { source: CommentSource, read: (cursor: string | undefined, signal: AbortSignal) => Promise<Page> }

type State = {
  edition: Edition
  failed: boolean
  done: boolean
  oldest?: number
  cursor?: string
  visited: Set<string>
}

// A request may finish after its caller goes away. Settle even when the transport ignores the signal.
const readPage = async (state: State, signal: AbortSignal) => {
  const stop = AbortSignal.any([signal, AbortSignal.timeout(20_000)])
  const abort = Promise.withResolvers<never>()
  const cancel = () => abort.reject(stop.reason)
  stop.addEventListener('abort', cancel)
  try {
    return await Promise.race([state.edition.read(state.cursor, stop), abort.promise])
  } catch {
    return undefined
  } finally {
    stop.removeEventListener('abort', cancel)
  }
}

/** Merge independent newest-first pages in memory, holding back rows that a later page can precede. */
export const commentFeed = (editions: Edition[]) => {
  const states: State[] = editions.map(edition => ({ edition, failed: false, done: false, visited: new Set<string>() }))
  const rows = new Map<string, ReaderComment>()
  const visible = new Set<string>()
  const active = () => states.filter(state => !state.failed && !state.done)

  // The next page of a busy edition can predate its own last row and still be newer than other editions'
  // rows. Hold those older rows back until we know what precedes them. A failed edition never blocks the rest.
  const cutoff = () => Math.max(0, ...active().map(state => state.oldest ?? 0))

  const load = async (retry: boolean, signal: AbortSignal): Promise<CommentSnapshot> => {
    signal.throwIfAborted()
    const before = cutoff()
    const asked = retry ? states.filter(state => state.failed) : active().filter(state => state.oldest === undefined || state.oldest === before)
    const pages = await Promise.all(asked.map(state => readPage(state, signal)))
    signal.throwIfAborted()
    asked.forEach((state, index) => {
      const page = pages[index]
      state.failed = !page
      if (!page) return
      const { comments, next } = page
      for (const comment of comments) rows.set(comment.key, comment)
      state.done = !next || state.visited.has(next)
      if (next) state.visited.add(next)
      state.cursor = next
      const times = comments.flatMap(comment => comment.at ?? [])
      state.oldest = times.length ? Math.min(...times) : undefined
    })
    const threshold = cutoff()
    // A successful retry can raise the cutoff. Leave the comments already shown in place.
    const comments = [...rows.values()].filter(row => {
      if (row.at === undefined || row.at >= threshold) visible.add(row.key)
      return visible.has(row.key)
    })
    // AniList's ID_DESC order can differ from creation order, including across page boundaries.
    comments.sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
    return {
      comments,
      failed: states.filter(state => state.failed).map(state => state.edition.source),
      more: active().length > 0,
    }
  }

  let pending: { promise: Promise<CommentSnapshot>, signal: AbortSignal } | undefined
  const read = (retry: boolean, signal: AbortSignal) => {
    if (pending && !pending.signal.aborted) return pending.promise
    const promise = load(retry, signal).finally(() => {
      if (pending?.promise === promise) pending = undefined
    })
    pending = { promise, signal }
    return promise
  }

  return {
    sources: states.map(state => state.edition.source),
    more: (signal: AbortSignal) => read(false, signal),
    retry: (signal: AbortSignal) => read(true, signal),
  }
}
