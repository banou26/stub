import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { build } from 'vite-plus'

import { catalogues, english, englishIn, LANGUAGE_KEY, offerEveryLanguage, PSEUDO } from './languages'
import { drawMontserrat } from './montserrat'
import { workerFakes } from './worker-fakes'

// HOR-1026 (stub in the viewer's language): the text around a page's own, in German, Japanese and the
// pseudo-language. The app is built as tests/title-page.spec.ts builds it, with every catalogue and the pseudo-language
// offered (tests/languages.ts) and the legal page swapped for one that throws while it renders, so /legal draws the
// error page.
// Spec Sequel (anilist:900001) has a long description and lists of 14 (tests/fake-fetch.ts).

const ROOT = join(import.meta.dirname, '..')
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
}
const SEQUEL = 'ag:(anilist:900001)'
const SCENE_CODE = 'eOOEIPhB0IQhB8IQg-TPYQg-D0IQ'
// trace.moe's three refusals, as its docs answer them (src/scene/search.ts)
const REFUSALS = [
  { status: 402, json: { error: 'Search quota depleted (quota per 24 hours: 100, used: 100)' } },
  { status: 503, json: { error: 'Search queue is full' } },
  { status: 400, json: { error: 'Failed to process image' } },
]

let dir: string
let server: Server
let origin: string

test.beforeAll(async () => {
  test.setTimeout(300_000)
  dir = mkdtempSync(join(tmpdir(), 'stub-frame-'))
  const plugins = join(ROOT, 'src', 'plugins')
  const fetch = join(ROOT, 'src', 'utils', 'fetch')
  const legal = join(ROOT, 'src', 'router', 'legal', 'index.tsx')
  await build({
    configFile: join(ROOT, 'vite.config.ts'),
    root: ROOT,
    logLevel: 'error',
    worker: { plugins: workerFakes },
    build: { outDir: dir, emptyOutDir: true },
    plugins: [offerEveryLanguage(), {
      name: 'spec-fakes',
      enforce: 'pre',
      resolveId: (source, importer) => {
        const path = importer && resolve(dirname(importer), source)
        return path === plugins ? join(ROOT, 'tests', 'fake-plugins.ts')
          : path === fetch ? join(ROOT, 'tests', 'fake-fetch.ts')
          : undefined
      },
      // an error with no message, so the page says so in its own words
      load: id => id === legal ? 'export default () => { throw new Error() }' : undefined,
    }],
  })

  server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? '/', 'http://app').pathname)
    const file = join(dir, path)
    const served = !relative(dir, file).startsWith('..') && existsSync(file) && statSync(file).isFile() ? file : join(dir, 'index.html')
    response.writeHead(200, { 'content-type': TYPES[extname(served)] ?? 'application/octet-stream' })
    createReadStream(served).pipe(response)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(async () => {
  await new Promise(resolve => server ? server.close(resolve) : resolve(undefined))
  if (dir) rmSync(dir, { recursive: true, force: true })
})

test.beforeEach(async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.route(url => !url.href.startsWith(origin), route => route.abort())
})

/**
 * The texts `text` draws and the labels `labels` carry, and each of `text` that runs past the viewport or spills
 * out of its own box, with the page if it scrolls sideways. `hidden` is read but not measured, being drawn 1 px wide
 * for a screen reader.
 */
const drawnNow = (page: Page, { text = [], labels = [], hidden = [] }: { text?: string[], labels?: string[], hidden?: string[] }) =>
  page.evaluate(({ text, labels, hidden }) => {
    const all = (selectors: string[]) => selectors.flatMap(selector => [...document.querySelectorAll(selector)])
    const words = [
      ...all([...text, ...hidden]).map(element => element.textContent!.trim()),
      ...all(labels).flatMap(element => ['aria-label', 'title'].map(name => element.getAttribute(name)).filter(value => value !== null)),
    ]
    const outside = all(text).flatMap(element => {
      const box = element.getBoundingClientRect()
      const spills = element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1
      return box.width && (spills || box.left < -0.5 || box.right > innerWidth + 0.5) ? [`${element.textContent!.trim()} runs past its box`] : []
    })
    const html = document.documentElement
    return { words, problems: html.scrollWidth > html.clientWidth + 1 ? [...outside, 'the page scrolls sideways'] : outside }
  }, { text, labels, hidden })

/** Draws the footer, Spec Sequel's lists and their pages, its modal's description, the not-found, sign-in and error pages and each scene refusal at `width`. */
const areaDrawn = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 900 })
  const words: string[] = []
  const problems: string[] = []
  const read = async (view: string, selectors: Parameters<typeof drawnNow>[1]) => {
    const now = await drawnNow(page, selectors)
    words.push(...now.words)
    problems.push(...now.problems.map(problem => `${view}: ${problem}`))
  }
  const lists = ['[data-characters]', '[data-staff]', '[data-themes]']

  await page.goto(`${origin}/title/${SEQUEL}`)
  for (const list of lists) await expect(page.locator(`${list} nav`)).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('footer')).toBeVisible()
  await read('the title page', { text: ['footer a'], labels: ['footer .version', 'footer .end a', ...lists.flatMap(list => [`${list} nav`, `${list} nav button`])] })
  for (const list of lists) await page.locator(`${list} nav button`).last().click()
  await read('a page picked', { hidden: lists.map(list => `${list} nav [role="status"]`) })

  await page.goto(`${origin}/media/${SEQUEL}`)
  const toggle = page.locator('.modal .toggle-button')
  await expect(toggle).toBeVisible({ timeout: 30_000 })
  await read('the modal', { text: ['.modal .toggle-button'] })
  await toggle.click()
  await read('the modal, its description open', { text: ['.modal .toggle-button'] })

  for (const path of ['/nowhere', '/login/callback']) {
    await page.goto(`${origin}${path}`)
    await expect(page.locator('.content > div')).not.toBeEmpty()
    await read(path, { text: ['.content > div'] })
  }

  await page.goto(`${origin}/legal`)
  await expect(page.locator('.panel h2')).toBeVisible({ timeout: 30_000 })
  await read('the error page', { text: ['.panel h2', '.panel .message', '.panel button'] })
  const copy = page.locator('.panel button').last()
  const uncopied = (await copy.textContent())!
  await copy.click()
  await expect(copy).not.toHaveText(uncopied)
  await read('the error page, its details copied', { text: ['.panel button'] })

  for (const refusal of REFUSALS) {
    await page.unroute('https://api.trace.moe/**')
    await page.route('https://api.trace.moe/**', route => route.fulfill({ ...refusal, headers: { 'access-control-allow-origin': '*' } }))
    await page.goto(`${origin}/search?scene=${SCENE_CODE}`)
    await expect(page.locator('.status')).toBeVisible({ timeout: 30_000 })
    await read(`trace.moe answering ${refusal.status}`, { text: ['.status'] })
  }
  return { words, problems }
}

// The owner's answer of 2026-12-13 (APP-1376): GitHub's mark after the version at the footer's end, a link to the
// repository the privacy page links, named Source code
const WHITE_ON_BLACK = (alpha: number, under: number) => {
  const luminance = (value: number) => {
    const channel = value / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  }
  const over = alpha * 255 + (1 - alpha) * under
  return (luminance(over) + 0.05) / (luminance(under) + 0.05)
}

// Both marks travel with the version. Neither should make the row taller.
const footerWithAndWithout = (page: Page) => page.locator('footer').evaluate(footer => {
  const link = footer.querySelector<HTMLElement>('.source')!
  const discord = footer.querySelector<HTMLElement>('.discord')!
  const version = footer.querySelector('.version')!.getBoundingClientRect()
  const mark = link.querySelector('svg')!.getBoundingClientRect()
  const height = footer.getBoundingClientRect().height
  const boxes = [...footer.querySelectorAll('a')].map(anchor => anchor.getBoundingClientRect())
  const separate = boxes.every((box, index) => boxes.slice(index + 1).every(other =>
    box.right <= other.left || other.right <= box.left || box.bottom <= other.top || other.bottom <= box.top,
  ))
  link.style.display = discord.style.display = 'none'
  const without = footer.getBoundingClientRect().height
  link.style.display = discord.style.display = ''
  return {
    after: mark.left >= version.right,
    level: Math.abs((mark.top + mark.bottom) / 2 - (version.top + version.bottom) / 2) < 2,
    separate,
    height,
    without,
  }
})

test('the footer ends with GitHub\'s mark after the version, a link to stub\'s code in a new tab with a focus ring, 44 px on a phone', async ({ page }) => {
  await drawMontserrat(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/privacy`)
  const repository = await page.getByRole('link', { name: 'github.com/banou26/stub', exact: true }).getAttribute('href', { timeout: 30_000 })
  const source = page.locator('footer').getByRole('link', { name: 'Source code', exact: true })
  await expect(source).toHaveAttribute('href', repository!)
  await expect(source).toHaveAttribute('target', '_blank')
  await expect(source).toHaveAttribute('rel', 'noreferrer noopener')
  await expect(source).toHaveAttribute('title', 'Source code')
  await expect(source.locator('svg')).toHaveAttribute('aria-hidden', 'true')
  expect(await page.locator('footer a').last().evaluate(last => last.matches('.source')), 'the footer\'s last link').toBe(true)

  for (const [width, height, target] of [[1440, 900, 26], [390, 844, 44]] as const) {
    await page.setViewportSize({ width, height })
    const drawn = await page.locator('footer').evaluate(footer => {
      const version = footer.querySelector('.version')!.getBoundingClientRect()
      const link = footer.querySelector('.source')!
      const box = link.getBoundingClientRect()
      const mark = link.querySelector('svg')!.getBoundingClientRect()
      return {
        after: mark.left >= version.right,
        level: Math.abs((mark.top + mark.bottom) / 2 - (version.top + version.bottom) / 2) < 2,
        centred: Math.abs((mark.left + mark.right) / 2 - (box.left + box.right) / 2) < 0.5 && Math.abs((mark.top + mark.bottom) / 2 - (box.top + box.bottom) / 2) < 0.5,
        mark: [mark.width, mark.height],
        box: [box.width, box.height],
        inside: box.right <= document.documentElement.clientWidth,
        color: getComputedStyle(link).color,
        page: getComputedStyle(document.body).backgroundColor,
      }
    })
    expect(drawn, `${width} px`).toMatchObject({ after: true, level: true, centred: true, mark: [18, 18], inside: true })
    expect(Math.min(...drawn.box), `${width} px: the target`).toBeGreaterThanOrEqual(target)
    const tall = await footerWithAndWithout(page)
    expect(tall.height, `${width} px: the link adds nothing to the footer's height`).toBe(tall.without)
    const [, , , alpha = '1'] = drawn.color.match(/[\d.]+/g)!
    const [under] = drawn.page.match(/\d+/)!.map(Number)
    expect(WHITE_ON_BLACK(Number(alpha), under!), `${width} px: the mark against the page`).toBeGreaterThanOrEqual(3)
  }

  await page.locator('footer').getByRole('link', { name: 'Privacy', exact: true }).focus()
  await page.keyboard.press('Tab')
  const invite = page.locator('footer').getByRole('link', { name: 'Stub feedback on Discord', exact: true })
  await expect(invite).toBeFocused()
  await expect(invite).toHaveCSS('outline-style', 'solid')
  await page.keyboard.press('Tab')
  await expect(source).toBeFocused()
  const ring = await source.evaluate(link => ({ visible: link.matches(':focus-visible'), outline: getComputedStyle(link).outline }))
  expect(ring).toEqual({ visible: true, outline: 'rgba(255, 255, 255, 0.8) solid 2px' })

  for (const path of ['/', '/settings', `/title/${SEQUEL}`]) {
    await page.goto(`${origin}${path}`)
    await expect(page.locator('footer').getByRole('link', { name: 'Source code', exact: true }), path).toHaveAttribute('href', repository!, { timeout: 30_000 })
  }
})

test('the Discord invite has its own target and opens only on activation', async ({ page, context }) => {
  const requests: string[] = []
  context.on('request', request => {
    if (new URL(request.url()).hostname === 'discord.gg') requests.push(request.url())
  })
  await context.route('https://discord.gg/**', route => route.fulfill({ contentType: 'text/html', body: '<title>Community</title>' }))
  await drawMontserrat(page)
  await page.goto(`${origin}/privacy`)
  const footer = page.locator('footer')
  const invite = footer.getByRole('link', { name: 'Stub feedback on Discord', exact: true })
  await expect(invite).toHaveAttribute('href', 'https://discord.gg/ng6MtBRjUV', { timeout: 30_000 })
  for (const width of [1440, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await invite.scrollIntoViewIfNeeded()
    const boxes = await footer.locator('.end a').evaluateAll(links => links.map(link => {
      const { left, right, width, height, top } = link.getBoundingClientRect()
      return { left, right, width, height, top }
    }))
    expect(boxes).toHaveLength(2)
    const [first, last] = boxes
    expect(first!.right).toBeLessThanOrEqual(last!.left)
    expect(first!.top).toBeCloseTo(last!.top, 0)
    for (const box of boxes) {
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(width > 768 ? 26 : 44)
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.right).toBeLessThanOrEqual(width)
    }
  }
  await invite.focus()
  expect(requests).toEqual([])
  const [opened] = await Promise.all([context.waitForEvent('page'), page.keyboard.press('Enter')])
  await expect(opened).toHaveTitle('Community')
  expect(requests).toEqual(['https://discord.gg/ng6MtBRjUV'])
  expect(await opened.evaluate(() => !window.opener && !document.referrer)).toBe(true)
  await opened.close()
})

test('the footer\'s mark stays on the version\'s line, the footer as tall as without it at 360 px in English and 390 in Russian and the pseudo-language, the two wrapping together where the row has no room', async ({ page }) => {
  test.setTimeout(120_000)
  // the widths of the words viewers read
  await drawMontserrat(page)
  // at 320 px in English the row has room for the version and not the mark, so the version goes down with it. Japanese
  // is drawn in the machine's own font, Montserrat holding none of it, so whether its row has the room differs from one
  // machine to the next (it has on macOS, not on the Linux runners): its height is not read, its line is
  for (const [language, width, asTall] of [['en', 360, true], ['ja', 390, false], ['ru', 390, true], [PSEUDO, 390, true], ['en', 320, false]] as const) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`${origin}/privacy`)
    await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('lang', language)
    await expect(page.locator('footer .source')).toBeVisible({ timeout: 30_000 })
    const { after, level, height, without, separate } = await footerWithAndWithout(page)
    expect({ after, level }, `${language} at ${width} px: on the version's line`).toEqual({ after: true, level: true })
    expect(separate, `${language} at ${width} px: all footer links have separate targets`).toBe(true)
    if (asTall) expect(height, `${language} at ${width} px: the footer's height`).toBe(without)
  }
})

test.describe('in German, Japanese and the pseudo-language', () => {
  for (const language of [PSEUDO, 'de', 'ja']) {
    test(`${language}: the footer, paging, toggle, error and refusal lines fit at 1440 and 390 px, with none of their words in English`, async ({ page }) => {
      test.setTimeout(240_000)
      await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
      const code = english()
      const translated = language === PSEUDO ? undefined : catalogues()[language]
      for (const width of [1440, 390]) {
        const { words, problems } = await areaDrawn(page, width)
        await expect(page.locator('html')).toHaveAttribute('lang', language)
        expect(problems, `${width} px`).toEqual([])
        expect(words.length, `${width} px: the control, the area's words were read`).toBeGreaterThan(30)
        expect(englishIn(words, code, translated), `${width} px`).toEqual([])
      }
    })
  }

  test('the control: in English the same reading finds the area\'s own words', async ({ page }) => {
    test.setTimeout(120_000)
    const { words } = await areaDrawn(page, 1440)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    expect(englishIn(words, english()).length).toBeGreaterThan(25)
  })
})
