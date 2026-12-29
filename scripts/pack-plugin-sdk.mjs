import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'

import { buildPluginSdk } from './build-plugin-sdk.mjs'

// Each URL stays pinned to its first archive. Bump this number and keep earlier downloads.
const revision = 2
const root = resolve(import.meta.dirname, '..')
const target = join(root, 'public', 'sdk', `stub-plugin-sdk-${revision}.tgz`)
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const dir = mkdtempSync(join(tmpdir(), 'stub-plugin-sdk-'))
try {
  const manifest = {
    name: pkg.name,
    version: `0.0.0-sdk.${revision}`,
    private: true,
    license: pkg.license,
    type: pkg.type,
    exports: { './plugin': pkg.exports['./plugin'], './plugin-utils': pkg.exports['./plugin-utils'] },
  }
  buildPluginSdk(join(dir, 'build'))
  copyFileSync(join(root, 'LICENSE'), join(dir, 'LICENSE'))
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
  const filename = execFileSync('npm', ['pack', '--silent', '--ignore-scripts'], { cwd: dir, encoding: 'utf8' }).trim()
  const packed = readFileSync(join(dir, filename))
  if (process.argv.includes('--write')) {
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, packed, { flag: 'wx' })
  }
  const held = readFileSync(target)
  // gzip headers can vary by operating system. The tar contents must be identical.
  assert.ok(gunzipSync(held).equals(gunzipSync(packed)), 'SDK changed. Publish a new revision and retain the previous file.')
  console.log(`${target} (${held.length} bytes) sha512-${createHash('sha512').update(held).digest('base64')}`)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
