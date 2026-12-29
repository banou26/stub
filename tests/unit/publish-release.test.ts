import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vite-plus/test'

const workflow = readFileSync(fileURLToPath(new URL('../../.github/workflows/publish-lib.yml', import.meta.url)), 'utf-8')

const ci = readFileSync('.github/workflows/test.yml', 'utf8')
const ciJob = (name: string) => ci.split(`\n  ${name}:\n`)[1]?.split(/\n  [\w-]+:\n/)[0] ?? ''

test('the pull request builds and packs once and shares that catalogue with the checks and every browser job', () => {
  const scripts = [...ci.matchAll(/^\s*- run: npm run (\S+)/gm)].map(match => match[1])
  expect(scripts).toEqual(expect.arrayContaining(['lint', 'type-check', 'i18n:check', 'test:unit']))
  expect(scripts.filter(step => step === 'build' || step === 'data:build' || step === 'gql-generate')).toEqual(['build'])
  const { build } = JSON.parse(readFileSync('package.json', 'utf8')).scripts
  expect(build).toContain('npm run data:build')
  expect(build).toContain('node scripts/check-npm-entry.mjs')
  expect(ciJob('build')).toMatch(/run: npm run build[\s\S]*actions\/upload-artifact@[^\n]+\n\s+with:\n\s+name: generated\n\s+path: src\/generated\n\s+if-no-files-found: error/)
  for (const name of ['check', 'browser']) {
    expect(ciJob(name)).toContain('needs: build')
    expect(ciJob(name)).toMatch(/actions\/download-artifact@[^\n]+\n\s+with:\n\s+name: generated\n\s+path: src\/generated/)
  }
  expect(ci).not.toMatch(/\bnpm publish\b|environment: release|secrets\./)
})

test('every browser shard runs once with the same positive weights and no test filter', () => {
  const browser = ciJob('browser')
  const weights = browser.match(/PWTEST_SHARD_WEIGHTS: '([\d:]+)'/)?.[1]?.split(':').map(Number) ?? []
  const shards = JSON.parse(browser.match(/shard: (\[.+\])/)?.[1] ?? '[]')
  expect(weights.length).toBeGreaterThan(1)
  expect(weights.every(weight => weight > 0)).toBe(true)
  expect(shards).toEqual(weights.map((_, index) => index + 1))
  expect(browser.split('\n').filter(line => line.includes('playwright test'))).toEqual([
    '      - run: npx playwright test --shard=${{ matrix.shard }}/${{ strategy.job-total }} --reporter=list',
  ])
})

// without its comments, which describe the retry window and the timeout in prose
const steps = workflow
  .split('\n')
  .filter((line) => !line.trim().startsWith('#'))
  .join('\n')

// each job's text by its id, from its two-space `id:` line under `jobs:` to the next one
const jobs: Record<string, string> = Object.fromEntries(
  steps
    .slice(steps.indexOf('\njobs:\n'))
    .split(/\n(?= {2}[\w-]+:\n)/)
    .slice(1)
    .map((job) => [job.trim().split(':')[0]!, job]),
)
const publish = jobs.publish ?? ''
const header = (job: string) => job.slice(0, job.indexOf('\n    steps:'))

test('CI and publication both install the packed library after building the app', () => {
  for (const job of [ciJob('build'), publish]) {
    expect(job).toMatch(/run: npm run build\s+- run: npm run sdk:check/)
  }
  expect(publish.indexOf('npm run sdk:check')).toBeLessThan(publish.indexOf('fkn-sign release'))
})

const retries = (text: string) => [...text.matchAll(/for attempt in \$\(seq 1 (\d+)\)[\s\S]*?sleep (\d+)/g)]

describe('the job budgets', () => {
  /**
   * Every job has to outlast every wait it is allowed to perform, and the expensive half of a release
   * is already paid for by the time the publish job's waits start. A timeout expiring PAST `npm publish`
   * spends the version number and leaves its serving unconfirmed: the decide job answers changed=false
   * on a dispatch re-run, so the publish job does not run again.
   */
  test('each outlasts its retry windows, the publish job with the build and the publish still to pay for', () => {
    // the registry's, and the device check's after it (slice 9)
    expect(retries(publish).length, 'a retry loop moved or changed shape, so the sum below is not the publish job budget').toBe(2)
    expect(Object.keys(jobs), 'the jobs as this file reads them').toEqual(['decide', 'publish'])
    expect(jobs.decide, 'the step whose output the publish gate reads').toContain('\n        id: decide\n')
    for (const [id, job] of Object.entries(jobs)) {
      const waiting = retries(job).reduce((total, loop) => total + Number(loop[1]) * Number(loop[2]), 0)
      const timeout = header(job).match(/timeout-minutes: (\d+)/)
      expect(timeout, `the ${id} job declares no timeout, so a hung step runs for the runner maximum`).toBeTruthy()
      // for the publish job's checkout, npm ci, build, signature and publish
      const reserve = id === 'publish' ? 15 * 60 : 0
      expect(Number(timeout![1]) * 60 - waiting, `seconds the ${id} job has left after its retry windows`).toBeGreaterThanOrEqual(reserve)
    }
  })
})

// HOR-233 slice 9: every release is signed in place, and devices check it after it is served
describe('the in-place signature', () => {
  const names = [...publish.matchAll(/- name: (.+)/g)].map((match) => match[1]!.trim())
  const block = (name: string) => {
    const at = publish.indexOf(`- name: ${name}`)
    const next = publish.indexOf('- name: ', at + 1)
    return publish.slice(at, next === -1 ? undefined : next)
  }

  // proof: move the sign step after Publish and the release npm serves carries no fkn.json
  test('signs after the build and before the publish, with the key CI holds', () => {
    expect(names.indexOf('Sign the package in place')).toBeGreaterThan(names.indexOf('Build'))
    expect(names.indexOf('Sign the package in place')).toBeLessThan(names.indexOf('Publish'))
    expect(names.indexOf("Fetch Stub's key list")).toBeLessThan(names.indexOf('Sign the package in place'))
    const sign = block('Sign the package in place')
    expect(sign).toContain('FKN_RELEASE_KEY: ${{ secrets.FKN_RELEASE_KEY }}')
    expect(sign).toContain('node_modules/.bin/fkn-sign release . --npm --list "$RUNNER_TEMP/fkn-keys.json"')
    expect(block("Fetch Stub's key list")).toContain('set -o pipefail; curl -fsS https://api.fkn.app/v1/apps/fkn:app:173elff365hgaijng4mufbd4zo6lypfskb3zdd5jkpgd4hj4ovjjq/keys | jq .list > "$RUNNER_TEMP/fkn-keys.json"')
    // the decision gates the whole publish job, so these run only for a version the registry lacks
    for (const name of ["Fetch Stub's key list", 'Sign the package in place', 'Confirm devices verify it']) {
      expect(names, name).toContain(name)
      expect(block(name), `${name} has a condition of its own`).not.toMatch(/^\s+if:/m)
    }
    const gate = header(publish)
    expect(gate).toContain('\n    needs: decide\n')
    expect(gate).toContain("\n    if: needs.decide.outputs.changed == 'true'\n")
    expect(jobs.decide).toContain('\n      changed: ${{ steps.decide.outputs.changed }}\n')
  })

  // exit 2 is "unpkg does not serve every file yet", the only answer worth waiting out
  test('checks what devices check once the registry serves it, retrying only while unpkg catches up', () => {
    expect(names.indexOf('Confirm devices verify it')).toBeGreaterThan(names.indexOf('Confirm the registry serves it'))
    const verify = block('Confirm devices verify it')
    expect(verify).toContain('node_modules/.bin/fkn-sign verify "npm:@banou/stub@$VERSION" --list "$RUNNER_TEMP/fkn-keys.json"')
    expect(verify).toContain('if [ "$CODE" != "2" ]; then exit "$CODE"; fi')
  })
})

test('the website job is manual on main, uses the same signer and publishes only after verification', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  expect(pkg.devDependencies['@fkn/sign']).toBe('0.0.25')
  const site = readFileSync('.github/workflows/publish-site.yml', 'utf8')
  expect(site).toContain('workflow_dispatch:')
  expect(site).toContain("github.ref == 'refs/heads/main'")
  expect(site).toContain('environment: release')
  expect(site).not.toMatch(/npm publish|id-token:|^  (?:push|schedule):/m)
  expect(site).toContain('FKN_RELEASE_KEY: ${{ secrets.FKN_RELEASE_KEY }}')
  const sign = site.indexOf('node_modules/.bin/fkn-sign release')
  const verify = site.indexOf('node_modules/.bin/fkn-sign verify')
  expect(sign).toBeGreaterThan(site.indexOf('npm run build'))
  expect(verify).toBeGreaterThan(sign)
  expect(site.indexOf('node scripts/site-release.mjs publish')).toBeGreaterThan(verify)
})
