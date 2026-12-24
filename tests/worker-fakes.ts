import type { Plugin } from 'vite-plus'
import type { Page } from '@playwright/test'

import { dirname, join, resolve } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const BROWSER_FETCH = join(ROOT, 'src', 'worker', 'browser-fetch')

/**
 * A rig build's `worker.plugins`: the worker's browser fetch becomes ./fake-browser-fetch.ts. A build's own `plugins`
 * reach the page's bundle alone, never the worker's.
 */
export const workerFakes = (): Plugin[] => [{
  name: 'spec-worker-fakes',
  enforce: 'pre',
  resolveId: (source, importer) => importer && resolve(dirname(importer), source) === BROWSER_FETCH ? join(ROOT, 'tests', 'fake-browser-fetch.ts') : undefined,
}]

/** Keep missing sources pending for a loading assertion on the next page only. */
export const holdMissingSources = async (page: Page) => {
  const init = await page.addInitScript(() => {
    Object.assign(window, { specMissingSources: Promise.withResolvers<void>() })
  })
  return async () => {
    await init.dispose()
    await page.evaluate(() => (window as typeof window & { specMissingSources: PromiseWithResolvers<void> }).specMissingSources.resolve())
  }
}
