import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'

import { resolveConfig } from 'vite-plus'
import { expect, test } from 'vite-plus/test'

import appConfig from '../../vite.config'

const { define } = appConfig({ command: 'serve', mode: 'development' })

test('only the website build adds the scheduled page to its entries', async () => {
  const root = resolve(import.meta.dirname, '../..')
  const config = { configFile: resolve(root, 'vite.config.ts'), logLevel: 'error' as const }
  const input = { main: resolve(root, 'tests/watch-stage.tsx'), embed: resolve(root, 'tests/watch-stage-player.tsx') }
  const stage = await resolveConfig({ ...config, build: { rollupOptions: { input } } }, 'build')
  expect(stage.build.rolldownOptions.input).toEqual(input)
  const website = await resolveConfig(config, 'build')
  expect(website.build.rolldownOptions.input).toEqual({
    main: resolve(root, 'index.html'), alerts: resolve(root, 'episode-alerts.html'),
  })
})

test('every define of the app evaluates with no document, as the dev server runs them in each worker', () => {
  for (const [name, code] of Object.entries(define!)) expect(() => runInNewContext(code), name).not.toThrow()
})

test('the commit is still read off the page\'s stub-commit meta', () => {
  const document = { querySelector: (selector: string) => selector === 'meta[name="stub-commit"]' ? { content: 'abc1234' } : null }
  expect(runInNewContext(define!.__STUB_COMMIT__, { document })).toBe('abc1234')
})
