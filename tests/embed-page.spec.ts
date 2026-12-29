import type { AddressInfo } from 'node:net'

import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { copyFileSync, createReadStream, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, posix } from 'node:path'

import { packedPaths } from '../scripts/check-npm-entry.mjs'

// fkn.app/app serves the PACKAGE root on the tenant origin, so nothing at that origin's root is the
// package's. 0.0.27's player answered 502 there (measured 2026-09-26): the watch route framed
// '/embed.html' and the page named '/assets/...'. This builds the package as `npm run build` does and
// serves what `npm pack` would publish under a prefix, where an origin-root url 404s just as the
// tenant refuses it, and a file left out of the package 404s as it does there.

const ROOT = join(import.meta.dirname, '..')
const PREFIX = '/some/prefix/'
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' }

/** the url a built chunk computes for the page, as scripts/embed-page.ts renders it */
const FRAMED = /new URL\(\s*(["'`])([^"'`]*embed\.html)\1\s*,\s*import\.meta\.url\s*\)/g

let pkg: string
let packed: string[]
let websiteScripts: string[]
let server: Server
let origin: string

test.beforeAll(async () => {
  test.setTimeout(300_000)
  pkg = mkdtempSync(join(tmpdir(), 'stub-embed-page-'))
  // the two vite builds of `npm run build`, written to a package root of their own so build/ is untouched
  for (const config of ['vite.config.ts', 'vite.lib.config.ts']) {
    execFileSync(join(ROOT, 'node_modules', '.bin', 'vp'), ['build', '--config', config, '--outDir', join(pkg, 'build')], { cwd: ROOT, stdio: 'pipe' })
    if (config === 'vite.config.ts') {
      websiteScripts = readdirSync(join(pkg, 'build/assets')).filter(name => name.endsWith('.js')).map(name => `build/assets/${name}`)
    }
  }
  copyFileSync(join(ROOT, 'package.json'), join(pkg, 'package.json'))
  packed = packedPaths(JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: pkg, encoding: 'utf8' })))

  server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? '/', 'http://package').pathname)
    const file = path.startsWith(PREFIX) ? path.slice(PREFIX.length) : undefined
    if (!file || !packed.includes(file)) {
      response.writeHead(404).end('not in the package')
      return
    }
    response.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'content-security-policy': "script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; object-src 'none'; base-uri 'self'",
    })
    createReadStream(join(pkg, file)).pipe(response)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(async () => {
  await new Promise(resolve => server ? server.close(resolve) : resolve(undefined))
  if (pkg) rmSync(pkg, { recursive: true, force: true })
})

test('the npm package excludes website scripts even when a module is named lib', () => {
  expect(websiteScripts.length).toBeGreaterThan(0)
  expect(websiteScripts.filter(file => packed.includes(file))).toEqual([])
})

test('the player page loads from under a prefix, with every file it names', async ({ page }) => {
  // the page frames the fkn.app api, which has nothing to do with whether its own files resolve
  await page.route(url => !url.href.startsWith(origin), route => route.abort())
  const answered: string[] = []
  page.on('response', response => {
    if (response.url().startsWith(origin)) answered.push(`${response.status()} ${response.url().slice(origin.length)}`)
  })

  await page.goto(`${origin}${PREFIX}build/embed.html`)

  // with no source to play the page says so, which only its module can do
  await expect(page.locator('#app')).toHaveText('Unsupported or missing parameters')
  expect(answered.filter(line => !line.startsWith('200 '))).toEqual([])
  expect(answered.some(line => line.startsWith(`200 ${PREFIX}build/assets/lib-embed-`) && line.endsWith('.js'))).toBe(true)
  // the player's skin, which the page's module carries
  const rules = await page.evaluate(() => [...document.styleSheets].flatMap(sheet => [...sheet.cssRules]).map(rule => rule.cssText).join('\n'))
  expect(rules).toContain('.media-sr-only')
  expect(rules).not.toContain('.react-flow__renderer')
})

for (const [locale, language] of [['de-DE', 'de'], ['es-MX', 'es-419']] as const) {
  test(`a ${locale} browser reads the player page and the player's labels in ${language}`, async ({ browser }) => {
    const context = await browser.newContext({ locale })
    const page = await context.newPage()
    await page.route(url => !url.href.startsWith(origin), route => route.abort())
    const answered: string[] = []
    page.on('response', response => {
      if (response.url().startsWith(origin)) answered.push(`${response.status()} ${response.url().slice(origin.length)}`)
    })

    await page.goto(`${origin}${PREFIX}build/embed.html`)

    const catalogue = JSON.parse(readFileSync(join(ROOT, 'src', 'locales', `${language}.json`), 'utf8')) as Record<string, string>
    await expect(page.locator('#app')).toHaveText(catalogue['Unsupported or missing parameters']!)

    expect(answered.filter(line => !line.startsWith('200 '))).toEqual([])

    const chunks = packed.filter(path => path.startsWith(`build/assets/lib-${language}-`))
    expect(chunks).toHaveLength(2)
    const loaded = await page.evaluate(
      urls => Promise.all(urls.map(async url => (await import(url) as { default: Record<string, string> }).default)),
      chunks.map(chunk => `${origin}${PREFIX}${chunk}`),
    )
    expect(loaded.filter(messages => messages['Unsupported or missing parameters']), 'stub\'s catalogue').toHaveLength(1)
    expect(loaded.filter(messages => messages['Play (k)']), 'the player\'s labels').toHaveLength(1)
    await context.close()
  })
}

// The page inherits nothing from the watch page framing it: on production on 2026-11-10 every player's messages drew in
// Times New Roman and their buttons in Arial, and Prime Video's ran to a phone's edges.
for (const [player, sourceUri, url] of [
  ['Crunchyroll', 'cr:GXXXXXXXX', 'https://www.crunchyroll.com/watch/GXXXXXXXX'],
  ['Prime Video', 'amazon:amzn1.dv.gti.x', 'https://www.amazon.com/gp/video/detail/amzn1.dv.gti.x'],
  ['Netflix', 'nf:1', 'https://www.netflix.com/watch/1'],
] as const) {
  test(`the ${player} player's messages and their buttons draw in stub's font, clear of a phone's sides`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await context.newPage()
    await page.route(url => !url.href.startsWith(origin), route => route.abort())
    await page.goto(`${origin}${PREFIX}build/embed.html?${new URLSearchParams({ mediaUri: 'm', episodeUri: 'e', sourceUri, url })}`)
    await expect(page.locator('.overlay')).toBeVisible()

    // a player shows its message and button once the site answers, so a line of short words, which fills each line to
    // within a word, and a button of the player's own class stand in for them
    const read = await page.locator('.overlay').evaluate(overlay => {
      const line = document.createTextNode('a '.repeat(300))
      const button = Object.assign(document.createElement('button'), { className: 'login-button', textContent: 'Retry' })
      overlay.append(line, button)
      const range = document.createRange()
      range.selectNodeContents(line)
      const lines = [...range.getClientRects()]
      return {
        fonts: [document.body, overlay, button].map(element => getComputedStyle(element).fontFamily),
        left: Math.min(...lines.map(({ left }) => left)),
        right: document.documentElement.clientWidth - Math.max(...lines.map(({ right }) => right)),
      }
    })
    expect(read.fonts).toEqual(Array(3).fill('Montserrat, system-ui, sans-serif'))
    expect(read.left).toBeGreaterThanOrEqual(16)
    expect(read.right).toBeGreaterThanOrEqual(16)
    await context.close()
  })
}

// the videojs skin Netflix plays in sizes everything from a 16px root, so the app's 62.5% root stays off this page:
// under it the skin's buttons drew at 22.5px and its text at 8px (measured 2026-11-11)
test('the Netflix player\'s controls keep the skin\'s own size', async ({ page }) => {
  await page.route(url => !url.href.startsWith(origin), route => route.abort())
  await page.goto(`${origin}${PREFIX}build/embed.html?${new URLSearchParams({ mediaUri: 'm', episodeUri: 'e', sourceUri: 'nf:1', url: 'https://www.netflix.com/watch/1' })}`)
  const button = page.locator('.media-default-skin .media-button--icon').first()
  await expect(button).toHaveCSS('height', '36px')
  await expect(page.locator('.media-default-skin')).toHaveCSS('font-size', '13px')
})

test('the watch route frames the page beside whichever build runs it', async ({ request }) => {
  const chunks = [
    'build/index.js',
    ...readdirSync(join(pkg, 'build', 'assets')).filter(name => name.endsWith('.js')).map(name => `build/assets/${name}`),
  ]
  const framed = chunks.flatMap(chunk =>
    [...readFileSync(join(pkg, chunk), 'utf8').matchAll(FRAMED)].map(([, , path]) => ({ chunk, url: new URL(path!, `${origin}${PREFIX}${chunk}`).href })),
  )

  // An entry may import its watch route in a shared chunk. Check reachability from both
  // real entry points, never just the presence of embed.html somewhere in the build.
  const reachesPlayer = (entry: string) => {
    const seen = new Set<string>()
    const visit = (file: string): boolean => {
      if (seen.has(file) || !chunks.includes(file)) return false
      seen.add(file)
      if (framed.some(frame => frame.chunk === file)) return true
      const code = readFileSync(join(pkg, file), 'utf8')
      const imports = code.matchAll(/\b(?:from|import)\s*\(?\s*["'`](\.\.?\/[^"'`]+\.js)["'`]/g)
      return [...imports].some(([, path]) => visit(posix.join(posix.dirname(file), path!)))
    }
    return visit(entry)
  }
  const web = readFileSync(join(pkg, 'build/index.html'), 'utf8').match(/<script[^>]+src="\/(assets\/[^"]+\.js)"/)?.[1]
  expect(web).toBeTruthy()
  expect(reachesPlayer('build/index.js')).toBe(true)
  expect(reachesPlayer('build/' + web)).toBe(true)
  expect(reachesPlayer('build/missing.js')).toBe(false)
  for (const { url } of framed) {
    expect(url).toBe(`${origin}${PREFIX}build/embed.html`)
    const response = await request.get(url)
    expect(response.status()).toBe(200)
    expect(await response.text()).toContain('<title>Stub - Embed</title>')
  }
})

test('the player page satisfies tenant script-src CSP with zero inline scripts', async ({ page }) => {
  await page.route(url => !url.href.startsWith(origin), route => route.abort())
  await page.addInitScript(() => {
    const recorded: { directive: string, blocked: string }[] = []
    ;(globalThis as { __cspViolations?: typeof recorded }).__cspViolations = recorded
    globalThis.addEventListener('securitypolicyviolation', event => {
      recorded.push({ directive: event.effectiveDirective || event.violatedDirective, blocked: event.blockedURI })
    })
  })

  await page.goto(`${origin}${PREFIX}build/embed.html`)
  await expect(page.locator('#app')).toHaveText('Unsupported or missing parameters')
  expect(await page.evaluate(() => (globalThis as { __cspViolations?: unknown[] }).__cspViolations)).toEqual([])

  // Control: an injected inline script under the same response CSP must fail closed.
  await page.evaluate(() => {
    const script = document.createElement('script')
    script.textContent = 'globalThis.__inlineProbeExecuted = true'
    document.head.append(script)
  })
  const probe = await page.evaluate(() => ({
    executed: (globalThis as { __inlineProbeExecuted?: boolean }).__inlineProbeExecuted,
    violations: (globalThis as { __cspViolations?: { directive: string, blocked: string }[] }).__cspViolations ?? [],
  }))
  expect(probe.executed).toBeUndefined()
  expect(probe.violations).toContainEqual({ directive: 'script-src-elem', blocked: 'inline' })
})

test('a built-in Commons film shows its picture and credits under the controls, and a failed stream leaves no video', async ({ page }) => {
  // Generated locally with ffmpeg -f lavfi -i color=c=lime:s=64x36:r=4:d=8 -c:v libvpx-vp9 -threads 1 -pix_fmt yuv420p green.webm
  const bytes = readFileSync(join(ROOT, 'tests', 'fixtures', 'streaming', 'green.webm'))
  const name = 'Example.webm'
  const file = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/' + name
  const sourceUri = 'wikicommons:tt1254207.40108642'
  const url = 'https://commons.wikimedia.org/wiki/File:' + name
  const params = new URLSearchParams({ mediaUri: 'omdb:tt1254207', episodeUri: sourceUri, sourceUri, url })
  const errors: string[] = []
  let broken = false
  await page.setViewportSize({ width: 800, height: 450 })
  page.on('pageerror', error => errors.push(error.message))
  await page.route(target => target.origin !== origin, route => {
    const request = route.request()
    const target = new URL(request.url())
    const headers = { 'access-control-allow-origin': '*' }
    if (target.hostname === 'www.wikidata.org') return route.fulfill({ headers, json: { claims: { P10: [{
      rank: 'normal', mainsnak: { datavalue: { value: name } }, qualifiers: { P3831: [{ datavalue: { value: { id: 'Q89347362' } } }] },
    }] } } })
    if (target.hostname === 'commons.wikimedia.org') return route.fulfill({ headers, json: { query: { pages: [{
      title: 'File:' + name, pageid: 40108642, videoinfo: [{
        duration: 8, url: file, mime: 'video/webm', height: 36,
        extmetadata: { License: { value: 'cc-zero' }, LicenseShortName: { value: 'CC0' }, Artist: { value: 'Studio' } },
      }],
    }] } } })
    if (target.href !== file) return route.abort()
    if (broken) return route.fulfill({ status: 404, body: '' })
    const start = Number(/^bytes=(\d+)-/.exec(request.headers().range ?? '')?.[1] ?? 0)
    return route.fulfill({
      status: 206, contentType: 'video/webm', body: bytes.subarray(start),
      headers: { ...headers, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${bytes.length - 1}/${bytes.length}`, 'cache-control': 'no-store' },
    })
  })
  await page.goto(`${origin}${PREFIX}build/embed.html?${params}`)
  const video = page.locator('video')
  await expect(video).toHaveJSProperty('videoWidth', 64)
  await video.evaluate((item: HTMLVideoElement) => {
    item.pause()
    item.currentTime = 2
  })
  await page.waitForFunction(() => {
    const item = document.querySelector('video')
    return item?.paused && !item.seeking && Math.abs(item.currentTime - 2) < 0.1
  })
  await page.mouse.move(80, 40)
  await expect(page.getByRole('link', { name: /Studio.*CC0/ })).toHaveAttribute('href', url)
  await expect(page.getByRole('button', { name: /Play/ }).first()).toBeVisible()
  // A playing video under an opaque black layer still sends perfectly good playback reports.
  const pixel = await page.evaluate(async data => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + data
    await image.decode()
    const context = document.createElement('canvas').getContext('2d')!
    context.drawImage(image, 400, 225, 1, 1, 0, 0, 1, 1)
    return Array.from(context.getImageData(0, 0, 1, 1).data)
  }, (await page.screenshot()).toString('base64'))
  expect(pixel[1]!).toBeGreaterThan(170)
  expect(pixel[0]!).toBeLessThan(50)
  expect(pixel[2]!).toBeLessThan(50)

  broken = true
  await page.reload()
  await expect(page.getByText('Failed to load player')).toBeVisible()
  await expect(video).toHaveCount(0)
  expect(errors).toEqual([])
})

test('only the packaged player and graph views load their respective styles', async ({ page }) => {
  const skin = '.media-sr-only'
  const flow = '.react-flow__renderer'
  await page.route(url => !url.href.startsWith(origin), route => route.abort())
  // The entry itself can be a one-line import. Check the actual styles installed
  // by its dependencies when FKN mounts the package without any HTML of its own.
  for (const [path, entry] of [
    ['/', 'index.js'], ['/calendar-widget', 'widget-calendar.js'], ['/picks-widget', 'widget-picks.js'],
    ['/debug/trace', 'index.js'],
  ] as const) {
    await page.route(origin + path, route => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><body><script type="module">
        await import("${PREFIX}build/${entry}")
        document.documentElement.dataset.loaded = "yes"
      </script>`,
    }))
    await page.goto(origin + path)
    await expect(page.locator('html')).toHaveAttribute('data-loaded', 'yes', { timeout: 15_000 })
    const debug = path === '/debug/trace'
    if (debug) await expect(page.locator('[data-debug-trace] h1')).toHaveText('Graph trace')
    const rules = await page.evaluate(() => [...document.styleSheets].flatMap(sheet => [...sheet.cssRules]).map(rule => rule.cssText).join('\n'))
    expect(rules.includes(flow), path + ' graph styles').toBe(debug)
    expect(rules.includes(skin), path + ' player styles').toBe(false)
  }
})
