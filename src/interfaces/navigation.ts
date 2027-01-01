import { useEffect } from 'preact/hooks'
import { navigate, useLocationProperty } from 'wouter/use-browser-location'

import { asAggregatedUri } from '../utils/uri'
import { getRoutePath, Route } from '../router/path'
import { searchPath } from '../router/search/params'
import { withoutPluginUris } from '../utils/plugin-links'
import { type Choice, CANDIDATE_KEY, INTERFACE_KEY, savedChoice } from './choice'
import type { Destination, Selection } from './host'

export type Visit = { id: string, pin: Choice, preview: boolean, device?: string, revoke?: () => void }
export type Entry = { visit: Visit, screen: Destination, top: number }

// The URL opens in ordinary Stub if copied or reloaded. History only carries a
// random pointer into this tab's approved visits, never a serialized plugin.
const entries = new Map<string, Entry>()
const current = (): Entry | undefined => entries.get(history.state?.stubInterface)
const home = () => withoutPluginUris(location.href) === location.origin + '/'
const defaultHome = () => (!history.state || (history.state.stubDefault === true && !current())) && home()
let generation = 0

export const titleUri = (title: Selection['title']) => asAggregatedUri(`${title.source}:${title.id}`)

export function handoffPath({ title, part }: Selection) {
  if (!part) return getRoutePath(Route.TITLE, { uri: titleUri(title), name: title.title })
  return part.kind === 'episode'
    ? getRoutePath(Route.WATCH, { mediaUri: part.mediaUri, episodeUri: part.uri })
    : getRoutePath(Route.READ, { bookUri: part.mediaUri, chapterUri: part.uri })
}

export function showScreen(visit: Visit, screen: Destination, replace = false) {
  const path = screen.kind === 'title' ? handoffPath({ title: screen.title })
    : screen.kind === 'search' ? searchPath({ query: screen.text }) : '/'
  const id = crypto.randomUUID()
  if (entries.size >= 100) entries.delete(entries.keys().next().value!)
  entries.set(id, { visit, screen, top: 0 })
  navigate(path, { state: { stubInterface: id, stubDefault: !visit.preview && screen.kind === 'home' }, replace })
}

export function preview(pin: Choice, device?: string) {
  showScreen({ pin, device, preview: !device, id: crypto.randomUUID() }, { kind: 'home' }, !!device)
}

export function leave(visit: Visit) {
  for (const [id, entry] of entries) if (entry.visit === visit) entries.delete(id)
  navigate(visit.preview ? '/settings#appearance' : '/', { replace: true, state: { native: true } })
  // The chooser is always present, even while installed packages are still being restored.
  requestAnimationFrame(() => document.querySelector<HTMLElement>(visit.preview ? '[data-choose-interface]' : 'header a')?.focus())
}

/** No old history entry, pending default lookup or pending installation may cross accounts. */
export function resetInterfaces() {
  generation++
  try { sessionStorage.removeItem(CANDIDATE_KEY) } catch { /* storage disabled */ }
  const active = current()
  active?.visit.revoke?.()
  entries.clear()
  if (active) leave(active.visit)
}

export const accountDevice = async () => (await import('../worker')).trackingDevice({ accountOnly: true })
export const accountGeneration = () => generation

/** Apply a saved default only on a plain Home visit. URLs cannot select a package. */
export function useInterfaceEntry() {
  const id = useLocationProperty(() => history.state?.stubInterface as string | undefined, () => undefined)
  const start = useLocationProperty(defaultHome, () => false)
  useEffect(() => {
    if (!start) return
    try { if (!localStorage.getItem(INTERFACE_KEY)) return } catch { return }
    let cancelled = false
    const before = generation
    void accountDevice().then(device => {
      const choice = savedChoice(device)
      if (choice && !cancelled && defaultHome() && generation === before) preview(choice, device)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [start])
  return id ? entries.get(id) : undefined
}
