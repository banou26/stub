import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vite-plus/test'

import { publishSite, siteVersion } from '../../scripts/site-release.mjs'

const index = 'public/stub/fkn-package.json'
const first = '0.0.146-site.1'
const second = '0.0.146-site.2'
const key = (version: string) => `public/stub/stub-${version}.zip`

const fixture = () => {
  const files = new Map<string, Buffer>()
  const writes: string[] = []
  return {
    files, writes,
    get: async (name: string) => files.get(name) ?? null,
    put: async (name: string, data: Buffer) => {
      writes.push(name)
      files.set(name, data)
    },
  }
}

test('the temporary site version stays between published npm versions', () => {
  expect(siteVersion('0.0.145', '1')).toBe(first)
  expect(siteVersion('1.4.9', '77')).toBe('1.4.10-site.77')
  expect(() => siteVersion(first, '2')).toThrow()
  expect(() => siteVersion('0.0.145', '../')).toThrow()
})

test('the signed site manifest names the revision that built it', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'stub-site-'))
  const gitHead = '1234567890abcdef1234567890abcdef12345678'
  try {
    const manifest = join(cwd, 'package.json')
    writeFileSync(manifest, JSON.stringify({ name: '@banou/stub', version: '0.0.145' }))
    execFileSync(process.execPath, [fileURLToPath(new URL('../../scripts/site-release.mjs', import.meta.url)), 'prepare'], {
      cwd, env: { ...process.env, GITHUB_SHA: gitHead, GITHUB_RUN_NUMBER: '1' },
    })
    expect(JSON.parse(readFileSync(manifest, 'utf8'))).toEqual({ name: '@banou/stub', version: first, gitHead })
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('the archive arrives first and earlier exact versions stay listed on the next delivery', async () => {
  const store = fixture()
  await publishSite(store, first, Buffer.from('one'))
  await publishSite(store, second, Buffer.from('second'))
  expect(store.writes).toEqual([key(first), index, key(second), index])
  expect(store.files.get(key(first))!.toString()).toBe('one')
  expect(JSON.parse(store.files.get(index)!.toString())).toEqual({
    v: 1, default: 'stub', packages: { stub: {
      latest: second,
      versions: {
        [first]: { url: '/packages/stub-0.0.146-site.1.zip', size: 3 },
        [second]: { url: '/packages/stub-0.0.146-site.2.zip', size: 6 },
      },
    } },
  })
})

test('a stale run, malformed index, or reused version never overwrites a release', async () => {
  const store = fixture()
  await publishSite(store, second, Buffer.from('second'))
  for (const version of [first, second, '0.0.147', '../manifest.json']) {
    await expect(publishSite(store, version, Buffer.from('other'))).rejects.toThrow()
  }
  store.files.set(index, Buffer.from('invalid'))
  await expect(publishSite(store, '0.0.146-site.3', Buffer.from('next'))).rejects.toThrow()
  expect(store.writes).toEqual([key(second), index])
})

test('a bad upload leaves the old index intact, and an orphan cannot be replaced with different bytes', async () => {
  const store = fixture()
  await publishSite(store, first, Buffer.from('first'))
  const original = store.files.get(index)
  const broken = { ...store, put: async (name: string) => store.put(name, Buffer.from('truncated')) }
  await expect(publishSite(broken, second, Buffer.from('new'))).rejects.toThrow()
  expect(store.files.get(index)).toBe(original)
  await expect(publishSite(store, second, Buffer.from('new'))).rejects.toThrow()
  expect(store.files.get(key(second))!.toString()).toBe('truncated')
})
