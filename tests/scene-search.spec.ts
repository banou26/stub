import type { AddressInfo } from 'node:net'
import type { Locator, Page, Request } from '@playwright/test'

import { expect as baseExpect, test } from '@playwright/test'
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { build } from 'vite-plus'

import { frame, letterboxed, withPhoneChrome } from './fixtures/scene/frame'
import { catalogues, LANGUAGE_KEY } from './languages'
import { workerFakes } from './worker-fakes'

// The scene search on anime.fkn.app, built and served the way tests/sites.spec.ts does: one build under the
// sites' names, every request that leaves the server refused, AniList answering Spec Rated (anilist:900040) and
// AniZip its 26 episodes (tests/fake-fetch.ts). trace.moe is answered here, and only here can it be told apart from
// the relay: a request that reaches this route left the browser itself, since tests/fake-fetch.ts stands in for the
// relay and hands anything it does not know to FKN's cloud, which every test refuses.

// a site draws nothing until its worker has booted, 13 to 17 s with the browser held to 10% of a CPU (sites.spec.ts)
const expect = baseExpect.configure({ timeout: 30_000 })
test.describe.configure({ timeout: 180_000 })

const ROOT = join(import.meta.dirname, '..')
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
}
// what tests/fixtures/scene/frame.ts codes to (tests/unit/scene/code.test.ts)
const FRAME_CODE = 'eOOEIPhB0IQhB8IQg-TPYQg-D0IQ'
const png = (pixels: ReturnType<typeof frame>) =>
  PNG.sync.write(Object.assign(new PNG({ width: pixels.width, height: pixels.height }), { data: Buffer.from(pixels.data) }))
const FRAME = png(frame())
// a portrait phone's screenshot of the frame, its clock and indicators lit in the bars, which coded whole is another picture
const PHONE = png(withPhoneChrome(letterboxed(frame(), 640, 1386)))

let dir: string
let server: Server
let port: string

test.beforeAll(async () => {
  test.setTimeout(300_000)
  dir = mkdtempSync(join(tmpdir(), 'stub-scene-'))
  const plugins = join(ROOT, 'src', 'plugins')
  const fetch = join(ROOT, 'src', 'utils', 'fetch')
  await build({
    configFile: join(ROOT, 'vite.config.ts'),
    root: ROOT,
    logLevel: 'error',
    worker: { plugins: workerFakes },
    build: { outDir: dir, emptyOutDir: true },
    plugins: [{
      name: 'spec-fakes',
      enforce: 'pre',
      resolveId: (source, importer) => {
        const path = importer && resolve(dirname(importer), source)
        return path === plugins ? join(ROOT, 'tests', 'fake-plugins.ts')
          : path === fetch ? join(ROOT, 'tests', 'fake-fetch.ts')
          : undefined
      },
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
  port = String((server.address() as AddressInfo).port)
})

test.afterAll(async () => {
  await new Promise(resolve => server ? server.close(resolve) : resolve(undefined))
  if (dir) rmSync(dir, { recursive: true, force: true })
})

// trace.moe's answer for the frame, in its own shape (a real one, 2026-10-24, is in tests/unit/scene/search.test.ts):
// Spec Rated's episode 1 in two copies, a special of Spec Sequel with no episode, and a show under the 0.9 bar
const ANSWER = {
  frameCount: 1736418809, error: '', quota: 100, quotaUsed: 1,
  result: [
    { anilist: 900040, filename: 'Spec Rated - 01 (BD).mp4', episode: 1, episode_start: 1, episode_end: 1, from: 282.3, at: 289.8, to: 292.7, similarity: 0.9922 },
    { anilist: 900040, filename: 'Spec Rated - 01 (TV).mp4', episode: 1, episode_start: 1, episode_end: 1, from: 272.19, at: 279.8, to: 282.7, similarity: 0.9844 },
    { anilist: 900001, filename: 'Spec Sequel - OVA.mp4', episode: null, episode_start: null, episode_end: null, from: 97.7, at: 98.2, to: 98.9, similarity: 0.944 },
    { anilist: 900010, filename: 'Spec Late - 07.mp4', episode: 7, episode_start: 7, episode_end: 7, from: 1252, at: 1252.2, to: 1255.2, similarity: 0.5676 },
  ],
}

/**
 * Answers trace.moe as a CORS-open upstream does, and keeps every request it got and every request the page made,
 * the worker's included, wherever it went. A preflight would be one more request to trace.moe.
 */
const traceMoe = async (page: Page, answer: () => { status: number, json: unknown } = () => ({ status: 200, json: ANSWER })) => {
  const asked: Request[] = []
  const sent: Request[] = []
  page.context().on('request', request => { sent.push(request) })
  await page.context().route(url => url.port !== port, route => route.abort())
  await page.context().route('https://api.trace.moe/**', route => {
    asked.push(route.request())
    return route.fulfill({ ...answer(), headers: { 'access-control-allow-origin': '*' } })
  })
  return { asked, sent }
}

const at = (host: string, path = '/') => `http://${host}:${port}${path}`
const field = (page: Page) => page.getByRole('textbox', { name: 'Search by title' })
const sceneUrl = new RegExp(`/search\\?scene=${FRAME_CODE}$`)

/**
 * What a drop or a paste hands the page: the file itself, built in the page from its bytes, on the focused element as
 * the browser sends it. Answers whether the page took each event from the browser, which opens a dropped file in the
 * tab when its dragover or its drop is not taken.
 */
const handOver = (page: Page, kind: 'drop' | 'paste', bytes: Buffer, name: string) =>
  page.evaluate(({ kind, bytes, name }) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([new Uint8Array(bytes)], name, { type: 'image/png' }))
    const events = kind === 'paste'
      ? [new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })]
      : ['dragover', 'drop'].map(type => new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }))
    const target = document.activeElement ?? document
    return events.map(event => {
      target.dispatchEvent(event)
      return event.defaultPrevented
    })
  }, { kind, bytes: [...bytes], name })

test('a picture picked on anime.fkn.app\'s search page finds its show, from the browser, by its color code alone', async ({ page }) => {
  const { asked, sent } = await traceMoe(page)
  await page.goto(at('anime.localhost', '/search'))
  await expect(field(page)).toBeVisible()
  await page.locator('.text-field input[type="file"]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: FRAME })
  await expect(page).toHaveURL(sceneUrl)

  await expect(page.locator('.heading')).toHaveText('Scene search')
  await expect(page.locator('.credit')).toHaveText('Scenes found by trace.moe')
  const scenes = page.locator('.scene')
  await expect(scenes).toHaveCount(2)
  await expect(scenes.nth(0)).toContainText('Spec Rated')
  await expect(scenes.nth(0).locator('a[href^="/media/"]').first()).toHaveAttribute('href', /anilist:900040\b/)
  const moment = scenes.nth(0).locator('a.moment')
  await expect(moment, 'the earliest copy of episode 1').toHaveText('Episode 1, 4:32')
  await expect(moment).toHaveAttribute('href', /^\/watch\/[^?]+\/[^?]+\?t=272$/)
  await expect(scenes.nth(1), 'the special').toContainText('Spec Sequel')
  await expect(scenes.nth(1).locator('.moment'), 'a moment with no episode opens only the show').toHaveCount(0)

  expect(asked.map(request => [request.method(), request.url()])).toEqual([['GET', `https://api.trace.moe/search?vector=${FRAME_CODE}`]])
  const [search] = asked
  expect(search!.headers().origin, 'asked by the page itself, which a relay is not').toBe(at('anime.localhost', ''))
  expect(search!.postDataBuffer(), 'no body').toBeNull()
  expect(sent.filter(request => request.postDataBuffer()).map(request => request.url()), 'no request carries a body, so none the picture').toEqual([])
  expect(sent.filter(request => request.url().includes(FRAME_CODE)).map(request => request.url()), 'the code goes to trace.moe alone').toEqual([`https://api.trace.moe/search?vector=${FRAME_CODE}`])

  await moment.click()
  await expect(page, 'the episode opens at the scene').toHaveURL(/\/watch\/.+\?t=272$/)
})

test('a phone screenshot dropped on the page is searched as its frame, and a pasted one too', async ({ page }) => {
  const { asked } = await traceMoe(page)
  await page.goto(at('anime.localhost', '/search?q=spec'))
  await expect(field(page)).toBeVisible()
  expect(await handOver(page, 'drop', PHONE, 'phone.png'), 'its dragover and its drop taken').toEqual([true, true])
  await expect(page, 'the same code as the frame').toHaveURL(sceneUrl)
  await expect(page.locator('.scene').first()).toBeVisible()

  await page.goBack()
  await expect(page).toHaveURL(/\/search\?q=spec$/)
  await expect(field(page)).toHaveValue('spec')
  expect(await handOver(page, 'paste', PHONE, 'phone.png')).toEqual([true])
  await expect(page).toHaveURL(sceneUrl)
  await expect(page.locator('.scene').first()).toBeVisible()
  expect(asked.map(request => request.url()), 'one ask per open').toEqual([
    `https://api.trace.moe/search?vector=${FRAME_CODE}`,
    `https://api.trace.moe/search?vector=${FRAME_CODE}`,
  ])
})

test('the address alone reopens the search on a reload, and a refusal is its one line', async ({ page }) => {
  let refuse = false
  const { asked } = await traceMoe(page, () => refuse
    ? { status: 402, json: { quota: 100, quotaUsed: 100, error: 'Search quota depleted (quota per 24 hours: 100, used: 100)' } }
    : { status: 200, json: ANSWER })
  await page.goto(at('anime.localhost', `/search?scene=${FRAME_CODE}`))
  await expect(page.locator('.scene').first()).toBeVisible()
  refuse = true
  await page.reload()
  await expect(page.locator('.status')).toHaveText("trace.moe's daily limit is reached. Try again tomorrow.")
  await expect(page.locator('.credit')).toHaveText('Scenes found by trace.moe')
  expect(asked).toHaveLength(2)
})

test('a keyboard retry keeps focus if the picture search is still busy', async ({ page }) => {
  const { asked } = await traceMoe(page, () => ({ status: 503, json: { error: 'Busy' } }))
  await page.goto(at('anime.localhost', `/search?scene=${FRAME_CODE}`))
  const retry = page.locator('.status').getByRole('button', { name: 'Retry' })
  await retry.press('Enter')
  await expect.poll(() => asked.length).toBe(2)
  await expect(retry).toBeFocused({ timeout: 5_000 })
  await expect(page.locator('.status')).toHaveAttribute('role', 'status')
})

test('a Movies scene link waits to request access until the matching picture is selected', async ({ page }) => {
  const { asked } = await traceMoe(page)
  const link = at('movies.localhost', `/search?scene=${FRAME_CODE}`)
  const prompts = () => page.evaluate(() => localStorage.getItem('stub.website-prompts'))
  await page.goto(link)
  await expect(page.locator('.status')).toHaveText('Select or paste the picture again to search SauceNAO.')
  expect(await prompts()).toBeNull()
  await page.locator('header input[type="file"]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: FRAME })
  await expect.poll(prompts).toContain('saucenao')
  await expect(page).toHaveURL(link)
  expect(asked).toEqual([])
})

test('movies.fkn.app offers scene search via SauceNAO and never asks trace.moe', async ({ page }) => {
  const { asked } = await traceMoe(page)
  await page.goto(at('movies.localhost', '/search'))
  await expect(page.locator('.text-field').getByRole('button', { name: 'Search by picture' })).toBeVisible()
  await page.locator('.text-field input[type="file"]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: FRAME })
  await expect(page).toHaveURL(sceneUrl)
  await expect(page.locator('.heading')).toHaveText('Scene search')
  await expect(page.locator('.credit')).toHaveText('Scenes found by SauceNAO')
  expect(asked).toEqual([])
  await page.reload()
  await expect(page.locator('.status')).toHaveText('Select or paste the picture again to search SauceNAO.')
  expect(asked).toEqual([])
})

// Playwright turns on Chromium's file chooser interception only when something listens for the event, and that
// command can land after the key press sent next to `waitForEvent`: the page opens its chooser, nothing hears it, and
// the wait times out (4 of 30 runs under load, 2026-11-02). Listening from the start leaves no such race.
test.beforeEach(({ page }) => { page.on('filechooser', () => {}) })

const barPicture = (page: Page) => page.locator('header').getByRole('button', { name: 'Search by picture' })
const barField = (page: Page) => page.locator('header').getByRole('textbox', { name: 'Search', exact: true })
// how far the focused button's ring reaches past the field's top, bottom, start and end
const ringPastField = (page: Page) => page.evaluate(() => {
  const button = document.querySelector<HTMLElement>('header .picture')!
  const style = getComputedStyle(button)
  const reach = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
  const ring = button.getBoundingClientRect()
  const field = document.querySelector('header form')!.getBoundingClientRect()
  return [field.top - (ring.top - reach), ring.bottom + reach - field.bottom, field.left - (ring.left - reach), ring.right + reach - field.right]
    .map(past => Math.max(0, past))
})

test('the header bar\'s picture button follows its field, opens the picker from the keyboard, and finds the picture\'s show', async ({ page }) => {
  const { asked } = await traceMoe(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(at('anime.localhost', '/settings'))
  await expect(barField(page)).toBeVisible()
  await barField(page).focus()
  await page.keyboard.press('Tab')
  await expect(barPicture(page)).toBeFocused()
  expect(await ringPastField(page), 'the focus ring inside the field').toEqual([0, 0, 0, 0])
  for (const key of ['Enter', 'Space']) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5_000 }), page.keyboard.press(key)])
    expect(chooser.isMultiple(), key).toBe(false)
    if (key === 'Space') await chooser.setFiles({ name: 'shot.png', mimeType: 'image/png', buffer: FRAME })
  }
  await expect(page).toHaveURL(sceneUrl)
  await expect(page.locator('.scene').first()).toContainText('Spec Rated')
  expect(asked.map(request => request.url())).toEqual([`https://api.trace.moe/search?vector=${FRAME_CODE}`])
  await page.goBack()
  await expect(page).toHaveURL(at('anime.localhost', '/settings'))
})

test('at 390 px the bar\'s picture button opens with its field, which stays open while a key or a click moves on to it', async ({ page }) => {
  await traceMoe(page)
  await page.setViewportSize({ width: 390, height: 844 })
  for (const how of ['Tab and Enter', 'a click']) {
    await page.goto(at('anime.localhost', '/settings'))
    await page.locator('header .search-toggle').click()
    await expect(barField(page), how).toBeFocused()
    if (how === 'Tab and Enter') {
      await page.keyboard.press('Tab')
      await expect(barPicture(page)).toBeFocused()
      await expect(barPicture(page), 'the field still open').toBeVisible()
      expect(await ringPastField(page), 'the focus ring inside the field').toEqual([0, 0, 0, 0])
    }
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser', { timeout: 5_000 }),
      how === 'a click' ? barPicture(page).click() : page.keyboard.press('Enter'),
    ])
    await chooser.setFiles({ name: 'shot.png', mimeType: 'image/png', buffer: FRAME })
    await expect(page, how).toHaveURL(sceneUrl)
    await expect(page.locator('.scene').first()).toContainText('Spec Rated')
  }
})

test('the bar\'s picture button is in the field on all four sites, at its end in either direction', async ({ page }) => {
  await traceMoe(page)
  for (const [language, rtl, label] of [['en', false, 'Search by picture'], ['ar', true, catalogues().ar!['Search by picture']!]] as const) {
    await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 844 })
      for (const host of ['anime.localhost', 'stub.localhost', 'movies.localhost', 'series.localhost']) {
        const where = `${language} on ${host} at ${width}`
        await page.goto(at(host, '/settings'))
        await expect(page.locator('html'), where).toHaveAttribute('lang', language)
        if (width < 480) {
          await expect(page.locator('header .picture'), `${where}: behind the toggle with its field`).toBeHidden()
          await page.locator('header .search-toggle').click()
        }
        await expect(page.locator('header .picture'), where).toHaveAttribute('aria-label', label)
        await expect(page.locator('header .picture'), where).toBeVisible()
        await expect(page.locator('header form > svg'), `${where}: no search glyph`).toHaveCount(0)
        const row = await page.evaluate(() => {
          const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
          const input = document.querySelector<HTMLInputElement>('header form input:not([type="file"])')!
          const style = getComputedStyle(input)
          const field = input.getBoundingClientRect()
          // where typed text can reach, along the line as it reads
          const text = { left: field.left + parseFloat(style.paddingLeft), right: field.right - parseFloat(style.paddingRight) }
          return { form: box('header form').toJSON(), button: box('header .picture').toJSON(), start: box('header .start').toJSON(), text }
        })
        const { form, button, start, text } = row
        expect(button.left >= form.left && button.right <= form.right && button.top >= form.top && button.bottom <= form.bottom, `${where}: inside the field`).toBe(true)
        expect(rtl ? button.right <= text.left + 0.5 : button.left >= text.right - 0.5, `${where}: at the field's end, clear of its text`).toBe(true)
        expect(form.left >= 0 && form.right <= width, `${where}: the field in view`).toBe(true)
        if (width >= 480) expect(rtl ? form.right <= start.left : start.right <= form.left, `${where}: clear of the wordmark`).toBe(true)
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${where}: no sideways scroll`).toBeLessThanOrEqual(width)
      }
    }
  }
})

test('a picture search takes over the field its words were typed in, picked with a click or pasted there', async ({ page }) => {
  await traceMoe(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  const pickWith = async (button: Locator) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5_000 }), button.click()])
    await chooser.setFiles({ name: 'shot.png', mimeType: 'image/png', buffer: FRAME })
  }
  await page.goto(at('anime.localhost', '/search'))
  for (const button of [page.locator('.text-field .picture'), barPicture(page)]) {
    expect(await button.evaluate(element => getComputedStyle(element).cursor), 'a pointer over either button').toBe('pointer')
  }
  await field(page).fill('spec')
  await expect(page).toHaveURL(/\/search\?q=spec$/)
  await pickWith(page.locator('.text-field .picture'))
  await expect(page).toHaveURL(sceneUrl)
  await expect.soft(field(page), 'the page\'s field').toHaveValue('')

  await page.goto(at('anime.localhost', '/settings'))
  await barField(page).fill('spec')
  await expect(page).toHaveURL(/\/search\?q=spec$/)
  await pickWith(barPicture(page))
  await expect(page).toHaveURL(sceneUrl)
  await expect.soft(barField(page), 'the bar').toHaveValue('')

  await page.goBack()
  await expect(field(page)).toHaveValue('spec')
  await field(page).focus()
  expect(await handOver(page, 'paste', FRAME, 'shot.png')).toEqual([true])
  await expect(page).toHaveURL(sceneUrl)
  await expect.soft(field(page), 'pasted in the page\'s field').toHaveValue('')
})

/**
 * Fills the browser's clipboard as a copy does: a picture with its markup beside it, as Chrome's and Firefox's Copy
 * Image hand it, and `text` as the text beside it, which Safari's Copy Image makes the picture's address and Excel the
 * words of its cells. Words alone when there is no `bytes`.
 */
const copy = (page: Page, bytes: Buffer | undefined, text?: string) =>
  page.evaluate(async ({ bytes, text }) => {
    const parts: Record<string, Blob> = {}
    if (bytes) {
      parts['image/png'] = new Blob([new Uint8Array(bytes)], { type: 'image/png' })
      parts['text/html'] = new Blob(['<img src="https://example.com/shot.png">'], { type: 'text/html' })
    }
    if (text !== undefined) parts['text/plain'] = new Blob([text], { type: 'text/plain' })
    await navigator.clipboard.write([new ClipboardItem(parts)])
  }, { bytes: bytes && [...bytes], text })

test('a picture pasted in the bar from the keyboard opens its scene search, its address beside it or not, and words stay the field\'s', async ({ page, context }) => {
  const { asked } = await traceMoe(page)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: at('anime.localhost', '') })
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    for (const [how, bytes, text] of [
      ['as Chrome and Firefox copy it', FRAME, undefined],
      ['as Safari copies it', FRAME, 'https://example.com/shot.png'],
      ['words beside a picture, as Excel copies them', FRAME, 'Spec Rated'],
      ['words alone', undefined, 'Spec Rated'],
    ] as const) {
      const where = `${how} at ${width}`
      await page.goto(at('anime.localhost', '/settings'))
      if (width < 480) await page.locator('header .search-toggle').click()
      await barField(page).focus()
      await copy(page, bytes, text)
      await page.keyboard.press('ControlOrMeta+V')
      if (text === 'Spec Rated') {
        await expect(page, where).toHaveURL(/\/search\?q=Spec(\+|%20)Rated$/)
        await expect(barField(page), where).toHaveValue('Spec Rated')
        continue
      }
      await expect(page, where).toHaveURL(sceneUrl)
      await expect(page.locator('.scene').first(), where).toContainText('Spec Rated')
      await expect(barField(page), where).toHaveValue('')
      await page.screenshot({ path: test.info().outputPath(`pasted-${width}-${text ? 'address' : 'picture'}.png`) })
    }
  }
  expect(asked, 'one ask per picture pasted').toHaveLength(4)
})
