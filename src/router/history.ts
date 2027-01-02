// history.length includes other sites and frames. Without the Navigation API only offer
// visits observed in this document, identified by entry, since the same URL can recur.
let trail: string[] = []
let current = 0

export const observeHistory = () => {
  if (globalThis.navigation) return
  const start = Date.now()
  let serial = 0
  const listeners = new AbortController()
  const options = { signal: listeners.signal, capture: true }
  const end = () => {
    listeners.abort()
    trail = []
    current = 0
  }
  const mark = () => {
    const state = history.state
    if (state?.stubVisit === trail[current]) return
    // A visit to Home without state is eligible for the viewer's default interface.
    const original = state ?? { stubDefault: true }
    try { history.replaceState({ ...original, stubVisit: trail[current] }, '') }
    catch { end() }
  }
  const push = () => {
    trail.splice(current + 1, Infinity, start + ':' + ++serial)
    if (trail.length > 50) trail.shift()
    current = trail.length - 1
    mark()
  }
  const traverse = () => {
    const id = history.state?.stubVisit
    const index = trail.indexOf(id)
    if (index >= 0) current = index
    else if (!id) push()
    else {
      trail = [id]
      current = 0
    }
  }
  addEventListener('pushState', push, options)
  addEventListener('replaceState', mark, options)
  addEventListener('popstate', traverse, options)
  addEventListener('hashchange', traverse, options)
  push()
  return end
}

export const canGoBack = () => globalThis.navigation?.canGoBack ?? current > 0
export const canGoForward = () => globalThis.navigation?.canGoForward ?? current + 1 < trail.length

const travel = (direction: 'back' | 'forward') => {
  if (direction === 'back' ? !canGoBack() : !canGoForward()) return
  if (!globalThis.navigation) return history[direction]()
  // A competing navigation can interrupt the traversal before or after commit.
  const { committed, finished } = navigation[direction]()
  void Promise.all([committed, finished]).catch(() => {})
}

export const goBack = () => travel('back')
export const goForward = () => travel('forward')
