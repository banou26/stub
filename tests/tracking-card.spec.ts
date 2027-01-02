import type { Page } from '@playwright/test'

import { expect, firefox, test } from '@playwright/test'
import preact from '@preact/preset-vite'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite-plus'

import { catalogues, english, englishIn, LANGUAGE_KEY, offerEveryLanguage, PSEUDO } from './languages'
import { drawMontserrat } from './montserrat'

// Where a tracker's card and its score menu land, and what a pointer or a finger does on a chip, need
// layout and real event bubbling, which linkedom has neither of. So this builds tests/tracking-card.tsx
// with the app's JSX setup and drives the real row, including the app's global sizing and hidden
// rules (src/index.tsx). Without border-box, the card's padding can extend beyond the screen.

const ROOT = join(import.meta.dirname, '..')
const ORIGIN = 'http://tracking.test'
const PAGE = '<!doctype html><html style="font-size: 62.5%"><meta name="viewport" content="width=device-width, initial-scale=1"><style>*, *::before, *::after { box-sizing: border-box; } .hidden { display: none !important; }</style><body style="margin: 0; background: #000; color: #fff; font-family: sans-serif"><script type="module" src="/page.js"></script>'

let dir: string

test.beforeAll(async () => {
  test.setTimeout(120_000)
  dir = mkdtempSync(join(tmpdir(), 'stub-tracking-card-'))
  await build({
    configFile: false,
    root: ROOT,
    publicDir: false,
    logLevel: 'error',
    plugins: [offerEveryLanguage(), preact({ jsxImportSource: '@emotion/react' })],
    build: { outDir: dir, rollupOptions: { input: join(ROOT, 'tests/tracking-card.tsx'), output: { entryFileNames: 'page.js' } } },
  })
})

test.afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => route.abort())
  await page.route(`${ORIGIN}/**`, route => {
    const { pathname } = new URL(route.request().url())
    return pathname === '/'
      ? route.fulfill({ contentType: 'text/html', body: PAGE })
      : route.fulfill({ path: join(dir, pathname) })
  })
})

const open = async (page: Page, top = 100, clip?: number) => {
  await page.goto(`${ORIGIN}/?top=${top}${clip ? `&clip=${clip}` : ''}`)
  await expect(page.locator('[data-chip="stub"]')).toBeVisible()
}
const card = (page: Page, id: string) => page.locator(`[data-card="${id}"]`)
const logo = (page: Page, id: string) => page.locator(`[data-chip="${id}"] .logo-button`)
const centre = async (page: Page, selector: string) => {
  const box = (await page.locator(selector).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
const writes = (page: Page) => page.evaluate(() => (window as unknown as { writes: unknown[] }).writes)
// whether a pointer there lands on the card, which a card clipped or drawn under another one does not
const reaches = (page: Page, id: string, at: { x: number, y: number }) =>
  page.evaluate(({ id, x, y }) => Boolean(document.elementFromPoint(x, y)?.closest(`[data-card="${id}"]`)), { id, ...at })

// 450 and 700 px leave room beside the controls for one chip and not for three
test('on a phone or a tablet, the row is as tall before the trackers have answered as once they have', async ({ page }) => {
  const height = async (query: string) => {
    await page.goto(`${ORIGIN}/?top=0${query}`)
    const row = page.locator('.tracking-compact')
    await expect(row).toBeVisible()
    return (await row.boundingBox())!.height
  }
  for (const width of [450, 700]) {
    await page.setViewportSize({ width, height: 844 })
    const answered = await height('')
    await expect(page.locator('[data-chip="stub"]'), 'the control: the chips are drawn').toBeVisible()
    expect(await height('&waiting'), `${width} px`).toBe(answered)
  }
})

test('a card opens on hover and stays open while the pointer crosses into it', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await open(page)
  const from = await centre(page, '[data-chip="stub"] .logo-button')
  await page.mouse.move(from.x, from.y)
  await expect(card(page, 'stub')).toBeVisible()
  // Straight down over the gap under the chip, where floating-ui's safePolygon keeps the card open
  // however slow the pointer is. Beside the chip it closes the card unless the pointer moves again
  // within 40 ms, and a loaded machine spaces a mouse.move's steps wider than that.
  const chip = (await page.locator('[data-chip="stub"]').boundingBox())!
  const shown = (await card(page, 'stub').boundingBox())!
  const to = await centre(page, '[data-card="stub"]')
  expect(await reaches(page, 'stub', { x: from.x, y: to.y }), 'the card runs under the logo').toBe(true)
  await page.mouse.move(from.x, (chip.y + chip.height + shown.y) / 2, { steps: 2 })
  await expect(card(page, 'stub'), 'over the gap').toBeVisible()
  await page.mouse.move(from.x, to.y, { steps: 2 })
  await page.mouse.move(to.x, to.y, { steps: 5 })
  await expect(card(page, 'stub')).toBeVisible()
  await expect.poll(() => card(page, 'stub').evaluate(element => element.matches(':hover')), 'the pointer rests on it').toBe(true)
  await page.mouse.move(5, 5, { steps: 5 })
  await expect(card(page, 'stub'), 'the control: a pointer leaving closes it').toBeHidden()
})

test('typing in a card while the pointer rests on another chip keeps the card and the whole number', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await open(page)
  await logo(page, 'stub').hover()
  const input = card(page, 'stub').locator('input[type="number"]')
  await input.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('1')
  // up out of the card, which sits under the other chips, and onto MyAnimeList's
  const over = await centre(page, '[data-chip="mal"] .logo-button')
  await page.mouse.move(over.x, over.y, { steps: 4 })
  await expect(input).toBeFocused()
  // the 2 has to land within the second after the 1 that the card waits before saving a typed number
  await page.keyboard.type('2')
  await expect.poll(() => writes(page), { timeout: 3000 }).toEqual([[['stub'], { status: 'WATCHING', progress: 12 }]])
  // that second also took MyAnimeList's card well past its 100 ms open delay
  await expect(card(page, 'mal')).toBeHidden()
})

test('with a mouse, a press anywhere on a chip but its logo checks or unchecks it', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await open(page)
  const check = page.locator('input[name="compact-target-stub"]')
  const chip = (await page.locator('[data-chip="stub"]').boundingBox())!
  const ring = (await page.locator('[data-chip="stub"] label').boundingBox())!
  await page.mouse.click(chip.x + chip.width - 2, chip.y + chip.height / 2)
  await expect(check, 'its right padding').not.toBeChecked()
  await page.mouse.click(ring.x + ring.width / 2, chip.y + chip.height - 2)
  await expect(check, 'under the ring').toBeChecked()
  const logoBox = (await logo(page, 'stub').boundingBox())!
  await page.mouse.click(logoBox.x + logoBox.width + 2, chip.y + chip.height / 2)
  await expect(check, 'the gap after the logo').not.toBeChecked()
})

test('a card running past a box that clips, as the modal does, can still be pointed at', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await open(page, 100, 120)
  await logo(page, 'anilist').click()
  const shown = (await card(page, 'anilist').boundingBox())!
  expect(shown.y + shown.height, 'runs past the box').toBeGreaterThan(100 + 120)
  expect(await reaches(page, 'anilist', { x: shown.x + shown.width / 2, y: shown.y + shown.height - 4 })).toBe(true)
})

test("after a press inside one card, hovering another chip keeps it, and a press on that chip's logo shows that card alone", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await open(page)
  await logo(page, 'stub').hover()
  await card(page, 'stub').locator('.more').click()
  await logo(page, 'mal').hover()
  await page.waitForTimeout(300)
  await expect(card(page, 'stub')).toBeVisible()
  await expect(card(page, 'mal')).toBeHidden()
  await logo(page, 'mal').click()
  await expect(card(page, 'mal')).toBeVisible()
  await expect(card(page, 'stub')).toBeHidden()
  const shown = (await card(page, 'mal').boundingBox())!
  expect(await reaches(page, 'mal', { x: shown.x + shown.width / 2, y: shown.y + 8 })).toBe(true)
})

test('near the bottom edge a card flips over its chip, and its score menu stays on screen', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 760 })
  await open(page, 700)
  await logo(page, 'anilist').click()
  const chip = (await page.locator('[data-chip="anilist"]').boundingBox())!
  const shown = (await card(page, 'anilist').boundingBox())!
  expect(shown.y + shown.height, 'above its chip').toBeLessThanOrEqual(chip.y)
  expect(shown.y).toBeGreaterThanOrEqual(0)
  await card(page, 'anilist').locator('.star').click()
  const menu = (await card(page, 'anilist').getByRole('dialog', { name: 'Score' }).boundingBox())!
  expect(menu.y).toBeGreaterThanOrEqual(0)
  expect(menu.y + menu.height).toBeLessThanOrEqual(760)
})

test("with room below, the row's score menu opens under the star", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 760 })
  await open(page)
  const star = (await page.locator('.row > .edit .star').boundingBox())!
  await page.locator('.row > .edit .star').click()
  const menu = (await page.locator('.row > .edit').getByRole('dialog', { name: 'Score' }).boundingBox())!
  expect(menu.y).toBeGreaterThanOrEqual(star.y + star.height)
})

test('right to left, the score menu\'s arrows step along the row as it reads', async ({ page }) => {
  await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, 'ar'])
  await page.setViewportSize({ width: 1400, height: 760 })
  await open(page)
  await page.locator('.row > .edit .star').click()
  const options = page.locator('.row > .edit .menu button')
  await options.first().focus()
  await page.keyboard.press('ArrowLeft')
  await expect(options.nth(1), 'left is onward, the row running that way').toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(options.first()).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(options.nth(1), 'down does not change').toBeFocused()
})

test("Crunchyroll's chip is a check, its card offers the episodes, 5 stars with no No score and Plan to watch alone, and the row's + reaches it", async ({ page }) => {
  await page.goto(`${ORIGIN}/?top=100&cr`)
  const chip = page.locator('[data-chip="cr"]')
  await expect(chip.locator('input[type="checkbox"]')).toBeChecked()
  await expect(page.locator('[data-differs="PROGRESS"]')).toHaveAttribute('title', 'AniList 3, Crunchyroll 4')

  await chip.hover()
  const own = card(page, 'cr')
  await expect(own.locator('input[type="number"]')).toHaveValue('4')
  await expect(own.locator('select option')).toHaveText(['Add to list', 'Plan to watch'])
  await own.locator('.star').click()
  await expect(own.getByRole('dialog', { name: 'Score' }).locator('.grid button')).toHaveCount(5)
  await expect(own.getByRole('dialog', { name: 'Score' }).getByRole('button', { name: 'No score' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.mouse.move(0, 0)
  await page.locator('.row > .edit .more').click()
  await expect.poll(() => writes(page)).toHaveLength(3)
  const sent = (await writes(page) as [string[], unknown][]).map(([targets, fields]) => [targets[0]!, fields] as const)
  expect(sent.sort(([a], [b]) => a.localeCompare(b))).toEqual([
    ['anilist', { progress: 5 }],
    ['cr', { progress: 5 }],
    ['stub', { status: 'WATCHING', progress: 5, score: 70 }],
  ])
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test("with Crunchyroll's chip too, every chip and its card stay on screen", async ({ page }) => {
    await page.goto(`${ORIGIN}/?top=100&cr`)
    for (const id of ['anilist', 'mal', 'stub', 'cr']) {
      const shown = (await page.locator(`[data-chip="${id}"]`).boundingBox())!
      expect(shown.x + shown.width, id).toBeLessThanOrEqual(390 - 16)
    }
    await logo(page, 'cr').tap()
    const shown = (await card(page, 'cr').boundingBox())!
    expect(shown.x).toBeGreaterThanOrEqual(0)
    expect(shown.x + shown.width).toBeLessThanOrEqual(390)
  })

  test("every card stays on screen, and the row keeps to one line with Remove from list offered, which never widens the menu", async ({ page }) => {
    await open(page)
    await expect(page.locator('.row > .edit select option', { hasText: 'Remove from list' })).toHaveCount(1)
    const boxes = await page.locator('.row > .edit > *').evaluateAll(elements => elements.map(element => {
      const { top, bottom } = element.getBoundingClientRect()
      return { top, bottom }
    }))
    // on one line, every control overlaps every other one vertically
    expect(Math.max(...boxes.map(box => box.top))).toBeLessThan(Math.min(...boxes.map(box => box.bottom)))
    for (const id of ['anilist', 'mal', 'stub']) {
      await logo(page, id).tap()
      const shown = (await card(page, id).boundingBox())!
      expect(shown.x, id).toBeGreaterThanOrEqual(0)
      expect(shown.x + shown.width, id).toBeLessThanOrEqual(390)
      if (id === 'stub') {
        // stub lists nothing, so its menu is the row's without Remove from list, which never widens it
        const [row, own] = await Promise.all([page.locator('.row > .edit select'), card(page, id).locator('select')].map(async select => (await select.boundingBox())!.width))
        expect(row).toBe(own)
      }
      await page.touchscreen.tap(195, 20)
      await expect(card(page, id), 'a tap outside closes it').toBeHidden()
    }
  })

  test('a tap on the check toggles it and opens no card, and a tap on the logo opens it', async ({ page }) => {
    await open(page)
    const check = page.locator('input[name="compact-target-stub"]')
    await expect(check).toBeChecked()
    await page.locator('[data-chip="stub"] label').tap()
    await expect(check).not.toBeChecked()
    await page.waitForTimeout(300)
    await expect(card(page, 'stub')).toBeHidden()
    await logo(page, 'stub').tap()
    await expect(card(page, 'stub')).toBeVisible()
    await expect(check).not.toBeChecked()
  })
})

test("in the media modal, each chip's check and the row's announcements reach the keyboard and a screen reader", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto(`${ORIGIN}/?modal`)
  const check = page.getByRole('checkbox', { name: 'Save to Stub' })
  await expect(check).toHaveCount(1)
  await logo(page, 'stub').focus()
  await page.keyboard.press('Tab')
  await expect(check).toBeFocused()
  await page.keyboard.press('Space')
  await expect(check).not.toBeChecked()
  await page.keyboard.press('Space')
  await expect(check).toBeChecked()
  await page.locator('.row > .edit select').selectOption('PLANNING')
  await expect(page.getByRole('status')).toHaveText(/^Saved to (AniList|Stub)$/)
  const dismissed = () => page.evaluate(() => (window as unknown as { dismissed: boolean }).dismissed)
  await page.locator('[data-chip="stub"] > label').click()
  expect(await dismissed(), 'a press inside keeps the modal').toBe(false)
  await page.mouse.click(700, 880)
  expect(await dismissed(), 'a press on the backdrop closes it').toBe(true)
})

test('Escape inside a card closes it and hands focus back to its logo', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await open(page)
  await page.locator('.row .expand').focus()
  for (let step = 0; step < 20 && !await logo(page, 'stub').evaluate(element => element === document.activeElement); step++) {
    await page.keyboard.press('Tab')
  }
  await expect(card(page, 'stub'), 'opened by the keyboard').toBeVisible()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  expect(await card(page, 'stub').evaluate(element => element.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(card(page, 'stub')).toBeHidden()
  await expect(logo(page, 'stub')).toBeFocused()
  await page.waitForTimeout(300)
  await expect(card(page, 'stub'), 'and it stays closed').toBeHidden()
})

// HOR-1018: the trackers fold into a grid two tiles high before the controls, which end the row where the chips used to
const folded = async (page: Page) => {
  const [row, tiles, toggle, star, controls] = await Promise.all(
    ['.tracking-compact', '.tiles', '.expand', '.row > .edit .star', '.row > .edit'].map(selector => page.locator(selector).boundingBox()),
  )
  const tops = await page.locator('[data-tile]').evaluateAll(tiles => tiles.map(tile => Math.round(tile.getBoundingClientRect().top)))
  return { row: row!, tiles: tiles!, toggle: toggle!, star: star!, controls: controls!, rows: new Set(tops).size, count: tops.length }
}
const expectFolded = async (page: Page, where: string) => {
  const { row, tiles, toggle, star, controls, rows, count } = await folded(page)
  expect(count, `${where}: a tile a tracker`).toBe(3)
  expect(rows, `${where}: two tiles high`).toBe(2)
  expect(tiles.height, `${where}: no taller than the controls`).toBeLessThanOrEqual(controls.height)
  expect(Math.abs(toggle.y - star.y), `${where}: on the controls' line`).toBeLessThan(4)
  expect(toggle.x + toggle.width, `${where}: before them`).toBeLessThanOrEqual(star.x)
  expect(Math.abs(controls.x + controls.width - (row.x + row.width)), `${where}: the controls end the row`).toBeLessThan(1)
}

test('folded, the trackers are tiles two high before the controls, and their button expands them into chips and back', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto(`${ORIGIN}/?tiles`)
  const toggle = page.getByRole('button', { name: /^AniList: connected\s*MyAnimeList: signed out\s*Stub: connected$/ })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expectFolded(page, 'folded')
  await expect(page.locator('[data-chip]')).toHaveCount(0)

  await toggle.focus()
  await page.keyboard.press('Enter')
  const expanded = page.getByRole('button', { name: 'Trackers', exact: true })
  await expect(expanded).toHaveAttribute('aria-expanded', 'true')
  await expect(expanded, 'focus stays on it').toBeFocused()
  await expect(page.locator('[data-chip]')).toHaveCount(3)
  await expect(page.locator('[data-tile]')).toHaveCount(0)
  const [row, chips, controls] = await Promise.all(['.tracking-compact', '.platforms', '.row > .edit'].map(selector => page.locator(selector).boundingBox()))
  expect(chips!.x + chips!.width, 'the chips before the controls').toBeLessThanOrEqual(controls!.x)
  expect(Math.abs(controls!.x + controls!.width - (row!.x + row!.width)), 'which still end the row').toBeLessThan(1)

  await page.keyboard.press('Enter')
  await expect(page.locator('[data-tile]')).toHaveCount(3)
  await expect(page.locator('[data-chip]')).toHaveCount(0)
})

// 430 px leaves room beside the controls for the one loading tile and not for three tiles
const expectOwnLine = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 844 })
  const height = async (query: string) => {
    await page.goto(`${ORIGIN}/?top=0&tiles${query}`)
    const row = page.locator('.tracking-compact')
    await expect(row.locator('.tile').first()).toBeVisible()
    return (await row.boundingBox())!.height
  }
  const answered = await height('')
  const { row, toggle, tiles, controls, rows } = await folded(page)
  expect(rows, `${width} px`).toBe(2)
  expect(tiles.y + tiles.height, `${width} px: over the controls`).toBeLessThanOrEqual(controls.y)
  expect([toggle.x, controls.x].map(left => Math.round(left - row.x)), `${width} px: both from the left edge`).toEqual([0, 0])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  expect(await height('&waiting'), `${width} px: as tall before they answer`).toBe(answered)
  await expect(page.getByRole('img', { name: 'Trackers loading' }), 'the control: before they have answered').toHaveCount(1)
}
// on a tablet the tiles fit beside the controls, so the row is one line
const expectBeside = async (page: Page, where: string) => {
  await page.setViewportSize({ width: 700, height: 844 })
  await page.goto(`${ORIGIN}/?top=0&tiles`)
  await expect(page.locator('[data-tile]')).toHaveCount(3)
  const { toggle, star, controls } = await folded(page)
  const row = (await page.locator('.row').boundingBox())!
  expect(Math.abs(toggle.y - star.y), `${where}: on the controls' line`).toBeLessThan(4)
  expect(toggle.x + toggle.width, `${where}: before them`).toBeLessThanOrEqual(star.x)
  expect(row.height, `${where}: one line`).toBeLessThanOrEqual(controls.height + 1)
}

test('on a phone the tiles take a line of their own over the controls, as tall before the trackers have answered, with no sideways scroll', async ({ page }) => {
  for (const width of [390, 430]) await expectOwnLine(page, width)
})

test('on a tablet the tiles sit on the controls\' line, and the chips take a line of their own', async ({ page }) => {
  await expectBeside(page, 'tiles')
  await page.locator('.expand').click()
  await expect(page.locator('[data-chip]')).toHaveCount(3)
  const [chips, controls] = await Promise.all(['.platforms', '.row > .edit'].map(selector => page.locator(selector).boundingBox()))
  expect(chips!.y + chips!.height, 'the control: the chips over the controls').toBeLessThanOrEqual(controls!.y)
})

test("a note that sends to a tracker's card opens it from the folded tiles, with focus on its logo", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto(`${ORIGIN}/?long&tiles`)
  const note = page.locator('[data-note="anilist"]')
  await expect(note).toHaveText(/^AniList: set progress on its card/)
  await note.getByRole('button', { name: 'Open' }).click()
  await expect(card(page, 'anilist')).toBeVisible()
  await expect(logo(page, 'anilist')).toBeFocused()
  await expect(page.locator('.expand')).toHaveAttribute('aria-expanded', 'true')
  await expect(card(page, 'anilist').locator('.of'), 'counted on its own episodes').toHaveText('/ 48')
})

// HOR-1024 broke a layout in Firefox alone, and CI installs no Firefox
test('in Firefox too, the tiles are two high before the controls that end the row, beside them on a tablet and over them on a phone', async () => {
  const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH
  const build = browsers && existsSync(browsers) ? readdirSync(browsers).find(name => name.startsWith('firefox-')) : undefined
  const executablePath = process.env.FIREFOX_PATH ?? (build && join(browsers!, build, 'firefox', 'firefox'))
  test.skip(!executablePath || !existsSync(executablePath), 'no Firefox installed')
  const browser = await firefox.launch({ executablePath, firefoxUserPrefs: { 'media.volume_scale': '0.0' } })
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
    await page.route(`${ORIGIN}/**`, route => {
      const { pathname } = new URL(route.request().url())
      return pathname === '/'
        ? route.fulfill({ contentType: 'text/html', body: PAGE })
        : route.fulfill({ path: join(dir, pathname) })
    })
    await page.goto(`${ORIGIN}/?tiles`)
    await expect(page.locator('[data-tile]')).toHaveCount(3)
    await expectFolded(page, 'Firefox')
    await expectBeside(page, 'Firefox')
    await expectOwnLine(page, 430)
  } finally {
    await browser.close()
  }
})

// The owner's answer of 2026-12-07 (tests/tracking-card.tsx `?book`): on a wide screen a book's card keeps its score, its
// status, its chapters and its volumes on one line, and on a phone each count takes a line of its own, both words kept
/** The line each control of a tracker's card sits on, by its middle, and the word each count shows. */
const cardLines = (page: Page, id: string) => card(page, id).locator('.edit').evaluate(edit => {
  const middles = [...edit.children].map(child => child.getBoundingClientRect()).map(box => box.top + box.height / 2)
  const lines = [...middles].sort((a, b) => a - b).filter((middle, index, sorted) => index === 0 || middle - sorted[index - 1]! > 4)
  return {
    lines: middles.map(middle => lines.findLastIndex(line => middle >= line - 4)),
    words: [...edit.querySelectorAll('.word')].map(word => word.getBoundingClientRect().width > 1 ? word.textContent : ''),
  }
})

test("a book's card keeps its status, chapters and volumes on one line on a wide screen, and on a phone each count on a line of its own", async ({ page }) => {
  for (const [width, lines] of [[1440, [0, 0, 0, 0]], [390, [0, 0, 1, 2]], [360, [0, 0, 1, 2]]] as const) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`${ORIGIN}/?top=100&book`)
    await logo(page, 'anilist').click()
    expect(await cardLines(page, 'anilist'), `${width} px`).toEqual({ lines, words: ['Chapters', 'Volumes'] })
    await expect(card(page, 'anilist').locator('.of')).toHaveText(['/ 232', '/ 24'])
    const shown = (await card(page, 'anilist').boundingBox())!
    expect([shown.x >= 0, shown.x + shown.width <= width], `${width} px: on screen`).toEqual([true, true])
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width} px: nothing scrolls sideways`).toBe(0)
  }
})

test("a book AniList counts no volumes for yet has none on its card, and no total", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${ORIGIN}/?top=100&book=webtoon`)
  await logo(page, 'anilist').click()
  expect(await cardLines(page, 'anilist')).toEqual({ lines: [0, 0, 1], words: ['Chapters'] })
  await expect(card(page, 'anilist').locator('.of')).toHaveCount(0)
})

// the window the card stops keeping one line at, as the page's own style sheet names it
const oneLineFrom = (page: Page) => page.evaluate(() => {
  const rule = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules]).find(rule => rule instanceof CSSMediaRule && rule.cssText.includes('.edit.named'))
  return Number((rule as CSSMediaRule).media.mediaText.match(/max-width: (\d+)px/)![1]) + 1
})

test("a book's card keeps one line at the narrowest window it does in every catalogue, and a pixel narrower its counts take lines of their own", async ({ page }) => {
  test.setTimeout(240_000)
  await drawMontserrat(page)
  await page.goto(`${ORIGIN}/?top=100&book`)
  await expect(logo(page, 'anilist')).toBeVisible()
  const from = await oneLineFrom(page)
  expect(from, 'the control: under it a phone, over it a tablet').toBeGreaterThan(430)
  for (const language of ['en', ...Object.keys(catalogues())]) {
    await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
    for (const [width, lines] of [[from, [0, 0, 0, 0]], [from - 1, [0, 0, 1, 2]]] as const) {
      await page.setViewportSize({ width, height: 844 })
      await page.goto(`${ORIGIN}/?top=100&book`)
      await expect(page.locator('html')).toHaveAttribute('lang', language)
      // the app's own font, src/base-text.ts, which draws wider than this page's
      await page.addStyleTag({ content: 'body { font-family: Montserrat, system-ui, sans-serif !important }' })
      await logo(page, 'anilist').click()
      expect(await cardLines(page, 'anilist'), `${language} at ${width} px`).toMatchObject({ lines })
    }
  }
})

test("a volume changed on a book's card goes to its tracker alone, and the row's + and a typed number to its chapters", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${ORIGIN}/?top=100&book`)
  await logo(page, 'anilist').click()
  await card(page, 'anilist').getByRole('button', { name: 'One volume more' }).click()
  await expect.poll(() => writes(page)).toEqual([[['anilist'], { progressVolumes: 12 }]])
  await page.keyboard.press('Escape')
  await expect(card(page, 'anilist')).toBeHidden()

  // the row's volumes stay the trackers' own, AniList's 11, as this page's trackers never answer anew
  const sent = async () => (await writes(page) as [string[], unknown][]).slice(1).map(([targets, fields]) => [targets[0], fields])
  await page.locator('.row > .edit .more').click()
  await expect.poll(sent).toEqual([['anilist', { progress: 98 }], ['stub', { status: 'WATCHING', progress: 98, progressVolumes: 11, score: 70 }]])
  const input = page.locator('input[name="compact-progress"]')
  await expect(input).toHaveValue('98')
  await input.fill('120')
  await input.press('Enter')
  await expect.poll(async () => (await sent()).slice(2)).toEqual([['anilist', { progress: 120 }], ['stub', { status: 'WATCHING', progress: 120, progressVolumes: 11, score: 70 }]])
})

test("a light novel's row counts its volumes, and its + raises them", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${ORIGIN}/?top=100&book=NOVEL`)
  await expect(page.locator('.row > .edit .word')).toHaveText(['Volumes'])
  await expect(page.locator('.row > .edit .of')).toHaveText('/ 24')
  await page.locator('.row > .edit').getByRole('button', { name: 'One volume more' }).click()
  await expect.poll(async () => (await writes(page) as [string[], unknown][]).map(([targets, fields]) => [targets[0], fields])).toEqual([
    ['anilist', { progressVolumes: 12 }],
    ['stub', { status: 'WATCHING', progress: 97, progressVolumes: 12, score: 70 }],
  ])
})

// HOR-1026 (stub in the viewer's language): every word the row, its cards, its score menus, its notes and the lines about
// stub's own list draw (tests/tracking-card.tsx's `?words`), and every name they give a screen reader
const WORDS = ['anilist', 'kitsu', 'mal', 'stub', 'shiki', 'simkl', 'trakt', 'annict']

// each element's own text and the names it gives, under `selector`, and what in it runs past the page or its own box
const readOf = (page: Page, selector: string) => page.locator(selector).first().evaluate(root => {
  const elements = [root, ...root.querySelectorAll('*')].filter(element => !element.closest('.sr-only') || element.matches('.sr-only'))
  const words = elements.flatMap(element => [
    [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join('').trim(),
    ...['aria-label', 'title'].map(name => element.getAttribute(name) ?? ''),
  ]).filter(Boolean)
  const shown = elements.filter(element => !element.matches('.sr-only') && element.getBoundingClientRect().width > 1)
  const past = shown.filter(element => element.getBoundingClientRect().right > innerWidth + 1 || element.getBoundingClientRect().left < -1)
  // a box whose own text runs past it, as a word too long for a button
  const unfitted = shown.filter(element => [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim())
    && element.scrollWidth > element.clientWidth + 1 && element.tagName !== 'OPTION' && element.tagName !== 'SELECT')
  const name = (element: Element) => `${element.tagName.toLowerCase()}.${element.className} ${JSON.stringify(element.textContent!.trim().slice(0, 40))}`
  return { words, past: past.map(name), unfitted: unfitted.map(name) }
})

/** The words of `?words` at `width`, with each card and the score menus opened in turn, and what ran past its box. */
const wordsOf = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`${ORIGIN}/?words`)
  const row = page.locator('[data-words] > .tracking-compact').first()
  await expect(row.locator('[data-chip="annict"]')).toBeVisible()
  const reads = [await readOf(page, '[data-words]')]
  for (const id of WORDS) {
    await row.locator(`[data-chip="${id}"] .logo-button`).click()
    await expect(row.locator(`[data-card="${id}"]`)).toBeVisible()
    reads.push(await readOf(page, `[data-words] [data-card="${id}"]`))
    if (id === 'kitsu') {
      await row.locator('[data-card="kitsu"] .star').click()
      reads.push(await readOf(page, '[data-card="kitsu"] .menu'))
      await page.keyboard.press('Escape')
    }
    await page.keyboard.press('Escape')
    await expect(row.locator(`[data-card="${id}"]`)).toBeHidden()
  }
  await row.locator('.row > .edit .star').click()
  reads.push(await readOf(page, '[data-words] .menu'))
  await page.keyboard.press('Escape')
  const book = page.locator('[data-words] [data-book] .tracking-compact')
  await book.locator('[data-chip="anilist"] .logo-button').click()
  reads.push(await readOf(page, '[data-words] [data-book] [data-card="anilist"]'))
  await page.keyboard.press('Escape')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  return { words: reads.flatMap(read => read.words), past: reads.flatMap(read => read.past), unfitted: reads.flatMap(read => read.unfitted), overflow }
}

test.describe('in German, Japanese and the pseudo-language', () => {
  for (const language of [PSEUDO, 'de', 'ja']) {
    for (const width of [1440, 390]) {
      test(`${language} at ${width} px: the tracking row, its cards and notes have no sideways scroll, nothing past its box, and none of their words in English`, async ({ page }) => {
        await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
        const { words, past, unfitted, overflow } = await wordsOf(page, width)
        await expect(page.locator('html')).toHaveAttribute('lang', language)
        expect(words.length, 'the control: the area\'s words were read').toBeGreaterThan(150)
        expect.soft(overflow).toBe(0)
        expect.soft(past).toEqual([])
        expect.soft(unfitted).toEqual([])
        expect(englishIn(words, english(), language === PSEUDO ? undefined : catalogues()[language])).toEqual([])
      })
    }
  }

  test('the control: in English the same reading finds the area\'s own words', async ({ page }) => {
    const { words } = await wordsOf(page, 1440)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    expect(new Set(englishIn(words, english())).size).toBeGreaterThan(60)
  })
})

test('entry details at phone width save only selected AniList fields and retry only the failed favorite', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 550 })
  await page.goto(`${ORIGIN}/?top=150&details&retry`)
  await logo(page, 'anilist').click()
  const panel = card(page, 'anilist')
  const state = () => page.evaluate(() => {
    const { reads, edits } = window as unknown as { reads: unknown[], edits: unknown[] }
    return { reads, edits }
  })
  await expect(panel.getByRole('button', { name: 'Edit details' })).toBeVisible()
  expect(await state()).toEqual({ reads: [], edits: [] })
  await panel.getByRole('button', { name: 'Edit details' }).click()
  await expect(panel.getByLabel('Notes')).toHaveValue('draft')
  expect((await state()).reads).toEqual([{ uri: 'anilist:123', trackers: ['anilist'], details: true }])
  const box = (await panel.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(550)
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await expect(panel.getByLabel('Start date')).toHaveValue('2020')
  await expect(panel.getByLabel('Private')).toBeChecked()
  await panel.getByLabel('End date').fill('2027-02-29')
  const save = panel.getByRole('button', { name: 'Save', exact: true })
  await expect(save).toBeDisabled()
  await panel.getByLabel('End date').fill('2028-02-29')
  await panel.getByLabel('Notes').fill('')
  await panel.getByLabel('Winter').uncheck()
  await panel.getByLabel('Favorite').check()
  await save.click()
  await expect(panel.getByRole('alert')).toHaveText('Did not save')
  await page.mouse.move(0, 0)
  await expect(save).toBeFocused()
  const base = { trackers: ['anilist'], uri: 'anilist:123', editId: 'anilist:45' }
  const first = { ...base, previousLists: ['Winter'], entry: { completedAt: { year: 2028, month: 2, day: 29 }, customLists: [], notes: '' } }
  const favorite = { ...base, entry: { favorite: true } }
  expect((await state()).edits).toEqual([first, favorite])
  await save.click()
  await expect(panel.getByRole('status')).toHaveText('Saved')
  expect((await state()).edits).toEqual([first, favorite, favorite])
  expect(await writes(page)).toEqual([])
})

test('Stub details edit one book with the open journal and skip unsupported AniList controls', async ({ page }) => {
  await page.goto(`${ORIGIN}/?top=20&details&book`)
  await logo(page, 'stub').click()
  const panel = card(page, 'stub')
  await panel.getByRole('button', { name: 'Edit details' }).click()
  await expect(panel.getByLabel('Rereads')).toHaveValue('2')
  await expect(panel.getByRole('checkbox')).toHaveCount(0)
  await expect(panel.getByLabel('Notes')).toHaveCount(0)
  await panel.getByLabel('Rereads').fill('0')
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click()
  await panel.getByRole('button', { name: 'Edit details' }).click()
  await expect(panel.getByLabel('Rereads')).toHaveValue('2')
  await panel.getByLabel('Start date').fill('')
  await panel.getByLabel('Rereads').fill('0')
  await panel.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(panel.getByRole('status')).toHaveText('Saved')
  expect(await page.evaluate(() => (window as unknown as { edits: unknown[] }).edits)).toEqual([{
    uri: 'anilist:123', trackers: ['stub'], medium: 'BOOK', type: 'MANGA', editId: 'stub:37', stubDevice: 'opaque',
    entry: { rewatchCount: 0, startedAt: null },
  }])
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(logo(page, 'stub')).toBeFocused()
})
