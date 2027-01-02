import type { Browser, Frame, Locator, Page } from '@playwright/test'

import { expect, firefox, test, webkit } from '@playwright/test'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { build } from 'vite-plus'

import { addMontserrat } from './montserrat'
import { PLAYER_ORIGIN, PLUGIN_ORIGIN, STAGE_PLUGIN, PLUGIN_SOURCE_ORIGIN, stageWatchPath, pluginWatchPath } from './watch-stage-media'

// HOR-1014: fullscreen kept across episodes. The real watch page (./watch-stage.tsx, built with the app's own
// config) frames stub's own Crunchyroll player over a fake video (./watch-stage-player.tsx), which hands its
// fullscreen to the page. A click on the player's fullscreen button fullscreens the page's stage; the episode then
// ends, Next opens the next one, whose frame replaces the first, and the stage is still what is fullscreen, with the
// next player taking the keys. A plugin release plays two frames down, as a nested player does: the page mounts a
// source package (./watch-stage-plugin.ts) that frames its player (./watch-stage-nested-player.ts), and the same holds, with
// Next offered from the file's own chapters, or for a file that marks no ending from Crunchyroll's credits of the same
// length, and the keys reaching the player after Next and after a countdown alike.
// In Chromium, Firefox and WebKit, headless and muted: WebKit through Playwright's own run-server (PW_WEBKIT_WS, as
// fkn-client's scripts/webkit-server.sh serves it), whose container has no audio device.

const ROOT = join(import.meta.dirname, '..')
// a secure origin, as stub always has: the players' channels ask for crypto.randomUUID
const ORIGIN = 'https://stage.test'
const PAGE = '<!doctype html><html style="font-size: 62.5%"><title>Stub</title><meta name="viewport" content="width=device-width, initial-scale=1.0"><body style="margin: 0; background: #0f0f0f; color: #fff"><div id="root"></div><script type="module" src="/main.js"></script>'
// the app's own embed page, running the fixture
const EMBED = readFileSync(join(ROOT, 'embed.html'), 'utf8').replace('/src/embed.tsx', '/embed.js')
const framePage = (script: string) => `<!doctype html><html><body style="margin: 0"><script type="module" src="/${script}"></script>`
const PLUGIN_PLAYER = join(ROOT, 'src', 'components', 'plugin-player.tsx')
const SOURCE_CHECK = join(ROOT, 'src', 'sources', 'source-check.ts')

let dir: string

test.beforeAll(async () => {
  test.setTimeout(300_000)
  dir = mkdtempSync(join(tmpdir(), 'stub-watch-stage-'))
  const swaps: Record<string, string> = {
    [join(ROOT, 'src', 'worker')]: join(ROOT, 'tests', 'watch-stage-worker.ts'),
    [join(ROOT, 'src', 'plugins')]: join(ROOT, 'tests', 'subtitle-browser-plugins.ts'),
    [join(ROOT, 'src', 'sources', 'crunchyroll', 'relay-check')]: join(ROOT, 'tests', 'watch-stage-crunchyroll.ts'),
    [join(ROOT, 'src', 'utils', 'fetch')]: join(ROOT, 'tests', 'watch-stage-relay.ts'),
  }
  await build({
    configFile: join(ROOT, 'vite.config.ts'),
    root: ROOT,
    logLevel: 'error',
    publicDir: false,
    plugins: [{
      name: 'watch-stage-fakes',
      enforce: 'pre',
      load: id => id === join(ROOT, 'src/party/index.ts') ? `export * from ${JSON.stringify(join(ROOT, 'tests/watch-stage-party.ts'))}` : undefined,
      resolveId: (source, importer) => source === '@fkn/lib/packages' &&
        (importer === join(ROOT, 'src/router/watch/identify.ts') || importer?.includes('/@banou/magni/'))
        ? join(ROOT, 'tests/watch-stage-music.ts')
        : source === '@fkn/lib/packages' && importer?.includes('/@banou/social/')
          ? join(ROOT, 'tests', 'fake-social.ts')
          : (importer === PLUGIN_PLAYER || importer === SOURCE_CHECK) && source === '@fkn/lib'
            ? join(ROOT, 'tests', 'watch-stage-packages.ts')
            : importer ? swaps[resolve(dirname(importer), source)] : undefined,
    }],
    // the app's two entries, named alike so they replace its index.html and embed.html
    build: {
      outDir: dir,
      emptyOutDir: true,
      rollupOptions: {
        input: {
          main: join(ROOT, 'tests', 'watch-stage.tsx'),
          embed: join(ROOT, 'tests', 'watch-stage-player.tsx'),
          plugin: join(ROOT, 'tests', 'watch-stage-plugin.ts'),
          player: join(ROOT, 'tests', 'watch-stage-nested-player.ts'),
          widget: join(ROOT, 'tests', 'watch-stage-widget.ts'),
        },
        output: { entryFileNames: '[name].js' },
      },
    },
  })
})

test.afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

const serve = async (page: Page, plugins = [STAGE_PLUGIN]) => {
  await page.route('**/*', route => route.abort())
  await page.route(`${ORIGIN}/**`, route => {
    const { pathname } = new URL(route.request().url())
    return pathname.startsWith('/watch/') || pathname === '/party' ? route.fulfill({ contentType: 'text/html', body: PAGE })
      : pathname === '/embed.html' ? route.fulfill({ contentType: 'text/html', body: EMBED })
      : route.fulfill({ path: join(dir, pathname) })
  })
  // the package's frame and its player's, each on an origin of its own, from the same build. The second player has
  // loaded by its first report and takes the keys at once, which WebKit allows only a package clicked in before; the
  // third's document loads a second later, so the package waits for that load, which needs the focus stub gave it
  let players = 0
  for (const [origin, html, script] of [[PLUGIN_ORIGIN, '/plugin.html', 'plugin.js'], [PLAYER_ORIGIN, '/player.html', 'player.js']] as const) {
    await page.route(`${origin}/**`, route => {
      const { pathname } = new URL(route.request().url())
      if (pathname === '/player.html') players++
      return pathname === html ? route.fulfill({ contentType: 'text/html', body: framePage(script) })
        : pathname === '/late.png' ? new Promise(resolve => setTimeout(resolve, players === 3 ? 1_000 : 0)).then(() => route.fulfill({ status: 404 })).catch(() => {})
        : route.fulfill({ path: join(dir, pathname) })
    })
  }
  // the plugin's package added on this device
  await page.addInitScript(({ origin, plugins }) => {
    if (location.origin === origin) localStorage.setItem('stub-enabled-plugins', JSON.stringify(plugins))
  }, { origin: ORIGIN, plugins })
}

for (const [width, backend] of [[320, 'cloud'], [1280, 'extension']] as const) {
  test(`a source check shows a dismissible Extension badge without interrupting playback at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 })
    await holdTheShow(page)
    await page.addInitScript(value => { sessionStorage.setItem('stage.check', value) }, backend)
    await page.goto(`${ORIGIN}${pluginWatchPath(1)}`)
    await expect(page.locator('.watch-container > .watch-info')).toBeVisible()
    await page.evaluate(() => (window as unknown as { releaseMedia: () => void }).releaseMedia())
    const check = page.locator('[data-check="spec-plugin"]')
    await expect(check).toContainText('Spec Source')
    await expect(check.getByText('Extension', { exact: true })).toBeVisible()
    await expect(check.locator('iframe')).toHaveCount(0)
    const box = (await check.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    await expect(check.getByRole('button', { name: 'Verify' })).toHaveCount(0)
    expect(page.context().pages()).toHaveLength(1)
    await expect.poll(() => !!pluginPlayer(page)).toBe(true)
    const player = pluginPlayer(page)
    await check.getByRole('button', { name: 'Close' }).click()
    await expect(check).toHaveCount(0)
    expect(await page.evaluate(() => sessionStorage.getItem('stage.outcome'))).toBe(JSON.stringify([PLUGIN_SOURCE_ORIGIN, 7, 'dismissed', backend]))
    expect(pluginPlayer(page)).toBe(player)
  })
}

test('touch-scrolling the subtitles keeps the menu open until playback is idle again', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 710 }, hasTouch: true, isMobile: true })
  try {
    await serve(page)
    await page.goto(`${ORIGIN}/embed.html?subtitle-scroll`)
    await page.getByRole('button', { name: 'Subtitles', exact: true }).tap()
    const list = page.getByRole('menu', { name: 'Subtitles' }).locator('.stub-menu__items')
    await expect(list).toBeVisible()
    const box = (await list.boundingBox())!
    const touch = await page.context().newCDPSession(page)
    const point = (dy: number) => [{ x: box.x + box.width / 2, y: box.y + box.height * 0.8 - dy }]
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0) })
    // Hold the same native pan longer than Video.js's two-second idle delay. Chromium
    // cancels the pointer as soon as it takes over the scroll and keeps the touch alive.
    for (let step = 1; step <= 28; step++) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(step * 5) })
      await page.waitForTimeout(100)
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(list).toBeVisible({ timeout: 500 })
    expect(await list.evaluate(el => el.scrollTop), 'the list actually scrolled').toBeGreaterThan(50)
    await expect(page.locator('.media-controls')).toHaveAttribute('data-visible', '')
    await expect(list).toBeHidden({ timeout: 5_000 })
  } finally {
    await page.close()
  }
})

// read after each press, never before one, since an evaluate carries a user activation in Chromium
const fullscreenElement = (page: Page) => page.evaluate(() => {
  const element = document.fullscreenElement
  return element ? element.className || element.tagName : null
})

const fullscreenAcrossEpisodes = async (page: Page) => {
  await serve(page)
  await page.goto(`${ORIGIN}${stageWatchPath(1)}`)
  const embed = page.frameLocator('.stage iframe')
  const button = embed.locator('button.full-screen')
  await button.click({ timeout: 30_000 })
  await expect.poll(() => fullscreenElement(page), { message: 'the player\'s button fullscreens the stage' }).toBe('stage')
  await expect(button, 'the player is told the stage is fullscreen').toHaveAttribute('aria-pressed', 'true')
  // Firefox takes the fullscreen window to its headless screen's 1366x768, past the viewport set
  const screen = await page.evaluate(() => [innerWidth, innerHeight])
  const box = (await page.locator('.stage iframe').boundingBox())!
  expect([Math.round(box.width), Math.round(box.height)], 'the player fills the screen').toEqual(screen)

  // the episode plays from its own key and ends, and Next is drawn on the stage
  await page.keyboard.press('k')
  const next = page.locator('.stage .up-next')
  await expect(next).toBeVisible()
  await next.click()
  await expect(page.locator('.stage iframe')).toHaveAttribute('src', /GSTAGE2/)
  const second = () => page.frames().find(frame => frame.url().startsWith(`${ORIGIN}/embed.html?`) && frame.url().includes('GSTAGE2'))
  await expect.poll(async () => await second()?.evaluate(() => document.readyState) ?? null).toBe('complete')
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName ?? null), { message: 'the next player takes the keys' }).toBe('IFRAME')
  await page.waitForTimeout(500)
  expect(await fullscreenElement(page), 'the stage is still fullscreen once the next player is in').toBe('stage')

  await page.keyboard.press('k')
  await expect.poll(async () => await second()!.evaluate(() => (window as unknown as { keys: string[] }).keys), { message: 'a key reaches the next player' }).toContain('k')
  await expect(button, 'the next player hears the stage is fullscreen').toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('f')
  await expect.poll(() => fullscreenElement(page), { message: 'the next player\'s f leaves fullscreen' }).toBe(null)
  await expect(button, 'the next player is told the stage left fullscreen').toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('f')
  await expect.poll(() => fullscreenElement(page), { message: 'and fullscreens the stage again' }).toBe('stage')

  // an address naming a release the episode does not hold: a render with nothing to play keeps the stage, its
  // fullscreen, and the episode drawn in it
  await page.evaluate(path => history.pushState(null, '', path), stageWatchPath(2).replace('cr:GSTAGE2', 'cr:GSTAGE9'))
  await expect(page.locator('.stage iframe')).toHaveCount(0)
  await expect(page.locator('.stage .episode-card')).toBeVisible()
  await expect(page.locator('.stage .episode-card')).toHaveText('E2 - Stage 2')
  expect(await fullscreenElement(page), 'the stage is still fullscreen with no player in it').toBe('stage')
}

// the plugin player, two frames down, once its document is up
const pluginPlayer = (page: Page) => page.frames().find(frame => frame.url() === `${PLAYER_ORIGIN}/player.html` && !frame.isDetached())
const heard = async (frame: Frame | undefined) => frame && !frame.isDetached()
  ? await frame.evaluate(() => (window as unknown as { keys: string[] }).keys).catch(() => [])
  : []
const nextPlayer = async (page: Page, previous: Frame) => {
  await expect.poll(() => previous.isDetached(), { timeout: 15_000, message: 'the next episode replaces the player' }).toBe(true)
  await expect.poll(async () => await pluginPlayer(page)?.evaluate(() => document.readyState).catch(() => null) ?? null).toBe('complete')
  return pluginPlayer(page)!
}
// pressed until it is heard: the keys reach the next player once it is up, not at a moment the page can see
const reachesPlayer = (page: Page, frame: Frame, message: string) =>
  expect.poll(async () => {
    await page.keyboard.press('k')
    return heard(frame)
  }, { message }).toContain('k')

const pluginAcrossEpisodes = async (page: Page) => {
  await serve(page)
  await page.goto(`${ORIGIN}${pluginWatchPath(1)}`)
  const button = page.frameLocator('.stage iframe').frameLocator('iframe').locator('button.full-screen')
  // in Chromium an early click can reach the page instead, on the package's frame, and never the player (Chrome 155,
  // 2026-10-26), so it is clicked until the player hears it
  await expect(async () => {
    await button.click()
    await expect(button).toHaveAttribute('data-clicked', { timeout: 1_000 })
  }).toPass({ timeout: 30_000 })
  await expect.poll(() => fullscreenElement(page), { message: 'the player\'s button two frames down fullscreens the stage' }).toBe('stage')
  await expect(button, 'the player is told the stage is fullscreen').toHaveAttribute('aria-pressed', 'true')

  // played from just before its ending: Next episode comes from the file's own chapters, before the end
  await page.keyboard.press('k')
  const offered = page.locator('.stage .up-next.offered')
  await expect(offered).toBeVisible()
  // Next pressed, a click on the page
  const first = pluginPlayer(page)!
  await offered.click()
  const second = await nextPlayer(page, first)
  await expect(offered, 'nothing offered before the next episode plays').toBeHidden()
  await expect(button, 'the next player hears the stage is fullscreen').toHaveAttribute('aria-pressed', 'true')
  await reachesPlayer(page, second, 'a key after Next reaches the next player')
  expect(await fullscreenElement(page), 'the stage is still fullscreen').toBe('stage')
  // its file marks no ending, so Next episode comes from Crunchyroll's credits, armed at the report after they land
  await expect.poll(async () => {
    await page.keyboard.press('k')
    return offered.isVisible()
  }, { message: 'Next episode from Crunchyroll\'s credits, before the end' }).toBe(true)

  // no click on the page: the end counts down and opens the next episode by itself
  await page.keyboard.press('e')
  await expect(page.locator('.stage .up-next.counting')).toBeVisible()
  const third = await nextPlayer(page, second)
  await reachesPlayer(page, third, 'a key after the countdown reaches the next player')
  expect(await fullscreenElement(page), 'the stage is still fullscreen').toBe('stage')
  await page.keyboard.press('f')
  await expect.poll(() => fullscreenElement(page), { message: 'the player\'s f leaves fullscreen' }).toBe(null)
  await expect(button, 'the player is told the stage left fullscreen').toHaveAttribute('aria-pressed', 'false')
}

const VIEWPORT = { width: 1280, height: 720 }

type Prepared = { uri?: string, url?: string, loaded: boolean, answer: boolean }
const pluginFrame = (page: Page) => page.frames().find(frame => frame.url() === `${PLUGIN_ORIGIN}/plugin.html` && !frame.isDetached())
const prepared = async (page: Page) => await pluginFrame(page)?.evaluate(() => (window as unknown as { prepared: Prepared[] }).prepared) ?? []
// what the player tells the package, as its own document would
const playerSays = (page: Page, type: string) => pluginPlayer(page)!.evaluate(([type, origin]) => { parent.postMessage({ type }, origin!) }, [type, PLUGIN_ORIGIN])
const NEXT_RELEASE = { uri: `${PLUGIN_SOURCE_ORIGIN}:2`, url: 'plugin-stream://stage2' }

test('a nested widget can load a subtitle and stop autoplay for just one episode in fullscreen', async ({ page }) => {
  await serve(page, [STAGE_PLUGIN, 'npm:@spec/subtitles-only'])
  await page.route(`${PLAYER_ORIGIN}/player.html`, route => route.fulfill({ contentType: 'text/html', body: framePage('widget.js') }))
  await page.route('https://widget.test/**', route => {
    const path = new URL(route.request().url()).pathname
    return path === '/' ? route.fulfill({ contentType: 'text/html', body: framePage('widget.js') }) : route.fulfill({ path: join(dir, path) })
  })
  await page.goto(ORIGIN + pluginWatchPath(1))
  const widget = page.frameLocator('.stage iframe').frameLocator('iframe').frameLocator('iframe')
  await widget.getByText('Fullscreen').click()
  await expect.poll(() => fullscreenElement(page)).toBe('stage')
  await widget.getByText('English').click()
  await expect(widget.locator('output')).toContainText('Plugin subtitle line')
  const source = pluginFrame(page)
  await widget.getByText('Play').click()
  await widget.getByText('Stop after episode').click()
  await expect(widget.locator('output')).toHaveText('Ended')
  await expect(page.locator('.up-next.offered')).toBeVisible()
  await page.locator('.up-next').click()
  await expect(page).toHaveURL(ORIGIN + pluginWatchPath(2))
  await expect(widget.locator('output')).toBeEmpty()
  expect(pluginFrame(page)).toBe(source)
  expect(await fullscreenElement(page)).toBe('stage')
  await widget.getByText('Play').click()
  await widget.getByText('End normally').click()
  await expect(page.locator('.up-next.counting')).toBeVisible()
})

test('Discord activity links join the host from a second tab and follow the playing episode', async ({ context, page }) => {
  test.setTimeout(60_000)
  await serve(page)
  await page.addInitScript(origin => {
    if (location.origin !== origin) return
    localStorage.setItem('stub.social.discord-party', 'on')
    localStorage.setItem('spec.social', JSON.stringify({ ready: true, activity: true, posts: [], asked: [] }))
  }, ORIGIN)
  const buttonUrl = (tab: Page) => tab.evaluate(() => {
    const entries = (window as unknown as { specActivities?: ({ buttons: { url: string }[] } | null)[] }).specActivities
    return entries?.at(-1)?.buttons[0]?.url
  })
  const path = pluginWatchPath(1)
  await page.goto(ORIGIN + path + '?plugins=' + STAGE_PLUGIN + '&private=hidden')
  await expect.poll(() => !!pluginPlayer(page)).toBe(true)
  expect(await buttonUrl(page)).toBeUndefined()
  await playerSays(page, 'play')
  await expect(page.locator('body')).toHaveAttribute('data-party', 'host')
  await expect.poll(() => buttonUrl(page)).toMatch(/^https:\/\/stage\.test\/party\?plugins=npm:@spec\/stage-player#/)
  const card = await page.evaluate(() => {
    const entries = (window as unknown as { specActivities: import('@banou/social').LiveActivity[] }).specActivities
    return entries.at(-1)!
  })
  expect(card.buttons?.[0]?.label).toBe('Join watch together')
  expect(card.titleLink).toBe(card.buttons?.[0]?.url)
  expect(card.link).toBe(card.titleLink)
  expect(card.link).not.toContain('private')
  const notice = page.locator('.stage [role="status"].party-arrival')
  await expect(notice).toBeEmpty()
  const guest = await context.newPage()
  await serve(guest)
  await page.bringToFront()
  await page.locator('.stage').evaluate(element => element.requestFullscreen())
  await guest.goto(card.titleLink!)
  await expect(guest.locator('body')).toHaveAttribute('data-party', 'guest')
  await expect(notice).toHaveText('Someone joined your watch party')
  await expect(notice).toBeVisible()
  expect(await fullscreenElement(page)).toBe('stage')
  await expect(notice).toHaveCSS('pointer-events', 'none')
  await expect(guest.locator('.party-arrival')).toHaveCount(0)
  await expect(guest).toHaveURL(ORIGIN + path, { timeout: 15_000 })
  await expect.poll(() => !!pluginPlayer(guest)).toBe(true)
  await playerSays(guest, 'play')
  await expect.poll(() => buttonUrl(guest)).toBe(ORIGIN + path)
  await playerSays(page, 'end')
  await expect(guest.locator('body')).toHaveAttribute('data-party', 'ended')
  await expect.poll(() => buttonUrl(page)).toBeUndefined()
})

// APP-1353: the next episode's release, prepared ahead over the real connection to the package. Each episode runs 40 s,
// so stub asks at 32 s, by its own clock once the player said 31.5 s, and once for that release.
test('a source package is asked once, as its player passes 80 percent, to prepare the release Next opens, in Chromium', async ({ browser }) => {
  test.setTimeout(60_000)
  const page = await browser.newPage({ viewport: VIEWPORT })
  try {
    await serve(page)
    await page.goto(`${ORIGIN}${pluginWatchPath(1)}`)
    const playerFrame = page.frameLocator('.stage iframe').locator('iframe')
    await expect.poll(async () => await pluginPlayer(page)?.evaluate(() => document.readyState).catch(() => null) ?? null, { timeout: 30_000 }).toBe('complete')
    await expect(playerFrame).toHaveAttribute('data-anime', 'true')
    await playerSays(page, 'play')
    await page.waitForTimeout(1_000)
    expect(await prepared(page), 'nothing asked at 18.5 s').toEqual([])
    await playerSays(page, 'late')
    await expect.poll(() => prepared(page), { message: 'asked at 32 s' }).toEqual([{ ...NEXT_RELEASE, loaded: true, answer: true }])
    await playerSays(page, 'beat')
    await page.waitForTimeout(1_000)
    expect(await prepared(page), 'and not again').toHaveLength(1)

    // the next episode's player, in the same package, for the one after it
    const first = pluginPlayer(page)!
    await page.locator('.stage .up-next').click()
    await nextPlayer(page, first)
    await expect(playerFrame).toHaveAttribute('data-anime', 'true')
    await playerSays(page, 'late')
    await expect.poll(() => prepared(page), { message: 'the next episode asks for the third' }).toEqual([
      { ...NEXT_RELEASE, loaded: true, answer: true },
      { uri: `${PLUGIN_SOURCE_ORIGIN}:3`, url: 'plugin-stream://stage3', loaded: true, answer: true },
    ])
  } finally {
    await page.close()
  }
})

test('a source package that could not prepare the next release is asked again at its player\'s next report, in Chromium', async ({ browser }) => {
  test.setTimeout(60_000)
  const page = await browser.newPage({ viewport: VIEWPORT })
  try {
    await serve(page)
    await page.addInitScript(() => { Object.assign(window, { stagePrepareRefusals: 1 }) })
    await page.goto(`${ORIGIN}${pluginWatchPath(1)}`)
    await expect.poll(async () => await pluginPlayer(page)?.evaluate(() => document.readyState).catch(() => null) ?? null, { timeout: 30_000 }).toBe('complete')
    await playerSays(page, 'late')
    await expect.poll(() => prepared(page)).toEqual([{ ...NEXT_RELEASE, loaded: true, answer: false }])
    await page.waitForTimeout(2_000)
    expect(await prepared(page), 'not before a report').toHaveLength(1)
    await playerSays(page, 'beat')
    await expect.poll(() => prepared(page), { message: 'asked again' }).toEqual([{ ...NEXT_RELEASE, loaded: true, answer: false }, { ...NEXT_RELEASE, loaded: true, answer: true }])
    await playerSays(page, 'beat')
    await page.waitForTimeout(1_000)
    expect(await prepared(page), 'and not once it could').toHaveLength(2)
  } finally {
    await page.close()
  }
})

// Both offers are due once it plays and both sit in one corner: Next must come after Skip Ending has gone, over the
// real connection to the package. Compared by the time each document stamps, since a frame two down cannot be
// sampled from the page in one instant.
test('Next episode comes after the player\'s Skip Ending has gone, for a file its ending closes, in Chromium', async ({ browser }) => {
  test.setTimeout(90_000)
  const page = await browser.newPage({ viewport: VIEWPORT })
  try {
    await serve(page)
    await page.addInitScript(() => { Object.assign(window, { stageEndingCloses: true }) })
    await page.goto(`${ORIGIN}${pluginWatchPath(1)}`)
    await expect(page.frameLocator('.stage iframe').frameLocator('iframe').locator('button.skip-chapter')).toBeVisible({ timeout: 30_000 })
    const nextAt = page.evaluate(() => new Promise<number>(resolve => {
      new MutationObserver((_, observer) => {
        if (!document.querySelector('.stage .up-next')) return
        observer.disconnect()
        resolve(Date.now())
      }).observe(document.body, { childList: true, subtree: true })
    }))
    await pluginPlayer(page)!.evaluate(() => { dispatchEvent(new KeyboardEvent('keydown', { key: 'k' })) })
    await expect(page.locator('.stage .up-next.offered')).toBeVisible()
    const goneAt = await pluginPlayer(page)!.evaluate(() => (window as unknown as { skipGoneAt?: number }).skipGoneAt)
    expect(goneAt, 'Skip Ending went').toBeDefined()
    expect(await nextAt).toBeGreaterThanOrEqual(goneAt!)
  } finally {
    await page.close()
  }
})

// Every frame from the call on, how far Next's row reaches into the player's Skip Ending while both are drawn, the
// offer fading out included until it is all but gone: stub times the offer from its report, a frame or so before the
// player's own clock starts.
const watchOverlap = async (page: Page) => {
  await page.evaluate(() => {
    const overlaps: number[] = []
    Object.assign(window, { overlaps })
    const tick = () => {
      const row = document.querySelector('.stage .up-next')?.parentElement
      const frame = document.querySelector<HTMLIFrameElement>('.stage iframe')
      const offer = frame?.contentDocument?.querySelector('button.skip-chapter')
      if (row && frame && offer && getComputedStyle(row).visibility === 'visible' && Number(getComputedStyle(offer).opacity) > 0.05) {
        const [next, inner, { top, left }] = [row.getBoundingClientRect(), offer.getBoundingClientRect(), frame.getBoundingClientRect()]
        const down = Math.min(next.bottom, inner.bottom + top) - Math.max(next.top, inner.top + top)
        const across = Math.min(next.right, inner.right + left) - Math.max(next.left, inner.left + left)
        if (down > 0 && across > 0) overlaps.push(Math.round(down))
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  return () => page.evaluate(() => (window as unknown as { overlaps: number[] }).overlaps)
}

// Both up, the player's real Skip Ending in its frame and Next on the page, by a seek into the last of an ending with a
// scene after it. Paused, so the offer runs its 6 s and goes, and Next comes down once it has faded out. With `waits`,
// on a player too short for both, Next is hidden until then instead.
const seekIntoTheEndingsLastSecond = async (page: Page, fullscreen: boolean, waits: boolean) => {
  await serve(page)
  await page.addInitScript(() => { Object.assign(window, { stageSceneAfterEnding: true }) })
  await page.goto(`${ORIGIN}${stageWatchPath(1)}`)
  const embed = page.frameLocator('.stage iframe')
  const button = embed.locator('button.full-screen')
  await button.waitFor({ state: 'attached', timeout: 30_000 })
  if (fullscreen) {
    await button.click()
    await expect.poll(() => fullscreenElement(page)).toBe('stage')
  }
  const player = page.frames().find(frame => frame.url().startsWith(`${ORIGIN}/embed.html?`))!
  const next = page.locator('.stage .up-next')
  const skip = embed.locator('button.skip-chapter')
  await expect(async () => {
    await player.evaluate(() => { (window as unknown as { seek: (time: number) => void }).seek(89.5) })
    await expect(next).toBeAttached({ timeout: 1_000 })
    await expect(skip).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  const overlaps = await watchOverlap(page)
  const clear = async () => {
    const [row, offer] = await Promise.all([next.boundingBox(), skip.boundingBox()])
    return offer!.y - (row!.y + row!.height)
  }
  if (waits) {
    await expect(next, 'Next waits for Skip Ending to go').toBeHidden()
    const music = await page.locator('.stage .music-trigger').boundingBox()
    await expect.poll(async () => (await skip.boundingBox())!.y - (music!.y + music!.height),
      { message: 'Skip Ending clears the music button' }).toBeGreaterThanOrEqual(4)
  } else await expect.poll(clear, { message: 'Next stands above Skip Ending' }).toBeGreaterThanOrEqual(4)
  await expect(skip).toBeHidden({ timeout: 8_000 })
  await expect(next).toBeVisible()
  const spaceAboveControls = async () => {
    const [row, controls] = await Promise.all([next.boundingBox(), embed.locator('.control-bar').boundingBox()])
    return controls!.y - (row!.y + row!.height)
  }
  await expect.poll(spaceAboveControls, { message: 'Next clears the seek bar after Skip Ending fades' }).toBeGreaterThanOrEqual(4)
  const offTheBottom = async () => {
    const [row, stage] = await Promise.all([next.boundingBox(), page.locator('.stage iframe').boundingBox()])
    return stage!.y + stage!.height - (row!.y + row!.height)
  }
  await expect.poll(offTheBottom, { message: 'Next returns to its row above the controls' }).toBeCloseTo(waits ? 124 : 80, 0)
  await next.click({ trial: true, timeout: 2_000 })
  expect(await overlaps(), 'never on a Skip Ending still drawn').toEqual([])
}

for (const [where, options, fullscreen, waits] of [
  ['at 390 px by touch', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, false, true],
  ['at 360 px by touch, where Next waits', { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true }, false, true],
  ['at 430 px with two rows of controls', { viewport: { width: 430, height: 844 }, hasTouch: true, isMobile: true }, false, true],
  ['at 431 px with one row of controls', { viewport: { width: 431, height: 844 }, hasTouch: true, isMobile: true }, false, false],
  ['at desktop width', { viewport: VIEWPORT }, false, false],
  ['in fullscreen', { viewport: VIEWPORT }, true, false],
] as const) {
  test(`Next episode stands clear of the player's Skip Ending ${where}, in Chromium`, async ({ browser }) => {
    test.setTimeout(90_000)
    const page = await browser.newPage(options)
    try {
      await seekIntoTheEndingsLastSecond(page, fullscreen, waits)
    } finally {
      await page.close()
    }
  })
}

// STUB-354: the player's box is drawn from the first frame, so the episode's row under it never moves as the player
// comes in. The show is held back until the row is up, and the row's top is read on every frame from then on, beside
// each layout shift Chrome counts on the box or the row, which also catches the page drawing one in the other's node.
// The app's header height and font are set, so the box and the row share the first screen as they do in the app, and
// Montserrat comes with the show's text, after the placeholders were drawn in the fallback font.
const holdTheShow = async (page: Page) => {
  await serve(page)
  const app = PAGE.replace('font-size: 62.5%', 'font-size: 62.5%; --stub-header-height: 7rem; font-family: Montserrat, system-ui, sans-serif')
  await page.route(`${ORIGIN}/watch/**`, route => route.fulfill({ contentType: 'text/html', body: app }))
  await page.addInitScript(() => {
    const rows: number[] = []
    const shifted: string[] = []
    Object.assign(window, { stageHoldMedia: true, rows, shifted })
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        for (const { node } of (entry as unknown as { sources: { node: Node | null }[] }).sources) {
          if (node instanceof Element && node.matches('.player-container, .watch-container > .watch-info')) shifted.push(node.className)
        }
      }
    }).observe({ type: 'layout-shift', buffered: true })
    const tick = () => {
      const top = document.querySelector('.watch-container > .watch-info')?.getBoundingClientRect().top
      if (top !== undefined && rows.at(-1) !== Math.round(top)) rows.push(Math.round(top))
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}
const shifted = (page: Page) => page.evaluate(() => (window as unknown as { shifted: string[] }).shifted)
const box = (page: Page) => page.evaluate(() => {
  const rect = document.querySelector('.watch-container .player-container')?.getBoundingClientRect()
  return rect && [rect.top, rect.width, rect.height] as [top: number, width: number, height: number]
})

for (const [kind, path, player] of [
  ['stub\'s Crunchyroll player', stageWatchPath(1), '.stage .player-container > iframe'],
  ['a source package\'s player', pluginWatchPath(1), '.stage .player-container iframe'],
] as const) {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    test(`the player's box is there before ${kind}, and the row under it stays put as it comes, at ${viewport.width} px, in Chromium`, async ({ browser }) => {
      test.setTimeout(60_000)
      const page = await browser.newPage({ viewport })
      try {
        await holdTheShow(page)
        await page.goto(`${ORIGIN}${path}`)
        await expect(page.locator('.watch-container > .watch-info')).toBeVisible()
        const held = await box(page)
        expect(held?.[2], 'the box is held while the show loads').toBeGreaterThan(150)
        await addMontserrat(page)
        await page.evaluate(() => (window as unknown as { releaseMedia: () => void }).releaseMedia())
        await expect(page.locator(player)).toBeAttached({ timeout: 30_000 })
        await expect(page.locator('.watch-container .player-container')).toHaveCount(1)
        expect(await box(page), 'the player takes the box as it was').toEqual(held)
        await page.locator(player).contentFrame().locator('body').waitFor()
        expect(await page.evaluate(() => (window as unknown as { rows: number[] }).rows), 'the row never moved, its player\'s document in').toEqual([Math.round(held![0] + held![2])])
        expect(await shifted(page), 'no layout shift on the box or the row').toEqual([])
      } finally {
        await page.close()
      }
    })
  }
}

// the address names a release the episode does not hold, so once every source answered nothing is coming
for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`the player's box stays once the page knows no player is coming, and the row under it stays put, at ${viewport.width} px, in Chromium`, async ({ browser }) => {
    const page = await browser.newPage({ viewport })
    try {
      await holdTheShow(page)
      await page.goto(`${ORIGIN}${stageWatchPath(1).replace('cr:GSTAGE1', 'cr:GSTAGE9')}`)
      await expect(page.locator('.watch-container > .watch-info')).toBeVisible()
      const held = await box(page)
      expect(held?.[2], 'the box is held while the show loads').toBeGreaterThan(150)
      await expect(page.locator('.watch-container .player-container.holding'), 'loading').toHaveCount(1)
      await addMontserrat(page)
      await page.evaluate(() => (window as unknown as { releaseMedia: () => void }).releaseMedia())
      await expect(page.locator('.media-title')).toHaveText('Spec Stage')
      await expect(page.locator('.watch-container .player-container.holding'), 'the page knows').toHaveCount(0)
      await page.evaluate(() => new Promise(requestAnimationFrame).then(() => new Promise(requestAnimationFrame)))
      expect(await page.evaluate(() => (window as unknown as { rows: number[] }).rows), 'the row never moved').toEqual([Math.round(held![0] + held![2])])
      expect(await box(page), 'the box as it was').toEqual(held)
      expect(await shifted(page), 'no layout shift on the box or the row').toEqual([])
    } finally {
      await page.close()
    }
  })
}

const launchFirefox = async () => {
  const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH
  const installed = browsers && existsSync(browsers) ? readdirSync(browsers).find(name => name.startsWith('firefox-')) : undefined
  const executablePath = process.env.FIREFOX_PATH ?? (installed && join(browsers!, installed, 'firefox', 'firefox'))
  test.skip(!executablePath || !existsSync(executablePath), 'no Firefox installed')
  return firefox.launch({ executablePath, firefoxUserPrefs: { 'media.volume_scale': '0.0' } })
}

const connectWebKit = async (): Promise<Browser> => {
  test.skip(!process.env.PW_WEBKIT_WS, 'no WebKit server (PW_WEBKIT_WS)')
  return webkit.connect(process.env.PW_WEBKIT_WS!)
}

// STUB-358: `f` on the page itself, with no player's frame focused, fullscreens the stage and gives the player the
// keys, so its own `f` leaves again and each press is heard once. Typed in a text field, as the header's search box
// is, with Ctrl or Cmd, which are the browser's find, or once the player has gone, it fullscreens nothing.
const fOnThePage = async (page: Page, path: string, gone: string, button: Locator, player: () => Frame | undefined) => {
  await serve(page)
  await page.goto(`${ORIGIN}${path}`)
  await expect(button).toBeAttached({ timeout: 30_000 })
  await page.evaluate(() => { document.body.prepend(Object.assign(document.createElement('input'), { type: 'text', className: 'search' })) })
  const search = page.locator('input.search')
  // clicked into, as a person types in it: until a click, Playwright's keys in Firefox can reach a page whose tab Firefox
  // does not count as focused, though the page reads hasFocus() as true, and its fullscreen is then refused as "not in
  // the currently focused tab" (Firefox 151 and 157, about half the runs, 2026-12-18)
  await search.click()
  await page.keyboard.press('f')
  await expect(search).toHaveValue('f')
  await search.blur()
  await page.keyboard.press('Control+f')
  await page.keyboard.press('Meta+f')
  await page.waitForTimeout(500)
  expect(await fullscreenElement(page), 'f in a text field, or with Ctrl or Cmd, fullscreens nothing').toBe(null)

  await page.keyboard.press('f')
  await expect.poll(() => fullscreenElement(page), { message: 'f on the page fullscreens the stage' }).toBe('stage')
  await expect(button, 'the player is told the stage is fullscreen').toHaveAttribute('aria-pressed', 'true')
  // pressed until heard, as a package's player takes them a round trip later
  await expect.poll(async () => {
    await page.keyboard.press('m')
    return heard(player())
  }, { message: 'the player takes the keys' }).toContain('m')
  expect(await heard(player()), 'and never heard the page\'s f').not.toContain('f')
  await page.keyboard.press('f')
  await expect.poll(() => fullscreenElement(page), { message: 'its own f leaves fullscreen' }).toBe(null)
  await expect(button, 'the player is told the stage left fullscreen').toHaveAttribute('aria-pressed', 'false')
  await page.waitForTimeout(500)
  expect(await fullscreenElement(page), 'and nothing fullscreens the stage again').toBe(null)

  await page.evaluate(address => history.pushState(null, '', address), gone)
  await expect(page.locator('.stage iframe')).toHaveCount(0)
  // the frame goes at the render, the player's fullscreen once the effects after it ran
  await page.evaluate(() => new Promise(requestAnimationFrame).then(() => new Promise(requestAnimationFrame)))
  await page.keyboard.press('f')
  await page.waitForTimeout(500)
  expect(await fullscreenElement(page), 'f with no player fullscreens nothing').toBe(null)
}

for (const [journey, path, gone, button, player] of [
  ['', stageWatchPath(1), stageWatchPath(1).replace('cr:GSTAGE1', 'cr:GSTAGE9'), (page: Page) => page.frameLocator('.stage iframe').locator('button.full-screen'), (page: Page) => page.frames().find(frame => frame.url().startsWith(`${ORIGIN}/embed.html?`))],
  [' for a plugin two frames down', pluginWatchPath(1), pluginWatchPath(1).replace(`${PLUGIN_SOURCE_ORIGIN}:1`, `${PLUGIN_SOURCE_ORIGIN}:9`), (page: Page) => page.frameLocator('.stage iframe').frameLocator('iframe').locator('button.full-screen'), pluginPlayer],
] as const) {
  const name = `f on the page fullscreens the stage and gives the player the keys, but not typed, with Ctrl or Cmd, or with no player${journey}`
  const run = (page: Page) => fOnThePage(page, path, gone, button(page), () => player(page))
  test(`${name}, in Chromium`, async ({ browser }) => {
    test.setTimeout(60_000)
    const page = await browser.newPage({ viewport: VIEWPORT })
    try {
      await run(page)
    } finally {
      await page.close()
    }
  })
  for (const [engine, launch] of [['Firefox', launchFirefox], ['WebKit', connectWebKit]] as const) {
    test(`${name}, in ${engine}`, async () => {
      test.setTimeout(60_000)
      const browser = await launch()
      try {
        await run(await browser.newPage({ viewport: VIEWPORT }))
      } finally {
        await browser.close()
      }
    })
  }
}

for (const [journey, run] of [['', fullscreenAcrossEpisodes], [' for a plugin two frames down', pluginAcrossEpisodes]] as const) {
  test(`the stage stays fullscreen across a next episode, and its player takes the keys${journey}, in Chromium`, async ({ browser }) => {
    test.setTimeout(90_000)
    const page = await browser.newPage({ viewport: VIEWPORT })
    try {
      await run(page)
    } finally {
      await page.close()
    }
  })

  test(`the same${journey} in Firefox`, async () => {
    test.setTimeout(90_000)
    const browser = await launchFirefox()
    try {
      await run(await browser.newPage({ viewport: VIEWPORT }))
    } finally {
      await browser.close()
    }
  })

  test(`the same${journey} in WebKit`, async () => {
    test.setTimeout(90_000)
    const browser = await connectWebKit()
    try {
      await run(await browser.newPage({ viewport: VIEWPORT }))
    } finally {
      await browser.close()
    }
  })
}

test('music identification is manual, can repeat and releases the tab on cancel and episode change', async ({ page }) => {
  test.setTimeout(65_000)
  await serve(page)
  await page.setViewportSize({ width: 360, height: 760 })
  await page.addInitScript(() => {
    if (window.top !== window) return
    // The tab picker is the only browser permission replaced. Record an oscillator disconnected from the speakers.
    let handle: string | undefined
    Object.defineProperty(navigator.mediaDevices, 'setCaptureHandleConfig', { value: (config: { handle?: string }) => { handle = config.handle } })
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: async () => {
      const context = new AudioContext()
      await context.resume()
      const sound = context.createOscillator()
      const node = context.createMediaStreamDestination()
      sound.connect(node)
      sound.start()
      const picture = document.createElement('canvas').captureStream().getVideoTracks()[0]!
      Object.defineProperty(picture, 'getSettings', { value: () => ({ displaySurface: 'browser' }) })
      Object.defineProperty(picture, 'getCaptureHandle', { value: () => ({ handle }) })
      const track = node.stream.getAudioTracks()[0]!
      const root = document.documentElement
      root.dataset.musicRequests = String(Number(root.dataset.musicRequests ?? 0) + 1)
      const stopped = track.stop.bind(track)
      track.stop = () => {
        if (track.readyState === 'ended') return
        stopped()
        sound.stop()
        void context.close()
        root.dataset.musicStopped = root.dataset.musicRequests!
      }
      return new MediaStream([picture, track])
    } })
  })
  await page.goto(ORIGIN + pluginWatchPath(1))
  await expect.poll(() => !!pluginPlayer(page)).toBe(true)
  const html = page.locator('html')
  const control = page.locator('.stage [data-music]')
  const trigger = control.getByRole('button', { name: 'Identify music' })
  await trigger.click()
  await expect(control).toContainText('Shazam')
  await expect(html).not.toHaveAttribute('data-music-requests', /.+/)
  await expect(html).not.toHaveAttribute('data-music-install', /.+/)
  const share = control.getByRole('button', { name: 'Share tab audio' })
  await share.click()
  await expect(control).toContainText('Listening')
  await expect(html).toHaveAttribute('data-music-requests', '1')
  await expect(html).toHaveAttribute('data-music-install', 'pending')
  await expect(html).not.toHaveAttribute('data-music-stopped', '1')
  await control.getByRole('button', { name: 'Cancel' }).click()
  await expect(html).toHaveAttribute('data-music-stopped', '1')
  await expect(html).toHaveAttribute('data-music-install', 'cancelled')
  await expect(html).not.toHaveAttribute('data-music-connected', 'yes')
  await share.click()
  await expect(control.getByRole('link', { name: 'Shazam' })).toHaveAttribute('href', 'https://www.shazam.com/track/123', { timeout: 18_000 })
  await expect(html).toHaveAttribute('data-music-install', 'added')
  await expect(html).toHaveAttribute('data-music-stopped', '2')
  await expect(html).toHaveAttribute('data-music-closed', 'yes')
  await expect(html).toHaveAttribute('data-music-scans', '1')
  const player = await page.locator('.stage .player-container').boundingBox()
  const panel = await control.locator('.music-panel').boundingBox()
  expect(panel!.x).toBeGreaterThanOrEqual(player!.x)
  expect(panel!.x + panel!.width).toBeLessThanOrEqual(player!.x + player!.width + 1)
  expect(panel!.y + panel!.height).toBeLessThanOrEqual(player!.y + player!.height + 1)
  await page.keyboard.press('Escape')
  const song = control.getByRole('button', { name: 'Test tune · Test artist' })
  await expect(song).toBeFocused()
  await song.click()
  await share.click()
  await expect(html).toHaveAttribute('data-music-requests', '3')
  await expect(html).toHaveAttribute('data-music-scans', '2', { timeout: 18_000 })
  await expect(html).toHaveAttribute('data-music-closed', 'yes')
  await expect(html).toHaveAttribute('data-music-stopped', '3')
  await expect(song).toBeVisible()
  await share.click()
  await expect(html).toHaveAttribute('data-music-requests', '4')
  await page.evaluate(path => history.pushState(null, '', path), pluginWatchPath(2))
  await expect(html).toHaveAttribute('data-music-stopped', '4')
  await expect(html).toHaveAttribute('data-music-scans', '2')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(song).toHaveCount(0)
})

test('the built-in player asks only its own frame for a sample and honours a refusal in fullscreen', async ({ page }) => {
  await serve(page)
  await page.goto(ORIGIN + stageWatchPath(1))
  const frame = page.frameLocator('.stage iframe')
  await frame.locator('button.full-screen').click()
  await expect.poll(() => fullscreenElement(page)).toBe('stage')
  const control = page.locator('.stage [data-music]')
  await control.getByRole('button', { name: 'Identify music' }).click()
  await control.getByRole('button', { name: 'Listen', exact: true }).click()
  await expect(frame.locator('html')).toHaveAttribute('data-requested', 'evaluation')
  await expect(page.locator('html')).not.toHaveAttribute('data-music-install', /.+/)
  await expect(page.locator('html')).not.toHaveAttribute('data-music-connected', 'yes')
  await expect(control.getByRole('button', { name: 'Listen', exact: true })).toBeVisible()
  expect(await fullscreenElement(page)).toBe('stage')
})

for (const [kind, path] of [['built-in', stageWatchPath(1)], ['source package', pluginWatchPath(1)]] as const) {
  test(`the miniplayer keeps one ${kind} frame through browsing, a drag, Back and Expand`, async ({ page }) => {
    await serve(page)
    await page.addInitScript(() => { Object.assign(window, { stageMini: [] }) })
    await page.setViewportSize({ width: 1260, height: 760 })
    const route = ORIGIN + path + '?t=12'
    await page.goto(route)
    const player = () => kind === 'built-in' ? page.frames().find(frame => frame.url().startsWith(ORIGIN + '/embed.html?')) : pluginPlayer(page)
    await expect.poll(() => !!player()).toBe(true)
    const frame = player()!
    if (kind === 'source package') await playerSays(page, 'play')
    const dock = page.getByRole('region', { name: 'Miniplayer' })
    const shrink = page.getByRole('button', { name: 'Miniplayer', exact: true })
    await expect(shrink).toBeEnabled()
    await shrink.click()
    await expect(page).toHaveURL(ORIGIN + '/search')
    await expect(dock).toBeVisible()
    await expect(page).toHaveTitle('Browse - Stub')
    expect(player()).toBe(frame)
    const drag = dock.getByRole('button', { name: 'Move miniplayer' })
    const initial = (await dock.boundingBox())!
    const grip = (await drag.boundingBox())!
    await page.mouse.move(grip.x + 15, grip.y + 15)
    await page.mouse.down()
    await page.mouse.move(grip.x - 185, grip.y - 85, { steps: 4 })
    await page.mouse.up()
    expect((await dock.boundingBox())!.x).toBeCloseTo(initial.x - 200, 0)
    await drag.press('ArrowRight')
    expect((await dock.boundingBox())!.x).toBeGreaterThan(initial.x - 200)
    const next = page.getByRole('link', { name: 'Browse list' })
    await next.focus()
    await page.keyboard.press('f')
    expect(await fullscreenElement(page)).toBeNull()
    await next.click()
    await expect(page).toHaveURL(ORIGIN + '/list')
    expect(player()).toBe(frame)
    await page.setViewportSize({ width: 360, height: 650 })
    await expect.poll(async () => {
      const rect = (await dock.boundingBox())!
      return rect.x >= 0 && rect.x + rect.width <= 360 && rect.y >= 0 && rect.y + rect.height <= 650
    }).toBe(true)
    const expand = dock.getByRole('button', { name: 'Expand miniplayer' })
    if (kind === 'source package') {
      await playerSays(page, 'watched')
      await expect.poll(() => page.evaluate(() => (window as unknown as { stageMini: unknown[] }).stageMini)).toEqual([{ progress: 1 }])
    }
    await page.goBack()
    await expect(page).toHaveURL(ORIGIN + '/search')
    await expand.click()
    await expect(page).toHaveURL(route)
    await expect(dock).toHaveCount(0)
    expect(player()).toBe(frame)
    await shrink.click()
    await expect(dock).toBeVisible()
    if (kind === 'source package') {
      await playerSays(page, 'beat')
      expect(await page.evaluate(() => (window as unknown as { stageMini: unknown[] }).stageMini)).toEqual([{ progress: 1 }])
    }
    const search = page.getByRole('textbox', { name: 'Search' })
    await search.fill('typing with a player')
    await dock.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(search).toBeFocused()
    await expect(page.locator('.stage iframe')).toHaveCount(0)
    await expect.poll(() => frame.isDetached()).toBe(true)
    await expect(page).toHaveURL(ORIGIN + '/search')
  })
}

test('the miniplayer survives Back and Forward but releases the frame before reading', async ({ page }) => {
  await serve(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const path = ORIGIN + pluginWatchPath(1)
  await page.goto(path)
  await expect.poll(() => !!pluginPlayer(page)).toBe(true)
  const frame = pluginPlayer(page)!
  const shrink = page.getByRole('button', { name: 'Miniplayer', exact: true })
  const dock = page.locator('[data-miniplayer]')
  await page.evaluate(() => { document.documentElement.dir = 'rtl' })
  await shrink.click()
  await expect(dock).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(path)
  await expect(shrink).toBeVisible()
  expect(pluginPlayer(page)).toBe(frame)
  await page.goForward()
  await expect(dock).toBeVisible()
  expect(pluginPlayer(page)).toBe(frame)
  await page.getByRole('link', { name: 'Browse list' }).click()
  await page.getByRole('link', { name: 'Read', exact: true }).click()
  await expect.poll(() => frame.isDetached()).toBe(true)
  await expect(dock).toHaveCount(0)
  await page.goBack()
  await expect(dock).toHaveCount(0)
})

test('another episode replaces the miniplayer exactly once, without holding onto its old frame', async ({ page }) => {
  await serve(page)
  await page.goto(ORIGIN + pluginWatchPath(1))
  await expect.poll(() => !!pluginPlayer(page)).toBe(true)
  const frame = pluginPlayer(page)!
  const shrink = page.getByRole('button', { name: 'Miniplayer', exact: true })
  await shrink.click()
  await page.getByRole('link', { name: 'Another episode' }).click()
  await expect(page).toHaveURL(ORIGIN + stageWatchPath(2))
  await expect.poll(() => frame.isDetached()).toBe(true)
  await expect(page.locator('.stage iframe')).toHaveCount(1)
  await expect(page.locator('.stage iframe')).toHaveAttribute('src', /GSTAGE2/)
  await expect(page.locator('[data-miniplayer]')).toHaveCount(0)
})

test('a manual watch party cannot keep playing another episode under its browsing page', async ({ page }) => {
  await serve(page)
  await page.addInitScript(() => { Object.assign(window, { stageMini: [] }) })
  await page.goto(ORIGIN + pluginWatchPath(1))
  const shrink = page.getByRole('button', { name: 'Miniplayer', exact: true })
  await expect(shrink).toBeEnabled()
  await page.evaluate(() => (window as unknown as { stageCreateParty: () => Promise<void> }).stageCreateParty())
  await expect(page.locator('body')).toHaveAttribute('data-party', 'host')
  await expect(shrink).toHaveCount(0)
  await expect(page.locator('.stage iframe')).toHaveCount(1)
})

test('Watch and the miniplayer bar follow the built-in palette while the player keeps light controls', async ({ page }) => {
  await serve(page)
  await page.goto(ORIGIN + stageWatchPath(1))
  await page.addStyleTag({ content: ':root { --stub-text: #1c1c21; --stub-surface: #ffffff; --stub-muted: #555761; --stub-edge: #aaaab0; --stub-control: #f6f6f4; --stub-header-height: 6rem; }' })
  const shrink = page.getByRole('button', { name: 'Miniplayer', exact: true })
  await expect(shrink).toBeEnabled()
  await expect(page.locator('.episode-title').first()).toHaveCSS('color', 'rgb(28, 28, 33)')
  await expect(page.locator('.episode-info > .media-title')).toHaveCSS('color', 'rgb(85, 87, 97)')
  await expect(page.locator('.episode-step.next')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(page.locator('.stage')).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(shrink).toHaveCSS('background-color', 'rgb(246, 246, 244)')
  await shrink.click()
  const dock = page.locator('[data-miniplayer]')
  await expect(dock).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(dock.getByRole('button', { name: 'Move miniplayer' })).toHaveCSS('color', 'rgb(28, 28, 33)')
  await expect(dock.locator('.stage')).toHaveCSS('color', 'rgb(255, 255, 255)')
})

test('a larger interface cannot cover the miniplayer controls with the header', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await serve(page)
  await page.goto(ORIGIN + stageWatchPath(1))
  await page.evaluate(() => {
    const bar = document.createElement('header')
    bar.style.cssText = 'position:fixed; inset:0 0 auto; height:48px;'
    document.body.prepend(bar)
  })
  await page.getByRole('button', { name: 'Miniplayer', exact: true }).click()
  const move = page.getByRole('button', { name: 'Move miniplayer' })
  await move.waitFor()
  await move.press('Shift+ArrowUp')
  await move.evaluate(el => {
    for (let i = 0; i < 50; i++) el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
  })
  await expect.poll(async () => (await move.boundingBox())!.y).toBe(56)
  await page.locator('header').first().evaluate(el => { el.style.height = '84px' })
  await expect.poll(async () => (await move.boundingBox())!.y).toBe(92)
})

test('the offline list shortcut stays reachable above the dock on a phone', async ({ page }) => {
  await serve(page)
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto(ORIGIN + pluginWatchPath(1))
  await expect.poll(() => !!pluginPlayer(page)).toBe(true)
  const player = pluginPlayer(page)
  await page.getByRole('button', { name: 'Miniplayer', exact: true }).click()
  await expect(page.locator('[data-miniplayer]')).toBeVisible()
  await page.context().setOffline(true)
  const list = page.locator('[data-offline-banner] a')
  await expect(list).toBeVisible()
  await list.click({ timeout: 4_000 })
  await expect(page).toHaveURL(ORIGIN + '/list')
  expect(pluginPlayer(page)).toBe(player)
  await page.context().setOffline(false)
  await expect(list).toHaveCount(0)
})
