import { mkdtempSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { createServer } from 'vite-plus'

// A new browser context alone still uses the previous run's optimised dependencies. Start the app as
// vp dev does, with an empty cache of its own, and let both the page and its worker load their imports.
test('a cold dev server shows home in one document', async ({ page }) => {
  test.setTimeout(90_000)
  const root = resolve(import.meta.dirname, '..')
  // Vite sets NODE_ENV to development. A later production build in this worker must start
  // with its old value or the dev transform runs before the pseudo-language plugin.
  const nodeEnv = process.env.NODE_ENV
  const cacheDir = mkdtempSync(resolve(root, 'node_modules/.vite-cold-'))
  try {
    const server = await createServer({
      root, cacheDir,
      server: { host: '127.0.0.1', port: 0, open: false, watch: null },
      clearScreen: false,
    })
    try {
      await server.listen()
      const home = server.resolvedUrls!.local[0]!
      const documents: string[] = []
      page.on('request', request => {
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents.push(request.url())
      })
      await page.goto(home, { waitUntil: 'commit' })
      // The app waits for the worker to open the graph before it draws the header (src/worker.ts).
      await expect(page.locator('header a.logo')).toBeVisible({ timeout: 60_000 })
      expect(documents).toEqual([home])
    } finally {
      await server.close()
    }
  } finally {
    if (nodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = nodeEnv
    rmSync(cacheDir, { recursive: true, force: true })
  }
})
