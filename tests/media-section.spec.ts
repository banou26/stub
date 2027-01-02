import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import preact from '@preact/preset-vite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { build } from 'vite-plus'

import { drawMontserrat } from './montserrat'
import { NO_SOCIAL_ACCESS } from './social-access'

// Where a home row's cards sit needs layout, which linkedom does not have. So this builds
// tests/media-section.tsx with the app's JSX setup and measures the real row, empty and filled.

const ROOT = join(import.meta.dirname, '..')
const poppins = [500, 700].map(weight => ({
  weight: String(weight),
  data: readFileSync(join(ROOT, 'node_modules/@fontsource/poppins/files', `poppins-latin-${weight}-normal.woff2`)).toString('base64'),
}))
const ORIGIN = 'http://row.test'
// the app's own root font size and reset (src/index.tsx)
const PAGE = `<!doctype html>
<style>
  html { font-size: 62.5%; }
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #0f0f0f; color: #fff; font-size: 1.6rem; }
</style>
<body><div id="row"></div><script type="module" src="/page.js"></script></body>`

let dir: string

test.beforeAll(async () => {
  test.setTimeout(120_000)
  dir = mkdtempSync(join(tmpdir(), 'stub-media-section-'))
  await build({
    configFile: false,
    root: ROOT,
    publicDir: false,
    logLevel: 'error',
    plugins: [preact({ jsxImportSource: '@emotion/react' }), {
      name: 'spec-fake-social',
      enforce: 'pre',
      resolveId: (source, importer) => source === '@fkn/lib/packages' && importer?.includes('/@banou/social/') ? join(ROOT, 'tests/fake-social.ts') : undefined,
    }],
    build: { outDir: dir, rollupOptions: { input: join(ROOT, 'tests/media-section.tsx'), output: { entryFileNames: 'page.js' } } },
  })
})

test.afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => route.abort())
  await page.route(`${ORIGIN}/**`, route => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/graphql') return route.fulfill({ json: { data: { media: null } } })
    return pathname === '/'
      ? route.fulfill({ contentType: 'text/html', body: PAGE })
      : route.fulfill({ path: join(dir, pathname) })
  })
})

const draw = (page: Page, count: number, typed = false, overrides: object[] = []) =>
  page.evaluate(args => (window as unknown as { draw: (count: number, typed: boolean, overrides: object[]) => void }).draw(...args), [count, typed, overrides] as const)

// the row's own box, and its first card's, or the first placeholder standing in for it
const measure = async (page: Page, count: number) => {
  await draw(page, count)
  const first = page.locator(count ? '.category-item' : '.list-container > .pending > *').first()
  await first.waitFor()
  const box = async (element: ReturnType<Page['locator']>) => {
    const { x, y, width, height } = (await element.boundingBox())!
    return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
  }
  return { row: await box(page.locator('.list-container')), first: await box(first) }
}

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`at ${width} wide, an empty home row holds its first card's place and its own height until the cards land`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto(`${ORIGIN}/`)
    await page.waitForFunction(() => 'draw' in window)
    const empty = await measure(page, 0)
    const filled = await measure(page, 3)
    expect(filled.first.height, 'the control: a card was measured').toBeGreaterThan(0)
    expect(empty).toEqual(filled)
  })
}

const poster = (title: string, color: string) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="250" height="350"><rect width="250" height="350" fill="${color}"/></svg>`
  return { titles: [{ title }], covers: [{ url: 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'), color }] }
}

for (const [width, height, cardWidth] of [[1440, 900, 250], [390, 844, 150]] as const) {
  test(`at ${width} wide, a home card's tag and title stay legible over the artwork without moving`, async ({ page }) => {
    await drawMontserrat(page)
    await page.addInitScript(faces => {
      for (const { data, weight } of faces) {
        document.fonts.add(new FontFace('Poppins', Uint8Array.from(atob(data), c => c.charCodeAt(0)), { weight }))
      }
    }, poppins)
    await page.setViewportSize({ width, height })
    await page.goto(`${ORIGIN}/`)
    await page.waitForFunction(() => 'draw' in window)
    await page.addStyleTag({ content: 'body { font-family: Montserrat, system-ui, sans-serif; }' })
    const cards = page.locator('.category-item')
    const samples = [
      poster('The Wind Rises', '#508fe0'),
      { ...poster('A Long Journey Through the City of the Hundred Islands', '#e06353'), episodeCount: 24 },
      poster('Woodlands Moonlight Memories', '#ffffff'),
    ]
    const layout = () => cards.evaluateAll(cards => cards.map(card => {
      const { x, y, width, height } = card.querySelector('.information')!.getBoundingClientRect()
      return [x, y, width, height]
    }))
    await draw(page, 4, false, samples)
    await expect(cards).toHaveCount(4)
    await page.evaluate(() => document.fonts.ready)
    const untagged = await layout()
    await expect(page.locator('.kind-tag'), 'the control: no format named, no tag').toHaveCount(0)
    await draw(page, 4, true, samples)
    await expect(cards.locator('.kind-tag')).toHaveText(['Movie', 'Series', 'Series'])
    await expect(cards.nth(3).locator('.kind-tag')).toHaveCount(0)
    expect(await layout()).toEqual(untagged)
    await expect(cards.nth(1).locator('.count')).toHaveText('24 EPS')
    await expect(cards.nth(1).locator('.count')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    const captions = await cards.evaluateAll(cards => cards.slice(0, 3).map(card => {
      const box = card.getBoundingClientRect()
      const tag = card.querySelector('.kind-tag')!.getBoundingClientRect()
      const title = card.querySelector('.title-text')!
      const text = title.getBoundingClientRect()
      const style = getComputedStyle(title)
      const count = card.querySelector('.count')?.getBoundingClientRect()
      return {
        width: box.width,
        inside: tag.left > box.left && tag.right < box.right && tag.top > box.top && tag.bottom <= text.top
          && (!count || text.bottom <= count.top) && (count ?? text).bottom < box.top + box.height / 2,
        leading: parseFloat(style.lineHeight) / parseFloat(style.fontSize),
        font: style.fontFamily.split(',')[0],
        weight: style.fontWeight,
        tracking: style.letterSpacing,
        lines: Math.round(text.height / parseFloat(style.lineHeight)),
        lastLine: Math.floor(text.bottom - box.top - 2),
      }
    }))
    expect(captions[1]!.lines).toBe(3)
    for (const caption of captions) {
      expect(caption).toMatchObject({ width: cardWidth, inside: true })
      expect(caption.leading).toBeCloseTo(1.07, 2)
      expect(caption).toMatchObject({ font: 'Poppins', weight: '700', tracking: 'normal' })
    }

    // The top still shows the artwork's hue. The lower half is the original solid colour.
    for (const [index, channel] of [[0, 2], [1, 0]] as const) {
      const { data, width, height } = PNG.sync.read(await cards.nth(index).screenshot())
      const at = (y: number) => 4 * (Math.floor(height * y) * width + Math.floor(width / 4))
      const top = at(.05), bottom = at(.8)
      expect(data[bottom + channel]).toBe(224)
      expect(data[top + channel]).toBeLessThan(data[bottom + channel])
      expect(data[top + channel] - data[top + 2 - channel]).toBeGreaterThan(35)
    }
    const tag = (await cards.first().locator('.kind-tag').boundingBox())!
    await page.mouse.click(tag.x + tag.width / 2, tag.y + tag.height / 2)
    expect(await page.evaluate(() => (window as unknown as { visited: string[] }).visited.at(-1)), 'a click on the tag opens the card').toMatch(/^\/media\//)

    // Sample just beside the last line on white art. White lettering needs a gray level of 118 or less for 4.5:1.
    expect(captions[2]!.lines).toBe(3)
    const pale = PNG.sync.read(await cards.nth(2).screenshot())
    const pixel = 4 * (captions[2]!.lastLine * pale.width + 3)
    expect(pale.data[pixel]).toBeLessThanOrEqual(118)
  })
}

// Start each hover with the previous poster back in its slot.
const hover = async (page: Page, index: number) => {
  await page.mouse.move(0, 0, { steps: 4 })
  await expect(page.locator('.title-hovercard')).toHaveCount(0)
  const { x, y, width, height } = (await page.locator('.category-item').nth(index).boundingBox())!
  await page.mouse.move(x + width / 2, y + height / 2, { steps: 4 })
  await page.mouse.move(x + width / 2 + 10, y + height / 2 + 10, { steps: 4 })
}

const strip = { url: ORIGIN + '/art/strip.svg' }
const scene = { url: ORIGIN + '/art/scene.svg' }
const completeShow = {
  ...poster('Show 2', '#cc88ff'), genres: ['Adventure'], episodeCount: 12,
  trailers: [{ uri: 'yt:preview0001', url: 'https://www.youtube.com/watch?v=preview0001' }],
}
const backdrop = (width: number, height: number, edges = false) => ({
  contentType: 'image/svg+xml',
  body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="navy"/>
    ${edges ? '<rect width="8%" height="100%" fill="red"/><rect x="92%" width="8%" height="100%" fill="lime"/>' : ''}
  </svg>`,
})

const drawPreviews = async (page: Page, shows: object[], markStrip = false) => {
  const images = new Set<string>()
  const details: string[] = []
  await page.emulateMedia({ reducedMotion: 'reduce' })
  page.on('request', request => {
    if (request.resourceType() === 'image') images.add(request.url())
    if (request.url() === ORIGIN + '/graphql') details.push(request.postDataJSON().variables.input.uri)
  })
  await page.route(scene.url, route => route.fulfill(backdrop(1280, 720, true)))
  await page.route(strip.url, route => route.fulfill(backdrop(3800, 800, markStrip)))
  await page.goto(ORIGIN)
  await page.waitForFunction(() => 'draw' in window)
  await draw(page, 4, true, shows)
  return { images, details }
}

// Filling the whole card with a 16:9 scene would crop off both coloured bands.
const expectSceneEdges = async (page: Page) => {
  const preview = page.locator('.title-hovercard')
  await expect(preview).toBeVisible()
  await expect.poll(async () => {
    const { data, width, height } = PNG.sync.read(await preview.screenshot())
    const at = (x: number) => 4 * (Math.floor(height * .35) * width + Math.floor(width * x))
    const left = at(.04), right = at(.96)
    return { redLeft: data[left] - data[left + 1] > 150, greenRight: data[right + 1] - data[right] > 150 }
  }).toEqual({ redLeft: true, greenRight: true })
}

for (const [image, name] of [[scene, '16:9 scene'], [strip, 'wide strip']] as const) {
  test(`hover artwork keeps a single ${name} in frame above the caption`, async ({ page }) => {
    const { images, details } = await drawPreviews(page, [{}, {}, { ...completeShow, banners: [image] }], true)
    await hover(page, 2)
    await expectSceneEdges(page)
    await expect.poll(() => details).toEqual(image === strip ? ['ag:(anilist:2)'] : [])
    expect([...images]).toEqual([image.url])
  })
}

test('hover artwork centers an uncropped portrait in either text direction', async ({ page }) => {
  await drawPreviews(page, [completeShow])
  await hover(page, 0)
  const image = page.locator('[data-preview-art]')
  await expect(image).toBeVisible()
  for (const direction of ['ltr', 'rtl']) {
    const { offset, ratio } = await image.evaluate((element, dir) => {
      const parent = element.parentElement!
      parent.dir = dir
      const frame = parent.getBoundingClientRect(), rect = element.getBoundingClientRect()
      return { offset: rect.left + rect.width / 2 - frame.left - frame.width / 2, ratio: rect.width / rect.height }
    }, direction)
    expect(ratio).toBeCloseTo(250 / 350, 2)
    expect(offset).toBeCloseTo(0, 1)
  }
})

test('hover artwork looks beyond a single strip even with complete metadata and keeps both edges of the scene', async ({ page }) => {
  await page.clock.install()
  await page.route(ORIGIN + '/graphql', route => {
    const { uri } = route.request().postDataJSON().variables.input
    return route.fulfill({ json: { data: { media: { uri, banners: [strip, scene] } } } })
  })
  const { images, details } = await drawPreviews(page, [{}, {}, { ...completeShow, banners: [strip] }])
  const card = page.locator('.category-item').nth(2)
  await expect(card).toHaveCSS('background-image', /data:image/)
  const portrait = await card.evaluate(el => getComputedStyle(el).backgroundImage)
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 500))
  await hover(page, 2)
  await page.clock.runFor(60)
  expect([...images, ...details]).toEqual([])
  await page.clock.resume()
  const preview = card.locator('.title-hovercard')
  await expect(preview).toBeVisible()
  await expect.poll(() => details).toEqual(['ag:(anilist:2)'])
  await expect(preview.locator('[data-preview-art]')).toHaveAttribute('src', scene.url)
  await expectSceneEdges(page)
  await page.mouse.move(0, 0)
  await expect(preview).toHaveCount(0)
  await expect(card).toHaveCSS('background-image', portrait)
})

test('hover artwork ignores a better scene that arrives after switching cards', async ({ page }) => {
  const late = { url: ORIGIN + '/art/late.svg' }
  const held = Promise.withResolvers<void>()
  await page.route(late.url, async route => {
    await held.promise
    await route.fulfill(backdrop(1920, 1080))
  })
  await drawPreviews(page, [
    { ...poster('First', '#cc88ff'), banners: [strip, late] },
    { ...poster('Second', '#ccbbaa'), banners: [strip, scene] },
  ])
  const preview = page.locator('.title-hovercard')
  try {
    const [pending] = await Promise.all([page.waitForRequest(late.url, { timeout: 5000 }), hover(page, 0)])
    await hover(page, 1)
    await expect(preview.locator('[data-preview-art]')).toHaveAttribute('src', scene.url)
    held.resolve()
    await (await pending.response())?.finished()
    await expectSceneEdges(page)
    await expect(preview.locator('.title')).toHaveText('Second')
  } finally { held.resolve() }
})

test('only the expanded poster asks for details and plays its resolved trailer muted', async ({ page }) => {
  const reads: string[] = []
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route(ORIGIN + '/graphql', route => {
    const { variables } = route.request().postDataJSON()
    const uri = variables.input.uri
    reads.push(uri)
    return route.fulfill({ json: { data: { media: {
      uri, type: 'TV', episodeCount: 12, genres: ['Adventure', 'Mystery'], banners: [],
      trailers: [{ uri: 'yt:preview0001', url: 'https://www.youtube.com/watch?v=preview0001' }],
    } } } })
  })
  await page.route('https://ftube.fkn.app/embed/**', route => route.fulfill({
    contentType: 'text/html',
    body: `<script>addEventListener('message', ({data}) => {
      const event = JSON.parse(data)
      if (event.event === 'listening') parent.postMessage({event:'onReady'}, '*')
      if (event.func === 'playVideo') parent.postMessage({event:'onStateChange',info:1}, '*')
    })</script>`,
  }))
  await page.goto(ORIGIN)
  await page.waitForFunction(() => 'draw' in window)
  await draw(page, 5, true)
  expect(reads).toEqual([])
  await hover(page, 2)
  const preview = page.locator('.title-hovercard')
  await expect(preview.locator('.episodes')).toHaveText('12 Episodes')
  await expect(preview.locator('.genres')).toHaveText('Adventure · Mystery')
  await expect(preview.locator('iframe')).toHaveAttribute('src', /\/embed\/preview0001\?.*autoplay=1&mute=1/)
  await expect(preview.locator('iframe')).toHaveCSS('opacity', '1')
  expect(reads).toEqual(['ag:(anilist:2)'])
  await page.mouse.move(0, 0)
  await expect(page.locator('.title-hovercard, iframe[src*="ftube.fkn.app/embed/"]')).toHaveCount(0)
})

test('a late adult rating folds an unrated poster before its trailer loads', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const embeds: string[] = []
  const reads: string[] = []
  await page.route(ORIGIN + '/graphql', route => {
    const { uri } = route.request().postDataJSON().variables.input
    reads.push(uri)
    return route.fulfill({ json: { data: { media: {
      uri, isAdult: true, type: 'TV', episodeCount: 12, genres: [], banners: [],
      trailers: [{ uri: 'yt:preview0001', url: 'https://www.youtube.com/watch?v=preview0001' }],
    } } } })
  })
  await page.route('https://ftube.fkn.app/embed/**', route => {
    embeds.push(route.request().url())
    return route.fulfill({ contentType: 'text/html', body: '' })
  })
  await page.goto(ORIGIN)
  await page.waitForFunction(() => 'draw' in window)
  await draw(page, 5, true)
  await hover(page, 2)
  await expect.poll(() => reads).toEqual(['ag:(anilist:2)'])
  await expect(page.locator('[data-expanded], .title-hovercard')).toHaveCount(0)
  expect(embeds).toEqual([])
})

test('Home shows a count on the poster and a name in the preview only with profile access', async ({ page }) => {
  const reads: string[] = []
  await page.route('https://graphql.anilist.co/**', route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, OPTIONS' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const { variables } = route.request().postDataJSON()
    reads.push(variables.name + '/' + variables.type)
    const lists = [{ entries: [{ mediaId: 1, status: 'COMPLETED' }] }]
    return route.fulfill({ headers, json: { data: { MediaListCollection: { lists } } } })
  })
  await page.goto(ORIGIN)
  await page.waitForFunction(() => 'draw' in window)
  const allow = (on: boolean) => page.evaluate(value => localStorage.setItem('spec.social', JSON.stringify(value)),
    { ...NO_SOCIAL_ACCESS, friends: true, friendLinks: on ? ['anilist.co'] : [] })
  await allow(false)
  await draw(page, 4, true)
  const card = page.locator('.category-item').nth(1)
  const count = card.getByRole('img', { name: '1 friend', exact: true })
  await expect(card).toBeVisible()
  await expect(page.locator('[data-friends]')).toHaveCount(0)
  expect(reads).toEqual([])
  await allow(true)
  await expect(count).toBeVisible()
  await expect(page.locator('[data-friends]')).toHaveCount(1)
  await expect(card).not.toContainText('Lex')
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 850 })
    await expect(card).toHaveCSS('width', width === 390 ? '150px' : '250px')
    await expect(count).toBeInViewport({ ratio: 1 })
    const tag = (await card.locator('.kind-tag').boundingBox())!
    const friends = (await count.boundingBox())!
    expect(friends.y).toBeGreaterThanOrEqual(tag.y + tag.height)
    const title = (await card.locator('.title-text').boundingBox())!
    expect(friends.y).toBeGreaterThanOrEqual(title.y + title.height)
  }
  await hover(page, 1)
  await expect(page.locator('[data-friends="preview"]')).toContainText('Lex')
  await allow(false)
  await expect(page.locator('[data-friends]')).toHaveCount(0)
  expect(reads).toEqual(['lex/ANIME'])
})

test('a home card\'s hover card tags it as the card does, its lines where an untagged one has them', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${ORIGIN}/`)
  await page.waitForFunction(() => 'draw' in window)
  await draw(page, 4, true)
  const shownOn = async (index: number) => {
    await hover(page, index)
    // offsetTop, which the card's opening scale leaves alone
    return page.locator('.title-hovercard').evaluate(card => ({
      tag: card.querySelector('.kind-tag')?.textContent ?? null,
      description: card.querySelector<HTMLElement>('.description')!.offsetTop,
    }))
  }
  const shown = [await shownOn(0), await shownOn(1), await shownOn(2), await shownOn(3)]
  expect(shown.map(({ tag }) => tag)).toEqual(['Movie', 'Series', 'Series', null])
  expect(shown.map(({ description }) => description)).toEqual(Array(4).fill(shown[3]!.description))
})

test('a narrow window keeps the whole expanded card and its tag on screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${ORIGIN}/`)
  await page.waitForFunction(() => 'draw' in window)
  await draw(page, 4, true)
  await hover(page, 0)
  const preview = page.locator('.title-hovercard')
  await expect.poll(() => preview.evaluate(card => card.getBoundingClientRect().width)).toBeGreaterThan(350)
  await expect(preview).toBeInViewport({ ratio: 1 })
  await expect(preview.locator('.kind-tag')).toBeInViewport({ ratio: 1 })
  // Compare both rectangles in one animation frame.
  expect(await preview.evaluate(card => {
    const tag = card.querySelector('.kind-tag')!.getBoundingClientRect()
    const line = card.querySelector('.top')!.getBoundingClientRect()
    return tag.top >= line.top && tag.bottom <= line.bottom
  }), 'the tag sits on its count\'s line').toBe(true)
})

// The owner's answer of 2026-12-13 (APP-1188): the round arrow beside a row's heading sits halfway between the capitals'
// middle and the small letters', in a script that has small letters, and on the capitals' middle as before in one that
// has none. Measured on the heading's own Montserrat glyphs, with the page's language as stub sets it on <html>
const arrowIn = (page: Page, lang: string) => page.evaluate(lang => {
  document.documentElement.lang = lang
  const link = document.querySelector('h2.title a')!
  const range = document.createRange()
  range.selectNodeContents(link.firstChild!)
  const line = range.getBoundingClientRect()
  const style = getComputedStyle(link)
  const context = document.createElement('canvas').getContext('2d')!
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  const baseline = line.top + context.measureText('H').fontBoundingBoxAscent
  const more = link.querySelector('.more')!
  const circle = more.getBoundingClientRect()
  return {
    circle: (circle.top + circle.bottom) / 2,
    capitals: baseline - context.measureText('H').actualBoundingBoxAscent / 2,
    small: baseline - context.measureText('x').actualBoundingBoxAscent / 2,
    size: parseFloat(style.fontSize),
    translate: getComputedStyle(more).translate,
    family: document.fonts.check(`${style.fontWeight} ${style.fontSize} Montserrat`) && style.fontFamily,
  }
}, lang)

for (const [width, height, nudge] of [[1440, 900, 1.8], [390, 844, 1.08]] as const) {
  test(`at ${width} wide, a row heading's arrow sits halfway between its capitals and its small letters, ${nudge} px under its place in Japanese`, async ({ page }) => {
    await drawMontserrat(page)
    await page.setViewportSize({ width, height })
    await page.goto(`${ORIGIN}/`)
    await page.waitForFunction(() => 'draw' in window)
    await page.addStyleTag({ content: 'body { font-family: Montserrat, system-ui, sans-serif; }' })
    await draw(page, 3, true)
    await expect(page.locator('h2.title a .more')).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const english = await arrowIn(page, 'en')
    const japanese = await arrowIn(page, 'ja')
    expect(english.family, 'the control: drawn in Montserrat').toMatch(/^Montserrat/)
    expect(english.small - english.capitals, 'the control: the small letters\' middle is under the capitals\'').toBeGreaterThan(1)
    expect(english.circle - japanese.circle).toBeCloseTo(nudge, 1)
    expect(english.circle - japanese.circle).toBeCloseTo(english.size * 0.045, 2)
    expect(Math.abs(english.circle - (english.capitals + english.small) / 2), 'English: halfway').toBeLessThan(1)
    expect(Math.abs(japanese.circle - japanese.capitals), 'Japanese: on the capitals, as before').toBeLessThan(1)
  })
}

test('the arrow keeps its place in Japanese, Chinese, Korean, Arabic, Hebrew, Hindi and Thai, and moves in the languages with small letters', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${ORIGIN}/`)
  await page.waitForFunction(() => 'draw' in window)
  await draw(page, 3, true)
  await expect(page.locator('h2.title a .more')).toBeVisible()
  const moved = async (lang: string) => (await arrowIn(page, lang)).translate
  const kept = ['ja', 'zh-Hans', 'zh-Hant', 'ko', 'ar', 'he', 'hi', 'th']
  const nudged = ['en', 'en-GB', 'de', 'fr', 'es-419', 'pt-BR', 'ru', 'uk', 'el', 'vi', 'tr', 'pl', 'id', 'en-XA']
  for (const lang of kept) expect(await moved(lang), lang).toBe('none')
  for (const lang of nudged) expect(await moved(lang), lang).toBe('0px 1.8px')
})
