import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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
