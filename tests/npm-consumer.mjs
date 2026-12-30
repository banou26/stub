import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { marked } from 'marked'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const guide = readFileSync('docs/src/content/docs/plugins.md', 'utf8')
const snippets = new Map(marked.lexer(guide).flatMap(token =>
  token.type === 'code' && token.lang ? [[token.lang, token.text]] : []))
const cwd = mkdtempSync(join(tmpdir(), 'stub-consumer-'))
const run = (bin, args) => execFileSync(bin, args, { cwd, encoding: 'utf8', timeout: 30_000 })
try {
  const archive = execFileSync('npm', ['pack', '--silent', '--ignore-scripts', '--pack-destination', cwd],
    { encoding: 'utf8', timeout: 30_000 }).trim()
  const manifest = JSON.parse(snippets.get('json'))
  assert.deepEqual(manifest.keywords, ['fkn', 'fkn-type:plugin', 'fkn-plugin:stub'])
  assert.equal(manifest.main, 'dist/index.js')
  writeFileSync(join(cwd, 'package.json'), JSON.stringify(manifest))
  for (const file of ['source.ts', 'index.ts', 'test.mjs']) {
    const language = file.endsWith('ts') ? 'ts' : 'js'
    writeFileSync(join(cwd, file), snippets.get(`${language} title="${file}"`))
  }
  run('npm', [
    'install', '-D', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--legacy-peer-deps=false',
    '--cache', join(cwd, 'cache'), join(cwd, archive),
  ])
  const { packages } = JSON.parse(readFileSync(join(cwd, 'package-lock.json'), 'utf8'))
  assert.deepEqual(Object.keys(packages), ['', 'node_modules/@banou/stub'])
  assert.equal(packages['node_modules/@banou/stub'].version, pkg.version)
  const installed = join(cwd, 'node_modules/@banou/stub')
  const app = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'))
  for (const hook of ['preinstall', 'install', 'postinstall']) {
    assert.ok(!Object.hasOwn(app.scripts ?? {}, hook), `Unexpected ${hook} script in the npm package`)
  }
  assert.equal(app.main, 'build/index.js')
  assert.equal(app.exports['.'], './' + app.main)
  assert.ok(app.keywords.includes('fkn-type:app'))
  assert.ok(app.fkn.signed)
  assert.equal(app.fkn.app, pkg.fkn.app)
  assert.ok(readFileSync(join(installed, app.main)).length)
  assert.equal(app.license, 'MIT')
  assert.deepEqual(readFileSync(join(installed, 'LICENSE')), readFileSync('LICENSE'))
  run(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict'
    import { defineStubPlugin } from '@banou/stub/plugin'
    const plugin = { sources: [] }
    assert.equal(defineStubPlugin(plugin), plugin)
  `])
  // An untyped import would accept the invalid calls.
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
  for (const mode of ['NodeNext', 'preserve']) {
    run(tsc, ['--strict', '--noEmit', '--target', 'ES2022', '--module', mode, 'source.ts', 'types.ts'])
  }
  const results = run(process.execPath, ['--test', '--test-reporter=tap', 'test.mjs'])
  assert.match(results, /^# pass [1-9]\d*$/m)
  // Only the browser entry needs FKN. Use the same package as the app without reaching the registry.
  symlinkSync(resolve('node_modules/@fkn'), join(cwd, 'node_modules/@fkn'), 'dir')
  run(tsc, ['--strict', '--noEmit', '--target', 'ES2022', '--module', 'preserve', '--skipLibCheck', 'index.ts'])
  console.log(`Checked ${pkg.name}@${pkg.version} with no installed dependencies, both library exports and the guide example`)
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
