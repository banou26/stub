import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import preact from '@preact/preset-vite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite-plus'

import { catalogues, english, englishIn, LANGUAGE_KEY, offerEveryLanguage, PSEUDO } from './languages'

// HOR-1026 (stub in the viewer's language): the watch party's words in German, Japanese and the pseudo-language, which
// only a laid out page can show running past its box. So this builds tests/party-pages.tsx the way
// tests/party-grid.spec.ts builds its page, with every catalogue and the pseudo-language offered (tests/languages.ts).

const ROOT = join(import.meta.dirname, '..')
const ORIGIN = 'http://party.test'
const WATCH = '/watch/a/b'
const PAGE = '<!doctype html><html style="font-size: 62.5%"><style>*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; } :root { --stub-header-height: 6rem }</style><body style="background: #0f0f0f; color: #fff; font-size: 1.6rem; font-family: sans-serif"><div id="root"></div><script type="module" src="/page.js"></script>'

/** Each page, by its query: who this member is and how its party went (tests/party-grid-party.ts). */
const VIEWS = { host: 'view=host', guest: 'view=guest&as=me', joining: 'view=joining&as=me&join=pending', ended: 'view=ended&as=me', failed: 'view=failed&as=me&join=failed', idle: 'view=idle' }

let dir: string

test.beforeAll(async () => {
  test.setTimeout(120_000)
  dir = mkdtempSync(join(tmpdir(), 'stub-party-pages-'))
  const party = join(ROOT, 'src/party/index.ts')
  await build({
    configFile: false,
    root: ROOT,
    publicDir: false,
    logLevel: 'error',
    plugins: [
      offerEveryLanguage(),
      preact({ jsxImportSource: '@emotion/react' }),
      { name: 'party-on-the-page', load: id => id === party ? `export * from ${JSON.stringify(join(ROOT, 'tests/party-grid-party.ts'))}` : undefined },
      {
        name: 'party-social',
        enforce: 'pre',
        resolveId: (source, importer) => source === '@fkn/lib/packages' && importer?.includes('/@banou/social/') ? join(ROOT, 'tests', 'party-social.ts') : undefined,
      },
    ],
    build: { outDir: dir, rollupOptions: { input: join(ROOT, 'tests/party-pages.tsx'), output: { entryFileNames: 'page.js' } } },
  })
})

test.afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => route.abort())
  await page.route(`${ORIGIN}/**`, route => {
    const { pathname } = new URL(route.request().url())
    return pathname === WATCH ? route.fulfill({ contentType: 'text/html', body: PAGE }) : route.fulfill({ path: join(dir, pathname) })
  })
})

test('the owner passes and takes back the lead at phone width without losing the room', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto(`${ORIGIN}${WATCH}?${VIEWS.host}`)
  const person = page.locator('[data-member="ann"]')
  const makeLeader = person.getByRole('button', { name: 'Make leader' })
  await expect(makeLeader).toBeVisible()
  await makeLeader.focus()
  await page.keyboard.press('Enter')
  await expect(person.locator('.badge')).toHaveText('Leading')
  await expect(person.getByRole('button', { name: 'Kick' })).toBeVisible()
  const header = page.locator('header > button')
  await header.click()
  const menu = page.getByRole('dialog').filter({ has: page.locator('details') })
  await menu.locator('summary').click()
  const reclaim = menu.getByRole('button', { name: 'Take back control' })
  await expect(reclaim).toBeVisible()
  expect(await menu.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await reclaim.click()
  await expect(header).toContainText('Hosting')
  await expect(makeLeader).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
})

test('replacing all 200 messages in a busy watch party releases the previous rows', async ({ page }) => {
  test.setTimeout(90_000)
  await page.clock.install()
  await page.goto(`${ORIGIN}${WATCH}?${VIEWS.host}`)
  await page.locator('button.toggle').click()
  const lines = page.locator('.lines .line')
  await expect(lines.first()).toBeVisible()
  const devtools = await page.context().newCDPSession(page)
  await devtools.send('Performance.enable')
  const samples: { nodes: number, visible: number, bytes: number }[] = []
  try {
    for (let round = 0; round < 6; round++) {
      // Give nested controls their own render between replacements. The visible count
      // cannot detect an earlier tree held in memory by one of those controls.
      await page.clock.fastForward(30_000)
      for (let batch = 0; batch < 8; batch++) {
        await page.evaluate(offset => {
          const room = window as unknown as { specChat: (first: number, count: number) => void }
          room.specChat(offset, 25)
        }, round * 200 + batch * 25)
        await page.clock.runFor(40)
      }
      await expect(lines).toHaveCount(200)
      await expect(lines.last()).toContainText('Message ' + (round * 200 + 199))
      const visible = await page.locator('*').count()
      await devtools.send('HeapProfiler.collectGarbage')
      const { metrics } = await devtools.send('Performance.getMetrics')
      const value = (name: string) => metrics.find(metric => metric.name === name)!.value
      samples.push({ visible, nodes: value('Nodes'), bytes: value('JSHeapUsedSize') })
    }
    console.log('Party chat after collection', JSON.stringify(samples))
    expect(samples.at(-1)!.nodes).toBeLessThan(samples[1]!.nodes * 1.5)
  } finally {
    await devtools.detach()
  }
})

test('a Social friend becomes visible in an open room only after approval', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('spec.social', JSON.stringify({
    ready: true, activity: false, posts: [], asked: [], friends: false,
  })))
  await page.goto(`${ORIGIN}${WATCH}?${VIEWS.host}&friends`)
  const member = page.locator('[data-member="ann"]')
  const button = page.getByRole('button', { name: 'Show friends from Social' })
  await expect(button).toBeVisible()
  await expect(member.locator('img, .friend')).toHaveCount(0)
  await expect(member).toContainText('Alexandra')
  await button.click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { specPopups: string[] }).specPopups)).toEqual(['/embed/apps'])
  await expect(button).toHaveCount(0)
  await expect(member.locator('.name')).toHaveText('Lex')
  await expect(member.locator('.friend')).toHaveText('friend')
  await expect(member.locator('img')).toHaveJSProperty('naturalWidth', 8)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('spec.social')!))).toMatchObject({
    friends: true, activity: false, posts: [],
  })
})

/**
 * Draws `view` at `width` with the header's menu and the chat open, and returns its words (each text, the sentences
 * whose values are elements, and what a viewer reads in an attribute) and what runs past its box: the page, the menu,
 * the chat and the party page, beyond its content box or scrolling sideways.
 */
const drawn = async (page: Page, view: keyof typeof VIEWS, width: number) => {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`${ORIGIN}${WATCH}?${VIEWS[view]}`)
  const trigger = page.locator('header > button')
  await expect(trigger).toBeVisible()
  await expect(page.locator('.heading')).toBeVisible()
  // the chat first: a click outside the header's menu closes it
  if (view === 'host' || view === 'guest') {
    await page.locator('button.toggle').click()
    await expect(page.locator('.line.action').first()).toBeVisible()
  }
  if (view !== 'idle' && await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click()
  if (view !== 'idle') await expect(page.locator('[role="dialog"] .title')).toBeVisible()
  return page.evaluate(() => {
    const words: string[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) if (walker.currentNode.textContent!.trim()) words.push(walker.currentNode.textContent!.trim())
    for (const element of document.querySelectorAll('.can, .status, .line.action, .tally > span')) words.push(element.textContent!.trim())
    for (const element of document.querySelectorAll('[aria-label], [title], [placeholder]')) {
      for (const name of ['aria-label', 'title', 'placeholder']) if (element.getAttribute(name)) words.push(element.getAttribute(name)!)
    }
    const past: string[] = []
    const named = (element: Element) => `${element.tagName.toLowerCase()}.${[...element.classList].join('.')} "${element.textContent!.trim().slice(0, 40)}"`
    const boxes = [...document.querySelectorAll('[role="dialog"]'), document.querySelector('.heading')!.parentElement!]
    for (const box of boxes) {
      const style = getComputedStyle(box)
      const rect = box.getBoundingClientRect()
      const [left, right] = [rect.left + parseFloat(style.paddingLeft) - 1, rect.right - parseFloat(style.paddingRight) + 1]
      // a box that clips what is inside it, a name cut with an ellipsis or a list that scrolls down, is checked itself
      const clipped = (element: Element) => {
        for (let at = element.parentElement; at && at !== box; at = at.parentElement) if (getComputedStyle(at).overflowX !== 'visible') return true
        return false
      }
      for (const element of box.querySelectorAll('*')) {
        if (clipped(element)) continue
        const own = element.getBoundingClientRect()
        if (own.width && (own.right > right || own.left < left)) past.push(named(element))
        const scrolls = getComputedStyle(element).overflowX !== 'visible' && getComputedStyle(element).textOverflow !== 'ellipsis'
        if (scrolls && !['INPUT', 'SELECT'].includes(element.tagName) && element.scrollWidth > element.clientWidth + 1) past.push(`${named(element)} scrolls`)
      }
    }
    // the grants' first row is cut with an ellipsis as a member's name is, but a word of the page has no reason to be;
    // a table cell's scrollWidth leaves the cut out, the text's own box does not
    const everyone = document.querySelector('tbody tr:first-child th')
    if (everyone) {
      const text = document.createRange()
      text.selectNodeContents(everyone)
      if (text.getBoundingClientRect().right > everyone.getBoundingClientRect().right - parseFloat(getComputedStyle(everyone).paddingRight) + 1) past.push(`${named(everyone)} is cut`)
    }
    return { words, past, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }
  })
}

test.describe('in German, Japanese and the pseudo-language', () => {
  for (const language of [PSEUDO, 'de', 'ja']) {
    test(`${language}: the party's button, menu, page and chat run past nothing at 1440 and 390 px, with none of their words in English`, async ({ page }) => {
      test.setTimeout(120_000)
      await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
      const code = english()
      const translated = language === PSEUDO ? undefined : catalogues()[language]
      for (const width of [1440, 390]) {
        for (const view of Object.keys(VIEWS) as (keyof typeof VIEWS)[]) {
          const { words, past, overflow } = await drawn(page, view, width)
          await expect(page.locator('html')).toHaveAttribute('lang', language)
          expect.soft([overflow, past], `${view} at ${width} px`).toEqual([0, []])
          expect.soft(englishIn(words, code, translated), `${view} at ${width} px`).toEqual([])
        }
      }
    })
  }

  test('the control: in English the same reading finds the area\'s own words', async ({ page }) => {
    test.setTimeout(120_000)
    const found = new Set<string>()
    for (const view of Object.keys(VIEWS) as (keyof typeof VIEWS)[]) {
      const { words } = await drawn(page, view, 1440)
      for (const word of englishIn(words, english())) found.add(word)
    }
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    expect(found.size).toBeGreaterThan(60)
  })
})

// A watch party stays where it was when its host opens a chapter in stub's reader: the host's moves follow the
// router's address (src/components/party-sync.tsx), and a guest goes only where a nav or a state names
test('a host who opens a chapter in the reader moves no guest: no page and no scroll go out, a guest joining then is told the page before it, and the next page takes the party along', async ({ page }) => {
  await page.goto(`${ORIGIN}${WATCH}?view=reading`)
  const sent = () => page.evaluate(() => (window as unknown as { specSent: () => { t: string, path?: string }[] }).specSent()
    .filter(message => ['nav', 'scroll', 'state'].includes(message.t)).map(message => [message.t, message.path ?? null]))
  await expect.poll(sent, 'the control: the book\'s page goes out').toContainEqual(['nav', '/title/ag:(anilist:119257)'])
  const before = (await sent()).length
  await page.evaluate(() => (window as unknown as { specGo: (path: string) => Promise<void> }).specGo('/read/ag:(anilist:119257)/webtoon:en.2154-315'))
  await page.evaluate(() => document.dispatchEvent(new Event('scroll')))
  await page.waitForTimeout(1_500)
  expect((await sent()).slice(before), 'nothing goes out while the host reads').toEqual([])
  await page.evaluate(() => (window as unknown as { specJoin: () => void }).specJoin())
  await expect.poll(async () => (await sent()).slice(before), 'a joiner is told the book\'s page').toEqual([['state', '/title/ag:(anilist:119257)']])
  await page.evaluate(() => (window as unknown as { specGo: (path: string) => Promise<void> }).specGo('/title/ag:(anilist:105778)'))
  await expect.poll(sent, 'the next page takes the party along').toContainEqual(['nav', '/title/ag:(anilist:105778)'])
})

// A book's own reader address opens the host's own next chapter, which a guest's count would name otherwise. Mutation:
// read only a chapter's address as the reader.
test('a host who opens a book\'s own reader address moves no guest, as for a chapter', async ({ page }) => {
  await page.goto(`${ORIGIN}${WATCH}?view=reading`)
  const sent = () => page.evaluate(() => (window as unknown as { specSent: () => { t: string, path?: string }[] }).specSent()
    .filter(message => ['nav', 'scroll', 'state'].includes(message.t)).map(message => [message.t, message.path ?? null]))
  await expect.poll(sent, 'the control: the book\'s page goes out').toContainEqual(['nav', '/title/ag:(anilist:119257)'])
  const before = (await sent()).length
  await page.evaluate(() => (window as unknown as { specGo: (path: string) => Promise<void> }).specGo('/read/ag:(anilist:119257)'))
  await page.evaluate(() => document.dispatchEvent(new Event('scroll')))
  await page.waitForTimeout(1_500)
  expect((await sent()).slice(before), 'nothing goes out').toEqual([])
})

// HOR-1066: the owner renamed the button to make it smaller, so in no language may it grow past its old name
const BEFORE: Record<string, string> = {
  en: 'Watch together', de: 'Gemeinsam schauen', 'es-419': 'Ver juntos', fr: 'Regarder ensemble', it: 'Guarda insieme',
  ja: '一緒に見る', ko: '함께 보기', pl: 'Oglądaj razem', 'pt-BR': 'Assistir juntos', ru: 'Смотреть вместе',
  tr: 'Birlikte izle', 'zh-Hans': '一起看', 'zh-Hant': '一起看',
}

test('in every language the header\'s party button is no wider than it was as Watch together', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${ORIGIN}${WATCH}?${VIEWS.idle}`)
  const grown: Record<string, number> = {}
  for (const [language, before] of Object.entries(BEFORE)) {
    await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('lang', language)
    await expect(page.locator('header > button .label')).toBeVisible()
    const [now, then, twice] = await page.evaluate(before => {
      const button = document.querySelector('header > button')!
      const label = button.querySelector('.label')!
      return [label.textContent!, before, `${before} ${before}`].map(text => {
        label.textContent = text
        return button.getBoundingClientRect().width
      })
    }, before)
    // the control: a longer label does widen the button
    expect(twice, language).toBeGreaterThan(then!)
    if (now! > then! + 0.5) grown[language] = Math.round(now! - then!)
  }
  expect(grown).toEqual({})
})
