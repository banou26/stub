import { expect, test } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite-plus'

const ROOT = join(import.meta.dirname, '..')
const HOME = 'https://home.example.test'
const APP = 'https://calendar.example.test'
const TILES = [[312, 240], [640, 240], [312, 548], [640, 548], [358, 240]] as const

test.use({ timezoneId: 'Europe/Paris' })

test('Home filters, rows and calendar columns survive resizing and reload without app navigation', async ({ page, context }) => {
  test.setTimeout(180_000)
  const dir = mkdtempSync(join(tmpdir(), 'stub-widget-calendar-'))
  try {
    // Keep the package's actual entry graph. The test relay's dynamic import of @fkn/lib pulls in
    // the app entry in a multi-entry build. Intercept AniList on the wire instead.
    await build({
      configFile: join(ROOT, 'vite.lib.config.ts'),
      root: ROOT,
      logLevel: 'error',
      build: { outDir: dir },
    })

    const season = Array.from({ length: 8 }, (_, index) => ({
      id: 990_001 + index, type: 'ANIME', format: 'TV', status: 'RELEASING', episodes: 24, isAdult: false,
      popularity: 100_000 - index, title: { english: `Calendar show ${index}` },
      nextAiringEpisode: { episode: 11, airingAt: Date.UTC(2026, 11, 16 + index, 22, 30) / 1000 },
    }))
    const windows: number[][] = []
    await context.route('**/*', route => {
      const { origin, pathname } = new URL(route.request().url())
      if (origin === 'https://graphql.anilist.co') {
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, accept', 'access-control-allow-methods': 'POST, OPTIONS' }
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers, body: '' })
        const { variables } = route.request().postDataJSON() as { variables: { season?: string, seasonYear?: number, start?: number, end?: number } }
        if (variables.start != null && variables.end != null) {
          windows.push([variables.start, variables.end])
          const airingSchedules = [{ mediaId: 990_001, episode: 12, airingAt: Date.UTC(2026, 11, 24, 20) / 1_000 }]
          return route.fulfill({ headers, json: { data: { Page: { pageInfo: { hasNextPage: false }, airingSchedules } } } })
        }
        const media = season.map(item => ({ ...item, season: variables.season, seasonYear: variables.seasonYear }))
        return route.fulfill({ headers, json: { data: { Page: { pageInfo: { lastPage: 1 }, media } } } })
      }
      if (origin === HOME) return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><iframe name="calendar" sandbox="allow-scripts allow-same-origin" src="${APP}/" width="312" height="240"></iframe>`,
      })
      if (origin !== APP) return route.abort()
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
      if (pathname.startsWith('/build/')) return route.fulfill({ path: join(dir, pathname.slice('/build/'.length)) })
      return route.abort()
    })

    await page.clock.setFixedTime(Date.UTC(2026, 11, 16, 17))
    await page.goto(HOME)
    const frame = page.frame({ name: 'calendar' })!
    await frame.evaluate(() => localStorage.setItem('stub.language', 'fr'))
    await frame.addScriptTag({ type: 'module', url: `${APP}/build/widget-calendar.js` })

    const main = frame.getByRole('main', { name: 'Calendrier' })
    await expect(main.locator('.card .title')).toHaveText(Array.from({ length: 7 }, (_, i) => `Calendar show ${i}`), { timeout: 45_000 })
    await expect(frame.locator('a, header, #stub-root')).toHaveCount(0)
    await expect(main.locator('.day')).toHaveCount(7)
    await expect(main.locator('.today')).toHaveAttribute('data-day', '2026-12-16')
    await expect(main.locator('.today .when')).toHaveText('23:30')
    await expect(main.locator('.today .episode')).toHaveText('Épisode 11')

    for (const [width, height] of TILES) {
      await page.locator('iframe').evaluate((frame, [w, h]) => {
        frame.style.width = `${w}px`
        frame.style.height = `${h}px`
      }, [width, height])
      await expect.poll(() => main.evaluate(box => ({
        width: box.getBoundingClientRect().width,
        height: box.getBoundingClientRect().height,
        sideways: box.scrollWidth - box.clientWidth,
        scrolls: box.scrollHeight > box.clientHeight,
      }))).toEqual({ width, height, sideways: 0, scrolls: true })
    }
    await main.focus()
    await page.keyboard.press('End')
    await expect(main.locator('.card').last()).toBeInViewport()

    const button = (name: string) => main.getByRole('button', { name, exact: true })
    const settings = button('Paramètres')
    const save = button('Enregistrer')
    const wide = async (width: number) => page.locator('iframe').evaluate((box, w) => { box.style.width = w + 'px' }, width)
    const positions = () => main.locator('.day').evaluateAll(days => days.map(day => Math.round(day.getBoundingClientRect().left)))
    await expect(settings).toBeInViewport()
    await button('Calendrier').click()
    await expect(main.locator('.days.columns')).toBeVisible()
    await expect.poll(() => main.locator('.days').evaluate(days => days.scrollWidth > days.clientWidth)).toBe(true)
    await expect.poll(() => main.evaluate(box => box.scrollWidth - box.clientWidth)).toBe(0)
    await page.setViewportSize({ width: 1540, height: 800 })
    await wide(1480)
    await expect.poll(async () => new Set(await positions()).size).toBe(7)
    await button('Lignes').click()
    await expect.poll(async () => new Set(await positions()).size).toBe(1)
    await expect.poll(() => windows.length).toBe(1)

    await wide(312)
    await settings.click()
    await button('Mangas').click()
    await button('Webtoons').click()
    await button('Anime').click()
    await button('En cours').click()
    await button('À lire').click()
    await expect(button('Tous')).toHaveAttribute('aria-pressed', 'false')
    await expect.poll(() => main.evaluate(box => box.scrollWidth - box.clientWidth)).toBe(0)
    await save.click()
    await expect(main.locator('.card')).toHaveCount(0)
    await expect(main.locator('.settings small')).toContainText('Mangas')
    await settings.click()
    await expect(button('À lire')).toHaveAttribute('aria-pressed', 'true')
    await expect(button('Webtoons')).toHaveAttribute('aria-pressed', 'true')
    await button('Réinitialiser').click()
    await expect(main.locator('.card')).toHaveCount(7)

    await settings.click()
    await button('À voir').click()
    await save.click()
    await expect(main.locator('.card'), 'an empty list never falls back to the public schedule').toHaveCount(0)
    await settings.click()
    await button('Tous').click()
    await button('Personnalisée').click()
    await main.getByLabel('Date de début').fill('2026-12-23')
    await main.getByLabel('Date de fin').fill('2026-12-22')
    await expect(save).toBeDisabled()
    await main.getByLabel('Date de fin').fill('2027-03-01')
    await expect(save).toBeDisabled()
    await main.getByLabel('Date de fin').fill('2026-12-24')
    await expect(save).toBeEnabled()
    await expect.poll(() => main.evaluate(box => box.scrollWidth - box.clientWidth)).toBe(0)
    await save.click()
    await expect(main.locator('.card .title')).toHaveText(['Calendar show 7', 'Calendar show 0'])
    await expect(main.locator('.card .episode')).toHaveText(['Épisode 11', 'Épisode 12'])
    expect(windows.at(-1)).toEqual([Date.UTC(2026, 11, 22, 23) / 1000 - 1, Date.UTC(2026, 11, 24, 23) / 1000])
    await button('Calendrier').click()
    await frame.goto(APP)
    await frame.addScriptTag({ type: 'module', url: `${APP}/build/widget-calendar.js` })
    await expect(main.locator('.days.columns .card .title')).toHaveText(['Calendar show 7', 'Calendar show 0'], { timeout: 30_000 })
    await settings.click()
    await button('Ce mois-ci').click()
    await page.keyboard.press('Escape')
    await expect(settings).toBeFocused()
    await expect(main.locator('.days.columns .day')).toHaveCount(2)
    await settings.click()
    await button('Ce mois-ci').click()
    await save.click()
    await expect(main.locator('.days.columns .day')).toHaveCount(31)
    await expect(frame.locator('a, header, #stub-root')).toHaveCount(0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
