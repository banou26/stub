import type { Frame, Page } from '@playwright/test'
import type { Knobs, Seen } from './widget-picks-harness'

import { chromium, expect, test } from '@playwright/test'
import { rmSync } from 'node:fs'

import { shelfLayout } from '../src/widget-picks/layout'
import { buildHarness, FIXTURE, frameOf, harnessOf, knobsOf, openWidget, savedUri, settle, wire } from './widget-picks-harness'

// Stub's picks widget on a Social page: the real entry (src/widget-picks) in its own
// cross origin isolated frame, Social's side of `social-widget@1` made by tests/widget-picks-host.ts after Social's
// own code, Stub’s catalogue answered from fixtures. See tests/widget-picks-harness.ts.

let dir = ''
let seen: Seen[] = []
let knobs: Knobs = knobsOf()

test.beforeAll(async () => {
  test.setTimeout(120_000)
  dir = await buildHarness()
})

test.afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

test.beforeEach(async ({ context }) => {
  seen = []
  knobs = knobsOf()
  await wire(context, dir, seen, knobs)
})

const COMPUTER = { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 }
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 }

const widget = (page: Page) => page.frameLocator('iframe')
const hosts = () => seen.reduce<Record<string, number>>((counts, { host, method }) => ({ ...counts, [`${method} ${host}`]: (counts[`${method} ${host}`] ?? 0) + 1 }), {})
const covers = () => seen.filter(({ host }) => host === 's4.anilist.co')
// the file each cover was asked at: small, medium or large
const files = () => covers().map(({ path }) => path.split('/').at(-2))
const searches = () => seen.filter(entry => entry.input?.search)
const details = () => seen.filter(entry => entry.input?.uri)
const select = async (page: Page, title: string) => {
  await widget(page).getByRole('button', { name: title, exact: true }).click()
  await widget(page).getByRole('button', { name: 'Add ' + title, exact: true }).click()
}

/** The frame's size, its document's, and how much of the widget is past either. */
const sizes = (page: Page) => frameOf(page).evaluate(() => {
  const root = document.querySelector<HTMLElement>('[data-state]')!
  return {
    inner: innerHeight,
    width: innerWidth,
    content: Math.ceil(root.getBoundingClientRect().height),
    sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    // what reaches past the frame's width, to say which when anything does
    past: [...document.querySelectorAll<HTMLElement>('body *')].filter(element => element.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5)
      .map(element => `${element.tagName.toLowerCase()}.${element.className} ${Math.round(element.getBoundingClientRect().right)}`).slice(0, 6),
    picks: [...document.querySelectorAll('[data-pick]')].filter(pick => pick.getBoundingClientRect().bottom <= innerHeight).length,
    extra: getComputedStyle(document.documentElement).getPropertyValue('--frame-extra'),
  }
})

/**
 * Every text, placeholder and control border of the widget below WCAG AA on the colours the browser computed: 4.5 to 1
 * for text (3 for large text), 3 for a control's border against what it stands on and for the focus ring.
 */
const lowContrast = (frame: Frame) => frame.evaluate(() => {
  const rgb = (colour: string) => (colour.match(/[\d.]+/g) ?? ['0', '0', '0', '0']).map(Number)
  const channel = (value: number) => {
    const c = value / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const luminance = ([r = 0, g = 0, b = 0]: number[]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
  const ratio = (a: number[], b: number[]) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
    return (hi + 0.05) / (lo + 0.05)
  }
  const behind = (element: Element | null): number[] => {
    for (let at = element; at; at = at.parentElement) {
      const colour = rgb(getComputedStyle(at).backgroundColor)
      if ((colour[3] ?? 1) > 0) return colour
    }
    return rgb(getComputedStyle(document.documentElement).backgroundColor)
  }
  const problems: string[] = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement
    if (!element || !node.textContent?.trim() || element.getClientRects().length === 0) continue
    const style = getComputedStyle(element)
    const size = Number.parseFloat(style.fontSize)
    const large = size >= 24 || (Number(style.fontWeight) >= 700 && size >= 18.66)
    const found = ratio(rgb(style.color), behind(element))
    if (found < (large ? 3 : 4.5)) problems.push(`text "${node.textContent.trim().slice(0, 24)}" ${found.toFixed(2)}`)
  }
  for (const input of document.querySelectorAll('input')) {
    const found = ratio(rgb(getComputedStyle(input, '::placeholder').color), behind(input))
    if (input.placeholder && found < 4.5) problems.push(`placeholder ${found.toFixed(2)}`)
  }
  for (const control of document.querySelectorAll<HTMLElement>('button:not(.quiet):not([aria-disabled="true"]), input')) {
    const style = getComputedStyle(control)
    const edge = control.classList.contains('primary') ? style.backgroundColor : style.borderTopColor
    const found = ratio(rgb(edge), behind(control.parentElement))
    if (found < 3) problems.push(`control ${control.getAttribute('aria-label') ?? control.textContent} ${found.toFixed(2)}`)
  }
  const ring = ratio(rgb(getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().replace(/^#(..)(..)(..)$/, (_, r: string, g: string, b: string) => `rgb(${[r, g, b].map(hex => Number.parseInt(hex, 16)).join(',')})`)), behind(document.body))
  if (ring < 3) problems.push(`focus ring ${ring.toFixed(2)}`)
  return problems
})

/** Every button and field of the widget smaller than 44 by 44 px. */
const smallControls = (frame: Frame) => frame.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, input, a')]
  .filter(control => control.getClientRects().length > 0)
  .map((control) => {
    const { width, height } = control.getBoundingClientRect()
    return { name: control.getAttribute('aria-label') ?? control.textContent?.trim(), width, height }
  })
  .filter(({ width, height }) => width < 44 || height < 44)
  .map(({ name, width, height }) => `${name} ${width}x${height}`))

/** What the frame keeps in every storage the browser gives its origin. */
const stored = (frame: Frame) => frame.evaluate(async () => {
  const opfs = await navigator.storage.getDirectory()
  const files: string[] = []
  for await (const name of (opfs as unknown as { keys: () => AsyncIterable<string> }).keys()) files.push(name)
  return {
    local: localStorage.length,
    session: sessionStorage.length,
    databases: (await indexedDB.databases()).length,
    caches: (await caches.keys()).length,
    cookie: document.cookie,
    files,
  }
})

test.describe('a visitor', () => {
  test.use(COMPUTER)

  for (const width of [648, 910]) {
    test(`sees 1, 3, 6 and 12 picks whole at ${width} px, laid out for the count, with no control and no search`, async ({ page }) => {
      for (const count of [1, 3, 6, 12]) {
        seen.length = 0
        const frame = await openWidget(page, { picks: count, width })
        const size = await sizes(page)
        const layout = shelfLayout(size.width, count)
        await expect(widget(page).locator('ul[data-kind]')).toHaveAttribute('data-kind', layout.kind)
        await expect(widget(page).locator('ul[data-kind]')).toHaveAttribute('data-columns', String(layout.columns))
        expect(size.picks, `${count} at ${width}`).toBe(count)
        expect(size.content, `${count} at ${width}`).toBeLessThanOrEqual(size.inner)
        expect(size.sideways, `${count} at ${width}`).toBe(0)
        await expect(widget(page).locator('button')).toHaveCount(0)
        await expect(widget(page).getByText(FIXTURE.picks[count - 1]![1], { exact: true })).toBeVisible()
        expect(covers().length, `${count} at ${width}`).toBe(count)
        expect(searches()).toHaveLength(0)
        expect(await lowContrast(frame)).toEqual([])
      }
    })
  }

  test('12 picks are 6 and 6 beside the Links rail, the frame under Social\'s 640 px', async ({ page }) => {
    await openWidget(page, { picks: 12, width: 648 })
    const tops = await frameOf(page).evaluate(() => [...document.querySelectorAll('[data-pick]')].map(pick => Math.round(pick.getBoundingClientRect().top)))
    expect(new Set(tops).size).toBe(2)
    expect(tops.filter(top => top === tops[0])).toHaveLength(6)
    expect((await harnessOf(page)).panel.height).toBeLessThanOrEqual(640)
  })

  test('larger text, with long catalogue titles, still shows every pick whole under Social\'s 640 px', async ({ page }) => {
    test.setTimeout(120_000)
    // Keep the longest labels in the catalogue, not the panel.
    const titles = ['The Misfit of Demon King Academy: History’s Strongest Demon King Reincarnates and Goes to School with His Descendants', '魔王学院の不適合者 ～史上最強の魔王の始祖、転生して子孫たちの学校へ通う～ 第二期']
    const cases: [number, number, Record<string, string | number>][] = [[648, 1, {}], [648, 3, {}], [242, 1, {}], [242, 12, {}], [242, 12, { place: 'editor', editing: 1 }], [312, 12, { place: 'editor', editing: 1 }]]
    for (const [width, count, more] of cases) {
      knobs.title = id => titles[id % 2]
      for (const text of ['150%', '200%']) {
        const name = `${count} at ${width} ${JSON.stringify(more)}, text ${text}`
        await openWidget(page, { ...more, width, picks: count })
        await frameOf(page).evaluate((size) => { document.documentElement.style.fontSize = size }, text)
        await settle(page)
        const size = await sizes(page)
        expect(size.picks, name).toBe(count)
        expect(size.content, name).toBeLessThanOrEqual(size.inner)
        expect(size.sideways, name).toBe(0)
      }
    }
  })

  test('a press on a pick asks Social to open the work\'s page in Stub, and saves nothing', async ({ page }) => {
    await openWidget(page, { picks: 3 })
    await widget(page).getByText('Attack on Titan').click()
    await expect.poll(async () => (await harnessOf(page)).opened).toEqual([`https://stub.fkn.app/title/${savedUri(16498)}`])
    const { calls, saves } = await harnessOf(page)
    expect(calls).toContain('open true')
    expect(saves).toBe(0)
  })

  test('loads the saved aggregate again on another visit, without changing Social data', async ({ page }) => {
    const data = JSON.stringify({ picks: [savedUri(154587), savedUri(16498)], v: 2 })
    await openWidget(page, { data })
    await expect(widget(page).locator('[data-pick]')).toHaveText(['Frieren: Beyond Journey’s End', 'Attack on Titan'])
    knobs.title = id => id === 154587 ? 'Updated title' : undefined
    await openWidget(page, { data })
    await expect(widget(page).locator('[data-pick]')).toHaveText(['Updated title', 'Attack on Titan'])
    expect(details().filter(one => one.input?.uri === savedUri(154587))).toHaveLength(2)
    expect((await harnessOf(page)).saves).toBe(0)
    expect(searches()).toHaveLength(0)
  })

  test('a title no enabled source answers stays on the shelf with its full link', async ({ page }) => {
    knobs.unavailable = true
    await openWidget(page, { picks: 1 })
    const link = widget(page).locator('[data-pick] a')
    await expect(link).toHaveAttribute('href', 'https://stub.fkn.app/title/' + savedUri(154587))
    await expect(link).toHaveText(savedUri(154587))
    expect((await harnessOf(page)).saves).toBe(0)
  })

  test('a cover that fails keeps its place and its title, and the others load', async ({ page }) => {
    knobs.coverFails = name => name.startsWith('bx16498-')
    await openWidget(page, { picks: 6 })
    const failed = widget(page).locator('[data-pick]').filter({ hasText: 'Attack on Titan' })
    await expect(failed.locator('[data-art]')).toHaveAttribute('data-art', 'missing')
    await expect(failed).toBeVisible()
    await expect(widget(page).locator('[data-art="cover"]')).toHaveCount(5)
    expect(await lowContrast(frameOf(page))).toEqual([])
  })

  test('where the page\'s rules refuse artwork, the picks keep their titles on plain tiles and still open', async ({ page }) => {
    await openWidget(page, { picks: 6, csp: 1 })
    await expect(widget(page).locator('[data-art="missing"]')).toHaveCount(6)
    expect(covers()).toHaveLength(0)
    await widget(page).getByText('Death Note').click()
    await expect.poll(async () => (await harnessOf(page)).opened).toEqual([`https://stub.fkn.app/title/${savedUri(1535)}`])
  })

  test('keys alone: one Tab reaches the first pick with the accent ring, Enter opens it', async ({ page }) => {
    await openWidget(page, { picks: 6 })
    await page.locator('h2').click()
    await page.keyboard.press('Tab')
    const focused = widget(page).locator('a:focus-visible')
    await expect(focused).toHaveText('Frieren: Beyond Journey’s End')
    expect(await focused.evaluate(link => [getComputedStyle(link).outlineStyle, getComputedStyle(link).outlineColor])).toEqual(['solid', 'rgb(140, 180, 216)'])
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await harnessOf(page)).opened).toEqual([`https://stub.fkn.app/title/${savedUri(154587)}`])
  })

  test('no pick yet is one line in a document of Social\'s 120 px, and no control', async ({ page }) => {
    await openWidget(page, {})
    await expect(widget(page).getByText('No picks yet.')).toBeVisible()
    await expect(widget(page).locator('button')).toHaveCount(0)
    // an older Social's frame draws its 1 px border inside the height it gives, so the widget asks 2 px more
    expect([(await sizes(page)).inner, (await harnessOf(page)).panel.height]).toEqual([120, 122])
  })

  test('a theme changed while shown is drawn at once', async ({ page }) => {
    await openWidget(page, { picks: 6, theme: 'steel' })
    const background = () => frameOf(page).evaluate(() => [getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.documentElement).colorScheme])
    expect(await background()).toEqual(['rgb(19, 22, 26)', 'dark'])
    await page.evaluate(() => (window as unknown as { harness: { setTheme: (theme: string, accent: string) => void } }).harness.setTheme('daylight', 'orange'))
    await expect.poll(background).toEqual(['rgb(236, 238, 242)', 'light'])
    expect(await lowContrast(frameOf(page))).toEqual([])
  })

  test('an older Social\'s 1 px border inside the frame\'s height is learned, and a newer Social\'s none', async ({ page }) => {
    await openWidget(page, { picks: 6 })
    let size = await sizes(page)
    expect([size.extra, size.inner, size.content, (await harnessOf(page)).panel.height]).toEqual(['2px', size.content, size.content, size.content + 2])
    await openWidget(page, { picks: 6, border: 0 })
    size = await sizes(page)
    expect([size.inner, (await harnessOf(page)).panel.height]).toEqual([size.content, size.content])
  })

  // the widget's own requests: the real file also loads FKN's API frame (https://fkn.app/api) for its connection to
  // Social, which tests/widget-picks-packages.ts stands in for here
  test('requests reach the page, the widget\'s file and one cover a pick, each in CORS mode with no cookie and no referrer', async ({ page }) => {
    await openWidget(page, { picks: 12 })
    expect(hosts()).toEqual({ 'GET social.test': 2, 'GET widget.test': 2, 'GET s4.anilist.co': 12, 'POST widget.test': 12 })
    const saved = ((await harnessOf(page)).panel.data as { picks: string[] }).picks
    expect(details()).toHaveLength(saved.length)
    expect(new Set(details().map(r => r.input!.uri))).toEqual(new Set(saved))
    for (const { headers } of covers()) {
      expect(headers.referer).toBeUndefined()
      expect(headers.cookie).toBeUndefined()
      expect(headers.origin).toBe('https://widget.test')
    }
  })

  test('foreign or old data shows what is sound and throws nothing', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    const data = { v: 1, look: 'ranked', picks: [[FIXTURE.picks[0]![0], FIXTURE.picks[0]![1], 'a note'], ['not a cover', 'X'], 42, [1535, 'Death Note']], extra: { a: [1, 2] } }
    await openWidget(page, { data: JSON.stringify(data) })
    await expect(widget(page).locator('[data-pick]')).toHaveText(['Frieren: Beyond Journey’s End', 'Death Note'])
    await expect(widget(page).locator('[data-pick]').nth(1).locator('[data-art]')).toHaveAttribute('data-art', 'cover')
    expect((await harnessOf(page)).saves).toBe(0)
    await page.evaluate(() => (window as unknown as { harness: { setData: (data: unknown) => void } }).harness.setData({ picks: 'garbage' } as never))
    await expect(widget(page).getByText('No picks yet.')).toBeVisible()
    expect(errors).toEqual([])
  })
})

// A screen's own scale, as a real 2x or 3x screen has it: Playwright's emulated scale stops at a frame of another site,
// whose pictures it leaves at 1x. So these launch a browser of their own, muted and kept off the network as the
// config's is, at a forced scale
const onScreen = async (scale: number, viewport: { width: number, height: number }, run: (page: Page) => Promise<void>) => {
  const browser = await chromium.launch({
    channel: 'chromium',
    args: ['--mute-audio', `--force-device-scale-factor=${scale}`, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE *.localhost, EXCLUDE 127.0.0.1'],
  })
  try {
    const context = await browser.newContext({ viewport, locale: 'en-US' })
    await wire(context, dir, seen, knobs)
    await run(await context.newPage())
  } finally {
    await browser.close()
  }
}

test('a 2x computer screen uses the cover URLs supplied by the catalogue', async () => {
  await onScreen(2, COMPUTER.viewport, async (page) => {
    for (const [count, width] of [[1, 648], [3, 648], [6, 648], [12, 648], [12, 910]] as const) {
      seen.length = 0
      await openWidget(page, { picks: count, width })
      expect(await frameOf(page).evaluate(() => devicePixelRatio)).toBe(2)
      expect(files(), `${count} at ${width}`).toEqual(Array(count).fill('medium'))
    }
  })
})

test('a 3x phone screen uses the supplied image without rewriting its path', async () => {
  await onScreen(3, PHONE.viewport, async (page) => {
    for (const [count, file] of [[12, 'medium'], [6, 'medium'], [1, 'medium']] as const) {
      seen.length = 0
      await openWidget(page, { picks: count, width: 312 })
      expect(await frameOf(page).evaluate(() => devicePixelRatio)).toBe(3)
      expect(files(), `${count}`).toEqual(Array(count).fill(file))
    }
  })
})

test.describe('a visitor on a phone', () => {
  test.use(PHONE)

  for (const width of [312, 242]) {
    test(`sees 1, 3, 6 and 12 picks whole at ${width} px, in 4 columns or 3 on the narrowest`, async ({ page }) => {
      for (const count of [1, 3, 6, 12]) {
        seen.length = 0
        const frame = await openWidget(page, { picks: count, width })
        const size = await sizes(page)
        const layout = shelfLayout(size.width, count)
        await expect(widget(page).locator('ul[data-kind]')).toHaveAttribute('data-columns', String(layout.columns))
        expect(size.picks, `${count} at ${width}`).toBe(count)
        expect(size.content, `${count} at ${width}`).toBeLessThanOrEqual(size.inner)
        expect(size.sideways, `${count} at ${width}`).toBe(0)
        expect(covers().length, `${count} at ${width}`).toBe(count)
        expect(await lowContrast(frame)).toEqual([])
      }
      expect(shelfLayout(width - 2, 12).columns).toBe(width === 242 ? 3 : 4)
    })
  }

  test('text at 200 percent still shows every pick whole, nothing cut sideways', async ({ page }) => {
    await openWidget(page, { picks: 12, width: 312 })
    await frameOf(page).evaluate(() => { document.documentElement.style.fontSize = '200%' })
    await settle(page)
    const size = await sizes(page)
    expect(size.picks).toBe(12)
    expect(size.content).toBeLessThanOrEqual(size.inner)
    expect(size.sideways).toBe(0)
  })
})

test.describe('the holder in Social\'s editor', () => {
  test.use(COMPUTER)

  test('with editing missing or false, as an older Social, draws no control at all', async ({ page }) => {
    const queries: Record<string, string | number>[] = [{ place: 'editor' }, { place: 'editor', editing: 0 }, { place: 'editor', picks: 6 }, { place: 'editor', editing: 0, picks: 6 }]
    for (const query of queries) {
      await openWidget(page, query)
      await expect(widget(page).locator('[data-state]')).toBeVisible()
      await expect(widget(page).locator('button')).toHaveCount(0)
      // a press finds out nothing: no save probes who views
      await widget(page).locator('[data-state]').click({ position: { x: 4, y: 4 } })
      await page.keyboard.press('Space')
      expect((await harnessOf(page)).saves, JSON.stringify(query)).toBe(0)
    }
  })

  test('picks, searches, adds, moves and removes, each change saved at once, and keeps nothing in the browser', async ({ page }) => {
    const frame = await openWidget(page, { place: 'editor', editing: 1, width: 1108 })
    await expect(widget(page).getByText('No picks yet.')).toBeVisible()
    await expect(widget(page).locator('[data-state="picking"]')).toBeVisible()
    const field = widget(page).getByRole('searchbox', { name: 'Search' })
    await expect(field).not.toBeFocused()
    await field.click()
    await expect(field).toBeFocused()
    await expect(field).toHaveAttribute('placeholder', 'Title or Stub link')
    expect((await harnessOf(page)).panel.height).toBeLessThan(260)
    expect((await sizes(page)).content).toBe((await sizes(page)).inner)

    // one character asks nothing, two ask once the typing has stopped for 350 ms
    await field.pressSequentially('f')
    await page.waitForTimeout(600)
    expect(searches()).toHaveLength(0)
    await field.pressSequentially('rieren', { delay: 40 })
    await expect(widget(page).locator('[data-found]')).toHaveCount(6)
    expect((await harnessOf(page)).panel.height).toBe(640)
    await expect.poll(() => searches().length).toBe(2)
    expect(searches().map(search => search.input)).toEqual(expect.arrayContaining([
      { search: 'frieren' }, { search: 'frieren', formats: ['MANGA', 'ONE_SHOT'] },
    ]))
    for (const search of searches()) {
      expect(search.headers['content-type']).toBe('application/json')
      expect(search.headers.referer).toBeUndefined()
      expect(search.headers.cookie).toBeUndefined()
    }

    const write = async (count: number) => expect.poll(async () => (await harnessOf(page)).writes.length).toBe(count)
    await select(page, 'Frieren: Beyond Journey’s End')
    await write(1)
    await expect(widget(page).locator('[data-found="ag:(shelf:154587)"] .acts')).toHaveText('Added')
    await expect(widget(page).getByRole('status')).toHaveText('Saved')
    await select(page, 'Sousou no Frieren 3rd Season')
    await write(2)
    await widget(page).getByRole('button', { name: 'Move Sousou no Frieren 3rd Season up' }).click()
    await write(3)
    await expect(widget(page).getByRole('button', { name: 'Move Sousou no Frieren 3rd Season up' })).toBeFocused()
    await widget(page).getByRole('button', { name: 'Remove Sousou no Frieren 3rd Season' }).click()
    await write(4)
    await expect(widget(page).getByRole('button', { name: 'Remove Frieren: Beyond Journey’s End' })).toBeFocused()
    expect(await smallControls(frame)).toEqual([])
    expect(await lowContrast(frame)).toEqual([])

    const { writes, saves } = await harnessOf(page)
    expect(writes).toEqual([
      { picks: [savedUri(154587)], v: 2 },
      { picks: [savedUri(154587), savedUri(209939)], v: 2 },
      { picks: [savedUri(209939), savedUri(154587)], v: 2 },
      { picks: [savedUri(154587)], v: 2 },
    ])
    expect(saves).toBe(4)

    await widget(page).getByRole('button', { name: 'Done' }).click()
    await expect(widget(page).locator('[data-pick]')).toHaveText(['Frieren: Beyond Journey’s End'])
    await expect(widget(page).getByRole('button', { name: 'Edit picks' })).toBeFocused()

    // emptied, the panel keeps no data
    await widget(page).getByRole('button', { name: 'Edit picks' }).click()
    await widget(page).getByRole('button', { name: 'Remove Frieren: Beyond Journey’s End' }).click()
    await write(5)
    expect((await harnessOf(page)).writes[4]).toBeNull()
    await expect(widget(page).getByRole('searchbox', { name: 'Search' })).toBeFocused()

    expect(await stored(frame)).toEqual({ local: 0, session: 0, databases: 0, caches: 0, cookie: '', files: [] })
    // The only metadata calls are Stub's two subscriptions.
    expect(Object.keys(hosts()).filter(key => !key.startsWith('OPTIONS ')).sort()).toEqual(['GET s4.anilist.co', 'GET social.test', 'GET widget.test', 'POST widget.test'])
  })

  test('only the selected search hit requests details and a cancelled answer never saves', async ({ page }) => {
    knobs.detailDelay = 1100
    await openWidget(page, { place: 'editor', editing: 1 })
    await widget(page).getByRole('searchbox').fill('frieren')
    await expect(widget(page).locator('[data-found]')).toHaveCount(6)
    expect(details()).toHaveLength(0)
    await widget(page).locator('[data-found="ag:(shelf:154587)"] button').click()
    await expect(widget(page).locator('[data-add]')).toHaveAttribute('aria-disabled', 'true')
    await expect.poll(() => details().length).toBe(1)
    await widget(page).getByRole('button', { name: 'Cancel' }).click()
    await select(page, 'Sousou no Frieren 3rd Season')
    await expect.poll(async () => (await harnessOf(page)).writes).toEqual([{ picks: [savedUri(209939)], v: 2 }])
    expect(details().map(one => one.input!.uri)).toContain('ag:(shelf:209939)')
  })

  test('pasting a Stub title opens details without sending the link to search or losing an existing pick', async ({ page }) => {
    const anime = savedUri(154587)
    await openWidget(page, { place: 'editor', editing: 1, data: JSON.stringify({ v: 2, picks: [anime] }) })
    await widget(page).getByRole('button', { name: 'Edit picks' }).click()
    const field = widget(page).getByRole('searchbox')
    await field.fill('https://stub.fkn.app/title/ag:(shelf:970003)/orbit?plugins=ignore')
    await widget(page).getByRole('button', { name: 'Add Orbit manga' }).click()
    await expect.poll(async () => (await harnessOf(page)).panel.data).toEqual({ v: 2, picks: [anime, savedUri(970003)] })
    await expect(field).toHaveValue('')
    expect(searches()).toHaveLength(0)
  })

  test('with 12 picks the 13th is Full and saves nothing', async ({ page }) => {
    await openWidget(page, { place: 'editor', editing: 1, picks: 12 })
    await widget(page).getByRole('button', { name: 'Edit picks' }).click()
    await widget(page).getByRole('searchbox', { name: 'Search' }).fill('frieren')
    await expect(widget(page).locator('[data-found]')).toHaveCount(6)
    await expect(widget(page).locator('[data-found="ag:(shelf:154587)"] .acts')).toHaveText('Added')
    await expect(widget(page).locator('[data-offer="full"]')).toHaveCount(5)
    // a press on a control drawn as unavailable, which Playwright would not make on its own
    await widget(page).locator('[data-offer="full"]').first().click({ force: true })
    await page.waitForTimeout(300)
    const { saves, writes, panel } = await harnessOf(page)
    expect([saves, writes.length]).toEqual([0, 0])
    expect((panel.data as { picks: unknown[] }).picks).toHaveLength(12)
    await expect(widget(page).locator('[data-row]')).toHaveCount(12)
  })

  test('a save that fails says so, and Try again saves it', async ({ page }) => {
    await openWidget(page, { place: 'editor', editing: 1, picks: 2 })
    await page.evaluate(() => { (window as unknown as { harness: { failSaves: boolean } }).harness.failSaves = true })
    await widget(page).getByRole('button', { name: 'Edit picks' }).click()
    await widget(page).getByRole('button', { name: 'Move Attack on Titan up' }).click()
    await expect(widget(page).getByRole('status')).toHaveText('Not saved.')
    await page.evaluate(() => { (window as unknown as { harness: { failSaves: boolean } }).harness.failSaves = false })
    await widget(page).getByRole('button', { name: 'Try again' }).click()
    await expect(widget(page).getByRole('status')).toHaveText('Saved')
    expect(((await harnessOf(page)).panel.data as { picks: string[] }).picks).toEqual([savedUri(16498), savedUri(154587)])
  })

  test('Done waits for the last save, tries a failed one again, and stays open while it fails', async ({ page }) => {
    type Knob = { harness: { failSaves: boolean, holdNextSave: boolean, releaseSave: () => void } }
    await openWidget(page, { place: 'editor', editing: 1, picks: 3 })
    await widget(page).getByRole('button', { name: 'Edit picks' }).click()
    const picking = widget(page).locator('[data-state="picking"]')

    await page.evaluate(() => { (window as unknown as Knob).harness.failSaves = true })
    await widget(page).getByRole('button', { name: 'Move Attack on Titan up' }).click()
    await expect(widget(page).getByRole('status')).toHaveText('Not saved.')
    await widget(page).getByRole('button', { name: 'Done' }).click()
    await expect.poll(async () => (await harnessOf(page)).saves).toBe(2)
    await expect(widget(page).getByRole('status')).toHaveText('Not saved.')
    await expect(picking).toBeVisible()

    await page.evaluate(() => { (window as unknown as Knob).harness.failSaves = false })
    await widget(page).getByRole('button', { name: 'Done' }).click()
    await expect(widget(page).locator('[data-pick]')).toHaveText(['Attack on Titan', 'Frieren: Beyond Journey’s End', 'Demon Slayer: Kimetsu no Yaiba'])
    expect((await harnessOf(page)).saves).toBe(3)

    // a save still running: Done closes once it holds, not before
    await page.evaluate(() => { (window as unknown as Knob).harness.holdNextSave = true })
    await widget(page).getByRole('button', { name: 'Edit picks' }).click()
    await widget(page).getByRole('button', { name: 'Remove Demon Slayer: Kimetsu no Yaiba' }).click()
    await widget(page).getByRole('button', { name: 'Done' }).click()
    await expect(widget(page).getByRole('status')).toHaveText('Saving...')
    await expect(picking).toBeVisible()
    await page.waitForFunction(() => typeof (window as unknown as Knob).harness.releaseSave === 'function')
    await page.evaluate(() => { (window as unknown as Knob).harness.releaseSave() })
    await expect(widget(page).locator('[data-pick]')).toHaveText(['Attack on Titan', 'Frieren: Beyond Journey’s End'])
    expect((await harnessOf(page)).saves).toBe(4)
  })

  for (const retry of [false, true]) {
    test(`Done waits for its ${retry ? 'retry' : 'save'} and leaves a later failed edit open`, async ({ page }) => {
      await openWidget(page, { place: 'editor', editing: 1, picks: 2 })
      const picker = widget(page)
      await picker.locator('[data-edit]').click()
      await page.evaluate(fail => {
        const { harness } = window as unknown as { harness: { failSaves: boolean, holdNextSave: boolean } }
        harness.failSaves = fail
        harness.holdNextSave = true
      }, retry)
      await picker.getByRole('button', { name: 'Move Attack on Titan up' }).click()
      if (retry) {
        await expect(picker.getByRole('status')).toHaveText('Not saved.')
        await page.evaluate(() => { (window as unknown as { harness: { failSaves: boolean } }).harness.failSaves = false })
      }
      await picker.locator('[data-done]').click()
      await expect.poll(async () => (await harnessOf(page)).saves).toBe(retry ? 2 : 1)
      await picker.locator('[data-remove]').first().click()
      await expect.poll(async () => (await harnessOf(page)).saves).toBe(retry ? 3 : 2)
      await page.evaluate(() => {
        const { harness } = window as unknown as { harness: { failSaves: boolean, releaseSave: () => void } }
        harness.failSaves = true
        harness.releaseSave()
      })
      await expect(picker.getByRole('status')).toHaveText('Not saved.')
      await expect(picker.locator('[data-row]')).toHaveCount(1)
      await page.evaluate(() => { (window as unknown as { harness: { failSaves: boolean } }).harness.failSaves = false })
      await picker.locator('[data-done]').click()
      await expect(picker.locator('[data-pick]')).toHaveCount(1)
      expect(((await harnessOf(page)).panel.data as { picks: string[] }).picks).toEqual([savedUri(154587)])
    })
  }

  test('unavailable reading sources do not hide video matches or turn a missing book into a confirmed miss', async ({ page }) => {
    knobs.booksUnavailable = true
    await openWidget(page, { place: 'editor', editing: 1 })
    const picker = widget(page)
    await picker.getByRole('searchbox').fill('orbit')
    await expect(picker.locator('[data-found] .title')).toHaveText(['Orbit film', 'Orbit series'])
    await expect(picker.getByRole('button', { name: 'Retry' })).toHaveCount(0)
    await picker.getByRole('searchbox').fill('Unlisted title')
    await expect(picker.getByRole('button', { name: 'Retry' })).toBeVisible()
    await expect(picker.getByText(/Nothing matches/)).toHaveCount(0)
  })

  test('a first cover refused for its missing CORS header gives way to the next, in the answers, the selection and both shelves', async ({ page }) => {
    knobs.covers = file => [`refused-${file}`, file]
    knobs.withoutCors = file => file.startsWith('refused-')
    // each cover drawn in `scope`: `second` once the one after the refused one decoded
    const drawn = (scope: string) => frameOf(page).evaluate(scope => [...document.querySelectorAll(`${scope} [data-art]`)].map((art) => {
      const image = art.querySelector('img')
      if (!image) return art.getAttribute('data-art')
      if (!image.complete || image.naturalWidth === 0) return 'loading'
      return new URL(image.src).pathname.split('/').at(-1)!.startsWith('refused-') ? 'first' : 'second'
    }), scope)
    await openWidget(page, { place: 'editor', editing: 1 })
    const picker = widget(page)
    await picker.getByRole('searchbox').fill('frieren')
    await expect(picker.locator('[data-found]')).toHaveCount(6)
    await expect.poll(() => drawn('[data-found]')).toEqual(Array(6).fill('second'))
    expect(covers().filter(({ path }) => path.includes('/refused-')).length, 'control: the first covers were asked').toBeGreaterThanOrEqual(6)

    await picker.getByRole('button', { name: 'Frieren: Beyond Journey’s End', exact: true }).click()
    await expect(picker.locator('[data-add]')).toHaveAttribute('aria-disabled', 'false')
    await expect.poll(() => drawn('[data-details]')).toEqual(['second'])
    await picker.getByRole('button', { name: 'Add Frieren: Beyond Journey’s End', exact: true }).click()
    await expect.poll(async () => (await harnessOf(page)).writes).toEqual([{ picks: [savedUri(154587)], v: 2 }])
    await expect.poll(() => drawn('[data-row]')).toEqual(['second'])
    await picker.getByRole('button', { name: 'Done' }).click()
    await expect.poll(() => drawn('[data-pick]')).toEqual(['second'])

    await openWidget(page, { data: JSON.stringify({ picks: [savedUri(154587)], v: 2 }) })
    await expect(picker.locator('[data-pick]')).toHaveText(['Frieren: Beyond Journey’s End'])
    await expect.poll(() => drawn('[data-pick]')).toEqual(['second'])
  })

  // Art gives a cover 15 s (COVER_WAIT_MS in src/widget-picks/shelf.tsx), so each step waits past it
  test('a first cover that never answers gives way to the next once its time is up, in the answers and on a visitor\'s shelf', async ({ page }) => {
    test.setTimeout(120_000)
    knobs.covers = file => [`silent-${file}`, file]
    knobs.neverAnswers = file => file.startsWith('silent-')
    const drawn = (scope: string) => frameOf(page).evaluate(scope => [...document.querySelectorAll(`${scope} [data-art]`)].map((art) => {
      const image = art.querySelector('img')
      if (!image) return art.getAttribute('data-art')
      if (!image.complete || image.naturalWidth === 0) return 'loading'
      return new URL(image.src).pathname.split('/').at(-1)!.startsWith('silent-') ? 'first' : 'second'
    }), scope)
    await openWidget(page, { place: 'editor', editing: 1 })
    const picker = widget(page)
    await picker.getByRole('searchbox').fill('frieren')
    await expect(picker.locator('[data-found]')).toHaveCount(6)
    expect(await drawn('[data-found]'), 'control: the first covers are still asked').toEqual(Array(6).fill('loading'))
    await expect.poll(() => drawn('[data-found]'), { timeout: 30_000 }).toEqual(Array(6).fill('second'))
    expect(covers().filter(({ path }) => path.includes('/silent-')).length, 'control: the first covers were asked').toBeGreaterThanOrEqual(6)

    await openWidget(page, { data: JSON.stringify({ picks: [savedUri(154587)], v: 2 }) })
    await expect(picker.locator('[data-pick]')).toHaveText(['Frieren: Beyond Journey’s End'])
    await expect.poll(() => drawn('[data-pick]'), { timeout: 30_000 }).toEqual(['second'])
  })

  test('a catalogue search that fails offers Retry', async ({ page }) => {
    knobs.searchFails = true
    await openWidget(page, { place: 'editor', editing: 1, picks: 1 })
    await widget(page).getByRole('button', { name: 'Edit picks' }).click()
    await widget(page).getByRole('searchbox', { name: 'Search' }).fill('misfit')
    await expect(widget(page).getByText('Search did not answer.')).toBeVisible()
    knobs.searchFails = false
    await widget(page).getByRole('button', { name: 'Retry' }).click()
    await expect(widget(page).locator('[data-found]')).toHaveCount(3)

  })

  test('keys alone: open the picker, search, add, move, clear, Done, each with the keyboard', async ({ page }) => {
    await openWidget(page, { place: 'editor', editing: 1, picks: 1 })
    await page.locator('h2').click()
    await page.keyboard.press('Tab')
    // Focus enters a cross-origin document. Confirm the first stop before sending the next key.
    await expect(widget(page).getByRole('link', { name: 'Frieren: Beyond Journey’s End' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(widget(page).getByRole('button', { name: 'Edit picks' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(widget(page).getByRole('searchbox', { name: 'Search' })).toBeFocused()
    await page.keyboard.type('misfit')
    await expect(widget(page).locator('[data-found]')).toHaveCount(3)
    await page.keyboard.press('Tab')
    await expect(widget(page).getByRole('button', { name: 'Clear search' })).toBeFocused()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await expect(widget(page).locator('[data-add]')).toHaveText('Add')
    await expect(widget(page).locator('[data-add]')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await harnessOf(page)).writes.length).toBe(1)
    await expect(widget(page).locator('[data-row]')).toHaveCount(2)
    // back to the first pick's Move down: past Clear search, the field, the second pick's three buttons and the first's Remove
    for (let step = 0; step < 7; step++) await page.keyboard.press('Shift+Tab')
    await expect(widget(page).getByRole('button', { name: 'Move Frieren: Beyond Journey’s End down' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await harnessOf(page)).writes.length).toBe(2)
    await expect(widget(page).getByRole('button', { name: 'Move Frieren: Beyond Journey’s End down' })).toBeFocused()
    await expect(widget(page).locator('[data-row]').last()).toContainText('Frieren')
    await widget(page).getByRole('searchbox', { name: 'Search' }).focus()
    await page.keyboard.press('Escape')
    await expect(widget(page).getByRole('searchbox', { name: 'Search' })).toHaveValue('')
    await expect(widget(page).locator('[data-found], [data-clear]')).toHaveCount(0)
    await page.keyboard.press('Tab')
    await expect(widget(page).getByRole('button', { name: 'Done' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(widget(page).getByRole('button', { name: 'Edit picks' })).toBeFocused()
    await expect(widget(page).locator('[data-pick]')).toHaveCount(2)
  })

  test('keys alone: Retry and Try again, gone once they worked, hand the focus on', async ({ page }) => {
    knobs.searchFails = true
    await openWidget(page, { place: 'editor', editing: 1, picks: 2 })
    await widget(page).getByRole('button', { name: 'Edit picks' }).focus()
    await page.keyboard.press('Enter')
    const field = widget(page).getByRole('searchbox', { name: 'Search' })
    await expect(field).toBeFocused()
    await page.keyboard.type('misfit')
    await expect(widget(page).getByText('Search did not answer.')).toBeVisible()
    knobs.searchFails = false
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await expect(widget(page).getByRole('button', { name: 'Retry' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(widget(page).locator('[data-found]')).toHaveCount(3)
    await expect(field).toBeFocused()

    await page.evaluate(() => { (window as unknown as { harness: { failSaves: boolean } }).harness.failSaves = true })
    await widget(page).getByRole('button', { name: 'Move Attack on Titan up' }).focus()
    await page.keyboard.press('Enter')
    await expect(widget(page).getByRole('status')).toHaveText('Not saved.')
    await page.evaluate(() => { (window as unknown as { harness: { failSaves: boolean } }).harness.failSaves = false })
    await widget(page).getByRole('button', { name: 'Try again' }).focus()
    await page.keyboard.press('Enter')
    await expect(widget(page).getByRole('status')).toHaveText('Saved')
    await expect(widget(page).getByRole('button', { name: 'Done' })).toBeFocused()
  })
})

test.describe('the holder on a phone', () => {
  test.use(PHONE)

  test('the picker retires an unrated hit if its details are marked adult', async ({ page }) => {
    await openWidget(page, { place: 'editor', editing: 1, width: 312 })
    const panel = widget(page)
    await panel.getByRole('searchbox').fill('late')
    await panel.getByRole('button', { name: 'Unrated', exact: true }).click()
    await expect(panel.locator('.found .line')).toBeVisible()
    await expect(panel.getByText('Orbit marked')).toHaveCount(0)
    await expect(panel.locator('[data-add], [data-found]')).toHaveCount(0)
  })

  test('a new panel offers search immediately and saves a mixed shelf using the detail addresses', async ({ page }) => {
    await openWidget(page, { place: 'editor', editing: 1, width: 312 })
    const panel = widget(page)
    const field = panel.getByRole('searchbox')
    await expect(field).toBeVisible()
    await expect(field).not.toBeFocused()
    expect((await harnessOf(page)).panel.height).toBeLessThan(260)
    await field.fill('orbit')
    await expect(panel.locator('[data-found]')).toHaveCount(5)
    await expect(panel.getByText('Orbit marked')).toHaveCount(0)
    const titles = ['Orbit film', 'Orbit manga', 'Orbit webtoon', 'Orbit special', 'Orbit series']
    const ids = [970001, 970003, 970004, 970005, 970002]
    const kinds = ['Movie', 'Manga', 'Webtoon', 'One Shot', 'TV']
    for (const [index, title] of titles.entries()) {
      await expect(panel.getByRole('button', { name: title, exact: true }).locator('.facts')).toHaveText(`2023 · ${kinds[index]}`)
      await select(page, title)
    }
    await panel.getByRole('button', { name: 'Done' }).click()
    const data = { picks: ids.map(savedUri), v: 2 }
    await expect.poll(async () => (await harnessOf(page)).panel.data).toEqual(data)
    await openWidget(page, { width: 312, data: JSON.stringify(data) })
    await expect(panel.locator('[data-pick] .title')).toHaveText(titles)
    await expect(panel.getByRole('searchbox')).toHaveCount(0)
    await panel.getByRole('link', { name: 'Orbit webtoon' }).click()
    await expect.poll(async () => (await harnessOf(page)).opened).toEqual(['https://stub.fkn.app/title/' + savedUri(970004)])
  })

  test('the picker switches between the picks and the answers, every control 44 px, nothing cut sideways at 200 percent', async ({ page }) => {
    const frame = await openWidget(page, { place: 'editor', editing: 1, picks: 4, width: 300 })
    await widget(page).getByRole('button', { name: 'Edit picks' }).click()
    await expect(widget(page).locator('[data-row]').first()).toBeVisible()
    await widget(page).getByRole('searchbox', { name: 'Search' }).fill('frieren')
    await expect(widget(page).locator('[data-found]')).toHaveCount(6)
    await expect(widget(page).locator('[data-row]').first()).toBeHidden()
    expect(await smallControls(frame)).toEqual([])
    await frame.evaluate(() => { document.documentElement.style.fontSize = '200%' })
    await page.waitForTimeout(300)
    const size = await sizes(page)
    expect([size.sideways, size.past]).toEqual([0, []])
    expect(await smallControls(frame)).toEqual([])
  })
})

test.describe('right to left', () => {
  test.use({ ...COMPUTER, locale: 'ar' })

  test('the widget speaks Arabic, mirrors, and keeps a Latin title beside its cover', async ({ page }) => {
    await openWidget(page, { place: 'editor', editing: 1, picks: 6 })
    expect(await frameOf(page).evaluate(() => [document.documentElement.lang, document.documentElement.dir])).toEqual(['ar', 'rtl'])
    await expect(widget(page).locator('[data-edit]')).toHaveText('تعديل الاختيارات')
    const [first, second] = await frameOf(page).evaluate(() => [...document.querySelectorAll('[data-pick]')].slice(0, 2).map(pick => pick.getBoundingClientRect().x))
    expect(first!).toBeGreaterThan(second!)
    // the title's text ends at its tile's right edge, the page's start
    const gap = await frameOf(page).evaluate(() => {
      const title = document.querySelector('[data-pick] .title')!
      const range = document.createRange()
      range.selectNodeContents(title)
      return Math.abs(title.getBoundingClientRect().right - range.getBoundingClientRect().right)
    })
    expect(gap).toBeLessThan(2)
    await widget(page).locator('[data-edit]').click()
    await widget(page).getByRole('searchbox').fill('frieren')
    await expect(widget(page).locator('[data-found]')).toHaveCount(6)
    await widget(page).locator('[data-found="ag:(shelf:209939)"] button').click()
    await expect(widget(page).locator('[data-add]')).toHaveAttribute('aria-label', 'إضافة \u2068Sousou no Frieren 3rd Season\u2069')
    expect(await lowContrast(frameOf(page))).toEqual([])
  })
})

test.describe('every page theme', () => {
  test.use(COMPUTER)

  test('reads at WCAG AA in the picker with answers, with the theme\'s accent and another, told by an older Social and a newer', async ({ page }) => {
    test.setTimeout(120_000)
    for (const theme of ['steel', 'midnight', 'forest', 'crimson', 'slate', 'daylight']) {
      for (const [accent, colors] of [['', ''], ['orange', 'new'], ['grey', '']]) {
        const frame = await openWidget(page, { place: 'editor', editing: 1, picks: 3, theme, accent: accent!, colors: colors! })
        await widget(page).getByRole('button', { name: 'Edit picks' }).click()
        await widget(page).getByRole('searchbox', { name: 'Search' }).fill('frieren')
        await expect(widget(page).locator('[data-found]')).toHaveCount(6)
        expect(await lowContrast(frame), `${theme} ${accent} ${colors}`).toEqual([])
      }
    }
  })

  test('draws no motion, with reduced motion asked or not', async ({ page }) => {
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      await page.emulateMedia({ reducedMotion })
      const frame = await openWidget(page, { place: 'editor', editing: 1, picks: 6 })
      await widget(page).getByRole('button', { name: 'Edit picks' }).hover()
      expect(await frame.evaluate(() => [document.getAnimations().length, ...new Set([...document.querySelectorAll('*')].map(element => getComputedStyle(element).transitionDuration))])).toEqual([0, '0s'])
    }
  })
})
