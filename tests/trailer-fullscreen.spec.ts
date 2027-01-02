import type { Locator } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { build } from 'vite-plus'

const ROOT = join(import.meta.dirname, '..')
const ORIGIN = 'http://trailer-fs.test'
const PAGE = `<!doctype html><html style="color-scheme: dark; font-size: 62.5%; --inline-end: right;"><head><meta charset="utf-8"><meta name="color-scheme" content="dark"><style>*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}body{margin:0;font-size:1.6rem;background:#0f0f0f;color:#fff;font-family:sans-serif}.hidden{display:none!important}</style></head><body><script type="module" src="/page.js"></script></body></html>`
const EMBED = `<!doctype html><body style="margin:0;background:#18202c"><script>
addEventListener('message', event => {
  const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data
  if (data && data.event === 'listening') parent.postMessage(JSON.stringify({ event: 'onReady' }), '*')
})
</script></body>`

const MEDIA = {
  _id: 'cl:1',
  uri: 'ag:(anilist:1)',
  origin: 'ag',
  id: '1',
  handles: [],
  titles: [{ title: 'Frieren', language: 'en', score: 1 }],
  descriptions: [{ language: 'en', description: 'A journey after the quest.' }],
  covers: [],
  banners: [],
  trailers: [{ uri: 'yt:trailer0000', origin: 'yt', id: 'trailer0000', url: 'https://www.youtube.com/watch?v=trailer0000' }],
  categories: ['ANIME'],
  type: 'TV',
  status: 'FINISHED',
  season: 'FALL',
  seasonYear: 2023,
  startDate: '2023-09-29',
  duration: 24,
  studios: ['Madhouse'],
  sourceMaterial: 'MANGA',
  genres: ['Fantasy'],
  tags: ['Travel'],
  relations: [],
  episodeCount: 2,
  settled: true,
  episodes: [],
}

const VIRTUAL_MODULES: Record<string, string> = {
  '\0spec:urql': `
    const media = ${JSON.stringify(MEDIA)};
    export const useSubscription = ({ query, pause }) => {
      const name = query?.definitions?.[0]?.name?.value;
      if (!pause && name === 'GetMediaDetails') return [{ data: { media }, operation: { variables: { input: { uri: media.uri } } } }];
      return [{}];
    };
    export const useMutation = () => [{}, async () => ({})];
  `,
  '\0spec:worker': `
    const noop = async () => undefined;
    export const handleRequest = noop;
    export const openOfflineList = async () => ({ read: async () => [], close: noop });
    export const registerRemoteSource = noop;
    export const unregisterRemoteSource = noop;
    export const configureRemoteSource = noop;
    export const openRemoteSettings = noop;
    export const closeRemoteSettings = noop;
    export const remoteAccount = noop;
    export const remoteCheck = noop;
    export const remotePicker = noop;
    export const remotePlayer = noop;
    export const fetchRemoteChapters = noop;
    export const finishSourceCheck = noop;
    export const selectRemoteRelease = noop;
    export const fetchRemoteCatalogItems = noop;
    export const runRemoteCatalogAction = noop;
    export const findRemoteSubtitles = noop;
    export const loadRemoteSubtitle = noop;
    export const selectRemoteSubtitle = noop;
    export const exportAnswers = noop;
    export const exportAsks = noop;
    export const graphCounts = noop;
    export const traceGraph = noop;
    export const traceAnswer = noop;
    export const trackerCheck = noop;
    export const trackerFocused = noop;
    export const trackingDevice = noop;
    export const exportList = noop;
    export const openRewind = noop;
    export const clearTrackingHistory = noop;
    export const importTrackingHistory = noop;
    export const searchScene = noop;
    export const fetchPerson = noop;
    export const fetchPersonCreditsPage = noop;
    export const fetchImdbTitleCredits = noop;
    export const readChapter = noop;
  `,
  '\0spec:sessions': `
    export const trackerSignInChoices = { read: () => undefined, watch: () => () => {} };
    export const isSiteConnected = () => false;
  `,
  '\0spec:status': `
    export const recordTrackerAnswers = () => {};
    export const siteStatuses = { record: () => {}, read: () => undefined, watch: () => () => {} };
  `,
  '\0spec:friends': `
    export const MediaFriends = () => null;
  `,
  '\0spec:tracking': `
    export default () => null;
  `,
  '\0spec:browse': `
    export const BrowseSources = () => null;
  `,
}

const VIEWPORTS = [
  { name: 'desktop 16:10', width: 1440, height: 900, rtl: false },
  { name: 'ultrawide', width: 1600, height: 700, rtl: false },
  { name: 'mobile', width: 390, height: 844, rtl: false },
  { name: 'desktop RTL', width: 1440, height: 900, rtl: true },
] as const

const overlaps = async (a: Locator, b: Locator) => {
  const [boxA, boxB] = await Promise.all([a.boundingBox(), b.boundingBox()])
  if (!boxA || !boxB) throw new Error('Expected both elements to have bounding boxes')
  return !(
    boxA.x + boxA.width <= boxB.x + 0.5
    || boxB.x + boxB.width <= boxA.x + 0.5
    || boxA.y + boxA.height <= boxB.y + 0.5
    || boxB.y + boxB.height <= boxA.y + 0.5
  )
}

let dir: string

test.beforeAll(async () => {
  test.setTimeout(120_000)
  dir = mkdtempSync(join(tmpdir(), 'stub-trailer-fs-'))
  const workerPath = join(ROOT, 'src', 'worker')
  const sessionsPath = join(ROOT, 'src', 'tracking', 'site-sessions')
  const statusPath = join(ROOT, 'src', 'tracking', 'site-status')
  const friendsPath = join(ROOT, 'src', 'components', 'media-friends')
  const trackingPath = join(ROOT, 'src', 'components', 'media-tracking')
  const browsePath = join(ROOT, 'src', 'router', 'home', 'browse-sources')
  await build({
    configFile: join(ROOT, 'vite.config.ts'),
    root: ROOT,
    publicDir: false,
    logLevel: 'error',
    plugins: [
      {
        name: 'trailer-fs-stubs',
        enforce: 'pre',
        resolveId: (source, importer) => {
          if (source === 'urql') return '\0spec:urql'
          if (!importer) return undefined
          const target = resolve(dirname(importer), source)
          if (target === workerPath) return '\0spec:worker'
          if (target === sessionsPath) return '\0spec:sessions'
          if (target === statusPath) return '\0spec:status'
          if (target === friendsPath) return '\0spec:friends'
          if (target === trackingPath) return '\0spec:tracking'
          if (target === browsePath) return '\0spec:browse'
          return undefined
        },
        load: id => VIRTUAL_MODULES[id],
      },
    ],
    build: { outDir: dir, emptyOutDir: true, rollupOptions: { input: join(ROOT, 'tests/trailer-fullscreen.tsx'), output: { entryFileNames: 'page.js' } } },
  })
})

test.afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

for (const { name, width, height, rtl } of VIEWPORTS) {
  test(`trailer enters fullscreen cleanly without cropping or closing the modal on ${name}`, async ({ page }) => {
    let embedRequests = 0
    await page.route('**/*', route => route.abort())
    await page.route('https://ftube.fkn.app/embed/**', route => {
      embedRequests++
      return route.fulfill({ contentType: 'text/html', body: EMBED })
    })
    await page.route(`${ORIGIN}/**`, route => {
      const { pathname } = new URL(route.request().url())
      return pathname === '/'
        ? route.fulfill({ contentType: 'text/html', body: PAGE })
        : route.fulfill({ path: join(dir, pathname) })
    })

    await page.setViewportSize({ width, height })
    await page.goto(`${ORIGIN}/${rtl ? '?rtl=1' : ''}`)

    const modal = page.locator('.modal')
    const trailer = page.locator('.trailer')
    const controls = trailer.locator('.player-controls')
    const closeBtn = modal.locator('button.close')
    const iframe = trailer.locator('iframe[title="Trailer"]')
    const fsButton = controls.locator('button.fullscreen')
    const playbackBtn = controls.locator('button.playback')
    const muteBtn = controls.locator('button.volume-icon')

    await expect(modal).toBeVisible()
    await expect(iframe).toBeVisible()
    await expect(playbackBtn).toHaveAttribute('aria-label', 'Pause trailer')
    await expect(muteBtn).toHaveAttribute('aria-label', 'Unmute')
    await expect(fsButton).toHaveAttribute('aria-label', 'Enter fullscreen')

    expect(await overlaps(controls, closeBtn), 'inline controls must not overlap modal Close button').toBe(false)
    expect(embedRequests).toBe(1)

    await iframe.evaluate(el => { (el as unknown as { __sameFrame?: boolean }).__sameFrame = true })

    await fsButton.click()
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.querySelector('.trailer'))).toBe(true)
    await expect(fsButton).toHaveAttribute('aria-label', 'Exit fullscreen')

    expect(await iframe.evaluate(el => (el as unknown as { __sameFrame?: boolean }).__sameFrame)).toBe(true)
    expect(embedRequests, 'entering fullscreen must not reload the embed iframe').toBe(1)

    const afterDisplay = await trailer.evaluate(el => getComputedStyle(el, '::after').display)
    expect(afterDisplay).toBe('none')

    const player = trailer.locator('.player')
    expect(await player.evaluate(el => getComputedStyle(el).borderRadius)).toBe('0px')

    const expectedWidth = Math.min(width, (height * 16) / 9)
    const expectedHeight = Math.min(height, (width * 9) / 16)
    const expectedX = (width - expectedWidth) / 2
    const expectedY = (height - expectedHeight) / 2
    const playerBox = (await player.boundingBox())!
    expect(Math.abs(playerBox.width - expectedWidth)).toBeLessThanOrEqual(1)
    expect(Math.abs(playerBox.height - expectedHeight)).toBeLessThanOrEqual(1)
    expect(Math.abs(playerBox.x - expectedX)).toBeLessThanOrEqual(1)
    expect(Math.abs(playerBox.y - expectedY)).toBeLessThanOrEqual(1)

    const controlsBox = (await controls.boundingBox())!
    expect(controlsBox.y).toBeGreaterThanOrEqual(0)
    expect(controlsBox.x).toBeGreaterThanOrEqual(0)
    expect(controlsBox.x + controlsBox.width).toBeLessThanOrEqual(width)
    if (rtl) {
      expect(Math.abs(controlsBox.x - 18)).toBeLessThanOrEqual(1)
    } else {
      expect(Math.abs(width - (controlsBox.x + controlsBox.width) - 18)).toBeLessThanOrEqual(1)
    }

    await playbackBtn.click()
    await expect(playbackBtn).toHaveAttribute('aria-label', 'Play trailer')
    await playbackBtn.click()
    await expect(playbackBtn).toHaveAttribute('aria-label', 'Pause trailer')
    await muteBtn.click()
    await expect(muteBtn).toHaveAttribute('aria-label', 'Mute')

    await fsButton.click()
    await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull()
    await expect(fsButton).toHaveAttribute('aria-label', 'Enter fullscreen')
    await expect(modal).toBeVisible()

    await fsButton.click()
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.querySelector('.trailer'))).toBe(true)
    await page.keyboard.press('Escape')
    await expect(modal, 'Escape while fullscreen must leave modal open').toBeVisible()
    // Chromium headless does not exit DOM fullscreen on synthetic CDP Escape, while Firefox and WebKit may.
    const stillFullscreen = await page.evaluate(() => document.fullscreenElement === document.querySelector('.trailer'))
    if (stillFullscreen) {
      await fsButton.click()
    }
    await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull()
    await expect(modal, 'modal stays open after leaving fullscreen').toBeVisible()
    await expect(fsButton).toHaveAttribute('aria-label', 'Enter fullscreen')

    await page.keyboard.press('Escape')
    await expect(modal, 'Escape outside fullscreen closes modal').toHaveCount(0)
  })
}
