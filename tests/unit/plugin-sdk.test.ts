import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { marked } from 'marked'
import { expect, test, vi } from 'vite-plus/test'

import { sourceCheckBackend } from '../../src/sources/source-check'
import { tellCheckDone } from '../../src/worker/plugin-sources'

const exposed = vi.hoisted(() => vi.fn(() => false))
vi.mock('@fkn/lib', () => ({ isExtensionExposed: exposed }))

const archive = resolve('public/sdk/stub-plugin-sdk-3.tgz')
const integrity = 'sha512-a3QGMezjegH3vxTw4F4q7S4vRQpK0L+wi3ktHO8hHBdJoEfiYOuB2srD2CyNkpvsfROtuhdDBoS/IJAhMGJdJw=='

test('published SDK downloads keep the exact bytes pinned by npm lockfiles', () => {
  const digest = (file: string) => 'sha512-' + createHash('sha512').update(readFileSync(file)).digest('base64')
  expect(digest('public/sdk/stub-plugin-sdk-1.tgz')).toBe('sha512-Td7Wg72Wenv7K+BLflBfW7ZOx4jLlYw9C+0avltROj+e+vXABCx93BptGa5NEZOzeqSYI6iKhJEp2UVJYx8vgw==')
  expect(digest('public/sdk/stub-plugin-sdk-2.tgz')).toBe('sha512-RWkl8HhKBv/EgilIjv1uWYDcrsM66TTuD4HyJHAc7D/RTaIXkHw/eIkpBJ0CeaFi/czKbW/e+7rHTdMtvWoscw==')
  expect(digest(archive)).toBe(integrity)
})

test('only published SDK paths get immutable archive headers, never the fallback for a future revision', () => {
  const downloads = readdirSync('public/sdk').filter(name => name.endsWith('.tgz')).map(name => `/sdk/${name}`)
  const rules = readFileSync('public/_headers', 'utf8').trim().split(/\n(?=\/)/)
    .filter(rule => rule.startsWith('/sdk/')).map(rule => rule.trim().split(/\n\s+/))
  expect(rules).toHaveLength(downloads.length)
  for (const path of downloads) {
    const headers = rules.find(([name]) => name === path)
    expect(headers, path).toBeDefined()
    expect(headers).toContain('Content-Type: application/gzip')
    expect(headers).toContain('Cache-Control: public, max-age=31536000, immutable')
    expect(headers).toContain('X-Content-Type-Options: nosniff')
  }
})

test('the guide lists the actual checkDone arguments with and without the extension', async () => {
  const guide = readFileSync('docs/src/content/docs/plugins.md', 'utf8')
  const table = marked.lexer(guide).find(token => token.type === 'table' && token.header[0]?.text.includes('backend'))
  if (table?.type !== 'table') throw new Error('Missing source check callback table')
  const rows = table.rows.map(row => row.map(cell => cell.text.replaceAll('`', '')))
  for (const backend of ['extension', 'cloud', undefined] as const) {
    const calls: string[] = [backend ?? 'Omitted']
    for (const available of [true, false]) {
      exposed.mockReturnValue(available)
      const hint = sourceCheckBackend({ url: 'https://example.org/', passed: '#results', backend })
      await tellCheckDone(async (...args) => { calls.push(args.length ? `'${args[0]}'` : 'No argument') }, hint)
    }
    expect(rows).toContainEqual(calls)
  }
})

test('the guide works with only the SDK installed and connects through the public package API', () => {
  const guide = readFileSync('docs/src/content/docs/plugins.md', 'utf8')
  expect(guide).toContain('https://stub.fkn.app/sdk/stub-plugin-sdk-3.tgz')
  const snippets = new Map(marked.lexer(guide).flatMap(token =>
    token.type === 'code' && token.lang ? [[token.lang, token.text] as const] : []))
  const cwd = mkdtempSync(join(tmpdir(), 'stub-consumer-'))
  const run = (bin: string, args: string[]) => execFileSync(bin, args, { cwd, encoding: 'utf8', timeout: 30_000 })
  try {
    const manifest = JSON.parse(snippets.get('json')!)
    expect(manifest.keywords).toEqual(['fkn', 'fkn-type:plugin', 'fkn-plugin:stub'])
    expect(manifest.main).toBe('dist/index.js')
    writeFileSync(join(cwd, 'package.json'), JSON.stringify(manifest))
    for (const file of ['source.ts', 'index.ts', 'test.mjs']) {
      const language = file.endsWith('ts') ? 'ts' : 'js'
      writeFileSync(join(cwd, file), snippets.get(`${language} title="${file}"`)!)
    }
    run('npm', ['install', '-D', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', archive])
    const { packages } = JSON.parse(readFileSync(join(cwd, 'package-lock.json'), 'utf8'))
    expect(Object.keys(packages)).toEqual(['', 'node_modules/@banou/stub'])
    expect(packages['node_modules/@banou/stub']).toMatchObject({ version: '0.0.0-sdk.3', dev: true, integrity })
    const installed = join(cwd, 'node_modules/@banou/stub')
    expect(readdirSync(installed).sort()).toEqual(['LICENSE', 'build', 'package.json'])
    expect(readdirSync(join(installed, 'build')).sort()).toEqual(['plugin-utils.d.ts', 'plugin-utils.js', 'plugin.d.ts', 'plugin.js'])
    expect(JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'))).not.toHaveProperty('scripts')
    // Check the declarations without the app's types. An untyped import would accept both invalid calls.
    writeFileSync(join(cwd, 'types.ts'), `
      import type { StubSource } from '@banou/stub/plugin'
      import { titleMatcher } from '@banou/stub/plugin-utils'
      const report: NonNullable<StubSource['onPlayback']> = async listener => {
        const state = { paused: true, time: 90, rate: 1, at: Date.now(), ended: true }
        listener(state)
        listener({ ...state, stopAtEnd: true })
        // @ts-expect-error a timer mode is not a stop request
        listener({ ...state, stopAtEnd: 'episode' })
      }
      const match: (name: string) => boolean = titleMatcher(['Star Voyage'] as const)
      // @ts-expect-error aliases are strings
      titleMatcher([123])
      // @ts-expect-error a candidate is a single name
      titleMatcher([])(['Star Voyage'])
    `)
    const tsc = resolve('node_modules/.bin/tsc')
    run(tsc, ['--strict', '--noEmit', '--target', 'ES2022', '--module', 'NodeNext', 'source.ts', 'types.ts'])
    run(process.execPath, ['--test', 'test.mjs'])
    // Only the browser entry needs FKN. Use the same package as the app without reaching the registry.
    symlinkSync(resolve('node_modules/@fkn'), join(cwd, 'node_modules/@fkn'), 'dir')
    run(tsc, ['--strict', '--noEmit', '--target', 'ES2022', '--module', 'preserve', '--skipLibCheck', 'index.ts'])
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
