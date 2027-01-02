import type { BrowserContext, Frame, Page } from '@playwright/test'

import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite-plus'
import preact from '@preact/preset-vite'
import { widgetCatalogues } from '../scripts/widget-catalogues'

// Social and the catalogue transport are fixtures. The two real GraphQL documents,
// picker, shelf and Social protocol run inside a cross-origin isolated frame.
export const ROOT = join(import.meta.dirname, '..')

type Media = { id: number, title: { english: string | null, romaji: string | null, native: string | null }, coverImage: { extraLarge: string }, format: string, seasonYear: number | null }

/** The recorded answers: the picks a holder kept, and the works AniList found for the picker's searches. */
export const FIXTURE = JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/widget-picks/anilist.json'), 'utf8')) as { picks: [string, string][], media: Media[] }

/** Builds the page and the widget into a new directory, and answers it. */
export const buildHarness = async () => {
  const dir = mkdtempSync(join(tmpdir(), 'stub-widget-picks-'))
  await build({
    configFile: false,
    root: ROOT,
    publicDir: false,
    logLevel: 'error',
    build: { outDir: dir, emptyOutDir: false, target: 'esnext', rollupOptions: { input: join(ROOT, 'tests/widget-picks-host.ts'), output: { entryFileNames: 'host.js' } } },
  })
  await build({
    configFile: false,
    publicDir: false,
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    plugins: [widgetCatalogues, preact({ jsxImportSource: '@emotion/react' })],
    root: ROOT,
    logLevel: 'error',
    build: {
      outDir: dir, emptyOutDir: false, target: 'esnext',
      lib: { entry: join(ROOT, 'src/widget-picks/index.ts'), formats: ['es'], fileName: () => 'widget-picks.js' },
      rollupOptions: { output: { codeSplitting: false } },
    },
    resolve: { alias: {
      react: 'preact/compat', 'react-dom': 'preact/compat', 'react/jsx-runtime': 'preact/jsx-runtime',
      '../urql': join(ROOT, 'tests/widget-picks-client.ts'),
      '@fkn/lib/packages': join(ROOT, 'tests/widget-picks-packages.ts'),
    } },
  })
  return dir
}

/**
 * What the made hosts do now, changed between steps. `covers` names the cover files a card lists, in order,
 * `withoutCors` the files the picture host answers with no allow-origin, and `neverAnswers` those it never answers.
 */
export type Knobs = {
  coverFails: (file: string) => boolean, searchFails: boolean, booksUnavailable?: boolean, searchDelay: number, title?: (id: number) => string | undefined,
  unavailable?: boolean, detailDelay?: number, covers?: (file: string) => string[], withoutCors?: (file: string) => boolean,
  neverAnswers?: (file: string) => boolean,
}

export const knobsOf = (): Knobs => ({ coverFails: () => false, searchFails: false, searchDelay: 100 })

/** A request the page or the widget made, with what it sent. */
export type Seen = { host: string, path: string, method: string, headers: Record<string, string>, input?: { uri?: string, search?: string, categories?: string[], formats?: string[] } }

const PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"></head><body><script type="module" src="/host.js"></script></body></html>'
// the platform loads a package's entry as one module script in a sandbox document
const WIDGET_PAGE = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><script type="module" src="./widget-picks.js"></script></body></html>'

const SIZES: Record<string, number> = { small: 100, medium: 230, large: 460 }

/** A made cover for AniList's file `name` at `size`: a flat colour and two shapes, told apart by the work's id. */
export const madeCover = (name: string, size: string) => {
  const id = Number(/(\d+)-/.exec(name)?.[1] ?? 0)
  const hue = (id * 47) % 360
  const width = SIZES[size] ?? 230
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${Math.round(width * 1.42)}" viewBox="0 0 100 142">`
    + `<rect width="100" height="142" fill="hsl(${hue} 42% 40%)"/>`
    + `<circle cx="${32 + (id % 37)}" cy="50" r="22" fill="hsl(${(hue + 40) % 360} 55% 72%)"/>`
    + `<rect x="14" y="96" width="72" height="30" rx="4" fill="hsl(${(hue + 190) % 360} 35% 26%)"/></svg>`
}

/** What AniList answers a search: the recorded works whose titles hold every word of it, 8 at most. */
export const answerOf = (search: string): Media[] => {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  return FIXTURE.media.filter(one => words.every(word => [one.title.english, one.title.romaji, one.title.native].some(title => title?.toLowerCase().includes(word)))).slice(0, 8)
}

// Opaque origins deliberately unlike any provider in the app. The detail answer
// grows a different aggregate to prove the widget saves what Stub selected.
export const savedUri = (id: number) => `ag:(archive:run-${id},shelf:${id},third:${id})`
const editions = [
  { id: 970001, name: 'Orbit film', type: 'MOVIE', countryOfOrigin: 'US' },
  { id: 970002, name: 'Orbit series', type: 'TV', countryOfOrigin: 'GB' },
  { id: 970003, name: 'Orbit manga', type: 'MANGA', countryOfOrigin: 'JP' },
  { id: 970004, name: 'Orbit webtoon', type: 'MANGA', countryOfOrigin: 'KR' },
  { id: 970005, name: 'Orbit special', type: 'ONE_SHOT', countryOfOrigin: 'JP' },
  { id: 970006, name: 'Orbit marked', type: 'MANGA', countryOfOrigin: 'JP', isAdult: true },
]
const card = (id: number, details: boolean, override?: string, files: (file: string) => string[] = file => [file]) => {
  const edition = editions.find(row => row.id === id)
  if (edition) return {
    _id: String(id), uri: details ? savedUri(id) : `ag:(shelf:${id})`, titles: [{ title: edition.name }],
    handles: [], type: edition.type, isAdult: edition.isAdult, startDate: '2023-06-01', countryOfOrigin: edition.countryOfOrigin,
    shortDescriptions: [], covers: [], settled: true,
  }
  const recorded = FIXTURE.media.find(item => item.id === id)
  const old = FIXTURE.picks.find(([name]) => Number(/(\d+)-/.exec(name)?.[1]) === id)
  if (!old && !recorded) return null
  const title = override ?? old?.[1] ?? recorded?.title.english ?? recorded?.title.romaji
  const file = old?.[0] ?? recorded?.coverImage.extraLarge.split('/').pop()
  return {
    _id: String(id), uri: details ? savedUri(id) : `ag:(shelf:${id})`, titles: [{ title }], handles: [],
    type: recorded?.format ?? 'TV', seasonYear: recorded?.seasonYear, shortDescriptions: [], settled: true,
    covers: file ? files(file).map(name => ({ url: `https://s4.anilist.co/test/medium/${name}` })) : [],
  }
}

const ISOLATED = { 'cross-origin-embedder-policy': 'require-corp' }

/** Answers every request of `context` as described above. */
export const wire = (context: BrowserContext, dir: string, seen: Seen[], knobs: Knobs) => context.route('**/*', async (route) => {
  const request = route.request()
  const url = new URL(request.url())
  const input = url.pathname === '/catalogue' ? request.postDataJSON()?.variables?.input as Seen['input'] : undefined
  seen.push({ host: url.host, path: url.pathname, method: request.method(), headers: await request.allHeaders(), input })
  if (url.host === 'social.test') {
    const headers = { ...ISOLATED, 'cross-origin-opener-policy': 'same-origin' }
    return url.pathname === '/host.js'
      ? route.fulfill({ headers: { ...headers, 'content-type': 'text/javascript' }, body: readFileSync(join(dir, 'host.js')) })
      : route.fulfill({ headers: { ...headers, 'content-type': 'text/html' }, body: PAGE })
  }
  if (url.host === 'widget.test') {
    const headers: Record<string, string> = { ...ISOLATED, 'cross-origin-resource-policy': 'cross-origin' }
    if (url.searchParams.has('csp')) headers['content-security-policy'] = "img-src 'self' data: blob:"
    if (url.pathname === '/catalogue') {
      const { operationName } = request.postDataJSON() as { operationName: string }
      if (operationName === 'SearchMediaPage' && input?.search) {
        if (knobs.searchFails) return route.abort('internetdisconnected')
        await new Promise(resolve => setTimeout(resolve, knobs.searchDelay))
        const books = input.formats?.includes('MANGA')
        if (books && knobs.booksUnavailable) return route.fulfill({ headers, json: { data: {
          mediaPage: { settled: true, nodes: [], searchUnavailable: true },
        } } })
        const hits = input.search === 'late' ? (books ? [{ id: 970006 }] : [])
          : input.search === 'orbit' && !input.categories
          ? editions.filter(row => books ? input.formats?.includes(row.type) : ['MOVIE', 'TV'].includes(row.type))
          : books ? [] : answerOf(input.search)
        return route.fulfill({ headers, json: { data: { mediaPage: {
          settled: true, nodes: hits.map(({ id }) => ({
            ...card(id, false, undefined, knobs.covers),
            ...input.search === 'late' && { isAdult: null, titles: [{ title: 'Unrated' }] },
          })),
        } } } })
      }
      if (operationName === 'GetMediaDetails' && input?.uri) {
        if (knobs.detailDelay) await new Promise(resolve => setTimeout(resolve, knobs.detailDelay))
        const id = Number(/(?:shelf|anilist|third):(\d+)/.exec(input.uri)?.[1])
        const media = knobs.unavailable ? null : card(id, true, knobs.title?.(id), knobs.covers)
        return route.fulfill({ headers, json: { data: { media } } })
      }
      return route.abort()
    }
    return url.pathname === '/widget-picks.js'
      ? route.fulfill({ headers: { ...headers, 'content-type': 'text/javascript' }, body: readFileSync(join(dir, 'widget-picks.js')) })
      : route.fulfill({ headers: { ...headers, 'content-type': 'text/html' }, body: WIDGET_PAGE })
  }
  if (url.host === 's4.anilist.co') {
    const [size = '', name = ''] = url.pathname.split('/').slice(-2)
    const origin = request.headers().origin
    // as the host answered on 2026-12-13: the asking origin allowed, and no Cross-Origin-Resource-Policy
    const cors: Record<string, string> = origin ? { 'access-control-allow-origin': origin, vary: 'origin' } : {}
    if (knobs.coverFails(name)) return route.fulfill({ status: 404, headers: cors, body: '' })
    // a route left unhandled holds its request open, so the picture fires neither load nor error
    if (knobs.neverAnswers?.(name)) return
    // the picture with no allow-origin for the widget, as images.justwatch.com answered a poster on 2026-12-18. It names
    // another origin since Playwright adds the asking one to a fulfilled answer that names none (its issue 12929)
    if (knobs.withoutCors?.(name)) {
      return route.fulfill({ headers: { 'access-control-allow-origin': 'https://elsewhere.test', vary: 'origin', 'content-type': 'image/svg+xml' }, body: madeCover(name, size) })
    }
    return route.fulfill({ headers: { ...cors, 'content-type': 'image/svg+xml' }, body: madeCover(name, size) })
  }
  return route.abort('blockedbyclient')
})

/** The widget's document in `page`. */
export const frameOf = (page: Page): Frame => {
  const frame = page.frames().find(one => one.url().startsWith('https://widget.test/'))
  if (!frame) throw new Error('no widget frame')
  return frame
}

/** Waits until the widget drew, its pictures came or failed, and Social's frame has stopped changing height. */
export const settle = async (page: Page) => {
  await page.waitForFunction(() => document.querySelector('iframe')?.contentWindow !== null)
  await page.frameLocator('iframe').locator('[data-state]').first().waitFor()
  const frame = frameOf(page)
  await frame.evaluate(() => Promise.all([...document.images].map(image => image.complete ? Promise.resolve() : new Promise(done => { image.onload = image.onerror = done }))))
  let last = ''
  let still = 0
  for (let round = 0; round < 60; round++) {
    const now = await page.evaluate(() => JSON.stringify((window as unknown as { harness: { heights: number[] } }).harness.heights))
    still = now === last && now !== '[]' ? still + 1 : 0
    if (still === 2) return frame
    last = now
    await page.waitForTimeout(120)
  }
  throw new Error(`the widget's frame never settled: ${last}`)
}

/** Opens the made page with `query` (see tests/widget-picks-host.ts) and waits for the widget to settle. */
export const openWidget = async (page: Page, query: Record<string, string | number> = {}) => {
  await page.goto(`https://social.test/?${new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)]))}`)
  return settle(page)
}

/** What the made page recorded. */
export type Harness = { calls: string[], heights: number[], opened: string[], saves: number, writes: unknown[], failSaves: boolean, panel: { data: unknown, height: number } }

export const harnessOf = (page: Page) => page.evaluate(() => {
  const { calls, heights, opened, saves, writes, failSaves, panel } = (window as unknown as { harness: Harness }).harness
  return { calls, heights, opened, saves, writes, failSaves, panel } as Harness
})
