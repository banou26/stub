import type { WriteOutcome } from '../generated/schema/types.generated'
import type { PageApi, SiteSession } from './site-session'

type Context = {
  request: { signal: AbortSignal }
  session: <Api extends PageApi>(site: string) => SiteSession<Api>
}

/**
 * Capture the viewer before the catalogue lookup and the save queue. Each step of
 * a multi-request edit must still be on that session when it reaches the page.
 */
export const trackerEdit = async <C extends Context>(
  ctx: C, site: string, edit: (current: C) => Promise<WriteOutcome[]>,
): Promise<WriteOutcome[]> => {
  let changed = false
  let sent = false
  const stop = ctx.session(site).onChange(() => { changed = true })
  const stale = () => changed || ctx.request.signal.aborted
  const session = <Api extends PageApi>(name: string): SiteSession<Api> => {
    const page = ctx.session<Api>(name)
    return {
      ...page,
      call: async (method, input, options) => {
        if (stale()) throw new Error('Session changed')
        if (options?.once) sent = true
        const result = await page.call(method, input, options)
        if (stale()) throw new Error('Session changed')
        return result
      },
    }
  }
  try {
    const result = await edit({ ...ctx, session })
    if (!stale()) return result
  } catch (error) {
    if (!stale()) throw error
  } finally { stop() }
  return [{ tracker: site, outcome: sent ? 'FAILED' : 'REFUSED', entry: null, error: null }]
}
