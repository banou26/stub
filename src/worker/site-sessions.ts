import type { ListSession, PageApi, SiteSession, SiteSessionResolvers } from '../tracking/site-session'

import { expose } from 'osra'

const main = expose<SiteSessionResolvers>(
  {},
  {
    transport: globalThis,
    key: 'sessions'
  }
)

type Listener = Parameters<SiteSessionResolvers['watch']>[1]
const listeners = new Map<string, Set<Listener>>()
const linked = new Map<string, ListSession | Promise<ListSession | undefined>>()

export const trackerListScope = (site: string) => linked.get(site)

/**
 * A site's session for the trackers, held by the main thread's hidden frame on that site, typed by the
 * api its page script serves. One watch per site is registered with the main thread, on the first
 * listener, and fanned out here.
 */
export const siteSession = <Api extends PageApi>(site: string): SiteSession<Api> => ({
  call: async (method, arg, options) =>
    await (await main).call(site, method, arg, options) as Awaited<ReturnType<SiteSession<Api>['call']>>,
  onChange: (listener, refresh) => {
    let own = listeners.get(site)
    if (!own) {
      const created = new Set<Listener>()
      listeners.set(site, created)
      // The first read can start before the page has returned its session. Capture its
      // first answer only, even if a second viewer connects before the list arrives.
      const first = Promise.withResolvers<ListSession | undefined>()
      linked.set(site, first.promise)
      void main.then(({ watch }) => watch(site, event => { for (const each of created) each(event) }, scope => {
        first.resolve(scope)
        if (scope) linked.set(site, scope)
        else linked.delete(site)
      })).catch(() => first.resolve(undefined))
      own = created
    }
    const receive: Listener = event => event === 'refresh' ? refresh?.() : listener()
    own.add(receive)
    return () => { own.delete(receive) }
  },
  reattach: async () => { await (await main).reattach(site) },
})
