import { expect, test } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite-plus'

import { builtInSources } from '../src/sources/built-in'

const ROOT = join(import.meta.dirname, '..')
const SOCIAL = 'https://social.example.test'
const FKN = 'https://fkn.app'
const STUB = 'https://stub.example.test'
type Fixture = { ready: boolean, widgetPort?: boolean, context: unknown, writes: unknown[], opened: string[] }

// Use the actual package, connection, urql client, worker, source adapters and graph.
// The host pages and public source responses are fixtures. Each visit has a fresh worker.
test('the Social entry saves the aggregate from details and a visitor can use another source', async ({ page, context }) => {
  test.setTimeout(120_000)
  const dir = mkdtempSync(join(tmpdir(), 'stub-picks-package-'))
  const worker = Promise.withResolvers<void>()
  let askedForWorker = false
  let catalogue: 'blocked' | 'available' | 'empty' = 'blocked'
  try {
    await build({ configFile: join(ROOT, 'vite.lib.config.ts'), root: ROOT, logLevel: 'error', build: { outDir: dir } })
    await build({
      configFile: false, root: ROOT, publicDir: false, logLevel: 'error',
      build: { outDir: dir, emptyOutDir: false, target: 'esnext',
        lib: { entry: join(ROOT, 'node_modules/@fkn/lib/packages.js'), formats: ['es'], fileName: () => 'packages.js' },
        rollupOptions: { output: { codeSplitting: false } } },
    })
    const requests: string[] = []
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, accept', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
    await context.route('**/*', async route => {
      const url = new URL(route.request().url())
      // The packaged editor mounts via FKN's widget view. A visitor's page mounts directly.
      const host = url.origin === SOCIAL || url.origin === FKN
      if (host && url.pathname === '/packages.js') return route.fulfill({ path: join(dir, 'packages.js') })
      if (host && url.pathname === '/') return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><body><iframe name="picks" width="760" height="640" sandbox="allow-scripts allow-same-origin" src="${STUB}/"></iframe>
          <script type="module">
            import {attach} from '/packages.js'
            const frame = document.querySelector('iframe')
            window.writes = []
            window.opened = []
            addEventListener('message', event => {
              if (event.source !== frame.contentWindow || event.data?.type !== 'fkn-packages-ready') return
              const hosted = location.origin === '${FKN}'
              window.widgetPort = event.data.widgetPort === true
              if (hosted && !window.widgetPort) return
              const channel = new MessageChannel()
              event.source.postMessage({type:hosted ? 'fkn-widget-port' : 'fkn-packages-port',protocol:'social-widget@1'},event.origin,[channel.port2])
              attach(channel.port1, {
                watch: async fn => { window.tell = fn; await fn(window.context) },
                open: async url => { opened.push(url); return true },
                resize: async h => { frame.height = h; return h },
                save: async data => { writes.push(data); window.context.data = data; await window.tell(window.context); return true },
              })
            })
            window.ready = true
          </script>`,
      })
      if (url.origin === STUB && url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
      if (url.origin === STUB && url.pathname.startsWith('/build/assets/lib-worker-')) {
        askedForWorker = true
        await worker.promise
      }
      if (url.origin === STUB && url.pathname.startsWith('/build/')) return route.fulfill({ path: join(dir, url.pathname.slice(7)) })
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors, body: '' })
      if (url.origin === 'https://kitsu.io') {
        requests.push(url.pathname)
        const item = { id: '990051', type: 'anime', attributes: {
          canonicalTitle: 'Jade Orbit', titles: { en: 'Jade Orbit' }, subtype: 'TV', status: 'finished', episodeCount: 1,
        } }
        if (url.pathname === '/api/edge/anime') {
          if (catalogue === 'blocked') return route.abort('blockedbyclient')
          return route.fulfill({ headers: cors, json: { data: catalogue === 'empty' ? [] : [item] } })
        }
        if (url.pathname === '/api/edge/anime/990051') return route.fulfill({ headers: cors, json: {
          data: { ...item, relationships: { mappings: { data: [{ id: '7' }] } } },
          included: [{ id: '7', type: 'mappings', attributes: { externalSite: 'anilist/anime', externalId: '990052' } }],
        } })
        return route.fulfill({ headers: cors, json: { data: [] } })
      }
      if (url.origin === 'https://graphql.anilist.co') {
        const { variables } = route.request().postDataJSON() as { variables: { id?: number } }
        requests.push('id=' + variables.id)
        return route.fulfill({ headers: cors, json: { data: { Media: variables.id === 990052 ? {
          id: 990052, type: 'ANIME', format: 'TV', status: 'FINISHED', episodes: 1, title: { english: 'Jade Orbit revisited' },
        } : null } } })
      }
      return route.abort()
    })
    const mount = async (host: string, enabled: string, data: unknown) => {
      await page.goto(host)
      await page.waitForFunction(() => (window as unknown as Fixture).ready)
      await page.evaluate(told => { (window as unknown as Fixture).context = told }, { editing: host === FKN, data })
      const frame = page.frame({ name: 'picks' })!
      await frame.evaluate(disabled => localStorage.setItem('stub.sources.disabled', JSON.stringify(disabled)),
        builtInSources.map(source => source.origin).filter(origin => origin !== enabled))
      await frame.addScriptTag({ type: 'module', url: STUB + '/build/widget-picks.js' })
      return frame
    }
    const editor = await mount(FKN, 'kitsu', null)
    await expect.poll(() => page.evaluate(() => (window as unknown as Fixture).widgetPort), {
      message: 'FKN needs a widget that announces hosted connections', timeout: 20_000,
    }).toBe(true)
    await expect(editor.getByRole('searchbox')).toBeVisible({ timeout: 20_000 })
    // The Social editor and FKN's tab do not allow forms in the widget frame.
    await expect(editor.locator('form')).toHaveCount(0)
    // A cold catalogue must not consume FKN's connection deadline or lose the first query.
    await expect.poll(() => askedForWorker).toBe(true)
    await editor.getByRole('searchbox').fill('Jade Orbit')
    await expect(editor.getByText('Searching...')).toBeVisible()
    expect(requests).toEqual([])
    worker.resolve()
    // The source can turn a failed request into an empty page. It must still be
    // possible to repeat the search after the widget regains catalogue access.
    await expect(editor.getByText('Search did not answer.')).toBeVisible({ timeout: 20_000 })
    await expect(editor.getByText(/Nothing matches/)).toHaveCount(0)
    catalogue = 'available'
    await editor.getByRole('button', { name: 'Retry' }).click()
    await expect(editor.getByRole('searchbox')).toHaveValue('Jade Orbit')
    const hit = editor.locator('[data-found]').first()
    await expect(hit).toHaveAttribute('data-found', 'ag:(kitsu:990051)', { timeout: 15_000 })
    await hit.getByText('Jade Orbit', { exact: true }).click({ timeout: 5_000 })
    const uri = 'ag:(anilist:990052,kitsu:990051)'
    await expect(editor.locator('[data-details]')).toHaveAttribute('data-details', uri, { timeout: 15_000 })
    await editor.locator('[data-add]').click({ timeout: 15_000 })
    const writes = () => page.evaluate(() => (window as unknown as Fixture).writes)
    await expect.poll(writes).toEqual([{ picks: [uri], v: 2 }])
    catalogue = 'empty'
    await editor.getByRole('searchbox').fill('Unlisted title')
    await expect(editor.getByText('Nothing matches “Unlisted title”.')).toBeVisible()
    await expect(editor.getByRole('button', { name: 'Retry' })).toHaveCount(0)
    const visitor = await mount(SOCIAL, 'anilist', (await writes())[0])
    await expect(visitor.locator('[data-pick]')).toHaveText('Jade Orbit revisited', { timeout: 20_000 })
    await visitor.locator('[data-pick] a').click()
    await expect.poll(() => page.evaluate(() => (window as unknown as Fixture).opened)).toEqual(['https://stub.fkn.app/title/' + uri])
    expect(await writes()).toEqual([])
    expect(requests).toContain('id=990052')
    expect(requests).toContain('/api/edge/anime/990051')
    await expect(visitor.locator('#stub-root, header, [data-edit]')).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    worker.resolve()
    rmSync(dir, { recursive: true, force: true })
  }
})
