// Photographs the built Home calendar (tools/calendar-widget/build.mjs) in a stand-in of FKN Home's tile, fed from
// here: AniList's season and schedule and the covers are answered on the wire, so nothing made up is in the widget.
//
//   node tools/calendar-widget/shoot.mjs <build dir> <out dir> <jobs.json>
//
// Each job is { name, data, theme, width, height, prefs?, system?, fkn2356?, text?, open?, press?, language?, at?, opens?,
// sessions?, trackers? }: `data` names
// what AniList answers (few, usual, season, partial, refused, next, long), `theme` FKN's Appearance, `system` the computer's own
// scheme (the theme by default), set by Chrome's own flag and never by Playwright's emulation, which decides a framed
// page's scheme in Chromium; `fkn2356` gives the frame FKN's sandbox page as FKN-2356 makes it, `width` and `height`
// the frame's CSS size, `prefs` the widget's saved settings, `text` a larger text factor, `open` opens the settings
// first, `press` presses those buttons first, `at` the time now on 18 December in Tokyo (noon by default), `opens`
// serves Home at fkn.app with a broker whose shell.widget() answers those opens (FKN-2362), `sessions` the trackers
// connected on the device (stub.sessions), `trackers` opens the settings' Trackers page. Each picture is taken at deviceScaleFactor 2, and beside it a .json file says what scrolls, what is cut, which controls
// are under 44 px, whether the list opens at the line at the time now, the lowest text contrast, the scheme
// the frame's script reads and the colour on screen 2 px in from the frame's top left corner.
//
// The stand-in follows fkn-client: the tokens of ui/src/tokens.ts, the tile of web/src/router/pages/home-widget.tsx
// (--f-bg-2 ground, 1px --f-border, 4px radius, the theme a keyword on the iframe), the pane head of
// web/src/components/shelf-head.tsx, and the frame document of sandbox/src/packages/index.html.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'

const [buildArg, outArg, jobsArg] = process.argv.slice(2)
if (!jobsArg) throw new Error('usage: node tools/calendar-widget/shoot.mjs <build dir> <out dir> <jobs.json>')
const BUILD = resolve(buildArg)
const OUT = resolve(outArg)
const jobs = JSON.parse(readFileSync(jobsArg, 'utf8'))
mkdirSync(OUT, { recursive: true })

const HOME = 'https://home.example.test'
// FKN's Home at its own address, where the widget's @fkn/lib reaches the broker of the page framing it
const FKN = 'https://fkn.app'
const OSRA = `${FKN}/spec-osra.js`
const APP = 'https://calendar.example.test'
const COVERS = 'https://covers.example.test'
const ROOT = resolve(import.meta.dirname, '../..')
/** Friday 18 December 2026, noon in Tokyo. */
const NOW = Date.parse('2026-12-18T12:00:00+09:00')
const tokyo = (month, day, hours, minutes = 0) => Date.UTC(2026, month, day, hours - 9, minutes)

const TOKENS = {
  light: { bg: '#f3f4f6', bg2: '#e4e7eb', border: '#dcdfe4', strong: '#737b87', ink: '#15181c', dim: '#4c5461' },
  dark: { bg: '#141619', bg2: '#23272c', border: '#2a2e34', strong: '#6d7682', ink: '#eceef1', dim: '#a8afb9' },
}

const sandbox = fkn2356 => `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>FKN Sandbox</title>
    <style>
      html,
      body {
        margin: 0;
        height: 100%;
        box-sizing: border-box;
        color-scheme: light dark;
        background: light-dark(#f3f4f6, #141619);
        color: light-dark(#15181c, #eceef1);
        font: 500 15px/1.4 system-ui, -apple-system, sans-serif;
      }
    </style>${fkn2356 ? `
    <style>
      html, body { background: transparent; }
      @media (prefers-color-scheme: dark) { html, body { color-scheme: dark; } }
      @media (prefers-color-scheme: light) { html, body { color-scheme: light; } }
      html {
        --fkn-surface: light-dark(#e4e7eb, #23272c); --fkn-ink: light-dark(#15181c, #eceef1); --fkn-ink-dim: light-dark(#4c5461, #a8afb9);
        --fkn-border: light-dark(#dcdfe4, #2a2e34); --fkn-focus: light-dark(#2a5cab, #7fb0f0);
      }
    </style>` : ''}
  </head>
  <body><script type="module" src="/build/widget-calendar.js"></script></body>
</html>`

// FKN's broker as @fkn/lib's handshake with its parent meets it, answering shell.widget() alone, with `opens`
const broker = opens => `<script>
  addEventListener('message', ({ data, ports: [port] }) => {
    if (data?.type !== 'fkn-api-port' || !port) return
    import(${JSON.stringify(OSRA)}).then(({ expose }) => {
      const widget = async () => (${JSON.stringify({ id: 'calendar', size: '2x2', opens })})
      for (const key of ['fkn-api', 'fkn-api-window']) expose({ shell: { widget } }, { transport: { receive: port, emit: port }, key })
      port.start()
      port.postMessage({ type: 'fkn-api-port-ack' })
    })
  })
</script>`

const PAD = 24
const HEAD = 40

const home = ({ theme, width, height }) => {
  const t = TOKENS[theme]
  return `<!doctype html><html class="${theme}" lang="en"><head><meta charset="utf-8"><style>
    html { background: ${t.bg}; color-scheme: ${theme}; }
    body { margin: 0; padding: ${PAD}px; font: 13.5px/1.45 system-ui, -apple-system, sans-serif; color: ${t.ink}; }
    * { box-sizing: border-box; }
    .head { display: flex; align-items: center; gap: 12px; min-height: 28px; margin-bottom: 12px; width: ${width + 2}px; }
    .title { margin: 0; font-size: 16px; font-weight: 700; line-height: 1.3; }
    .rule { flex: 1 1 0; min-width: 12px; height: 1px; background: ${t.border}; }
    .open { color: ${t.ink}; font-weight: 500; text-decoration: underline; text-decoration-color: ${t.strong}; text-underline-offset: 3px; }
    .tile { display: grid; place-items: center; overflow: hidden; width: ${width + 2}px; height: ${height + 2}px;
      border-radius: 4px; background: ${t.bg2}; border: 1px solid ${t.border}; }
    iframe { width: 100%; height: 100%; border: 0; min-width: 0; min-height: 0; color-scheme: ${theme}; }
  </style></head><body>
    <div class="head"><h2 class="title">Calendar</h2><span class="rule"></span><a class="open" href="#">Open app</a></div>
    <div class="tile"><iframe name="calendar" title="Calendar" sandbox="allow-scripts allow-same-origin" src="${APP}/"></iframe></div>
  </body></html>`
}

// Made titles and posters for the pictures, answered as AniList's and a cover host's: never part of the widget.
const FIRST = ['Hollow', 'Paper', 'Quiet', 'Silver', 'Northern', 'Velvet', 'Iron', 'Amber', 'Glass', 'Lantern', 'Copper', 'Winter',
  'Sunday', 'Crimson', 'Distant', 'Little', 'Second', 'Golden', 'Midnight', 'Salt']
const SECOND = ['Lantern', 'Comet', 'Harbor', 'Garden', 'Signal', 'Orchard', 'Tide', 'Atlas', 'Ferry', 'Summit', 'Parade', 'Letters',
  'Machine', 'Archive', 'Meadow', 'Bridge', 'Season', 'Theater', 'Engine', 'Market']
const title = index => `${FIRST[index % FIRST.length]} ${SECOND[(index * 7 + Math.floor(index / FIRST.length)) % SECOND.length]}`
const SKIES = ['#35507a', '#7a3f4f', '#3f6a55', '#5f4a80', '#7a6338', '#2f6a78', '#80513c', '#4d6b3a', '#3c4a80', '#6e5a2e']
const LIGHTS = ['#f2d6a2', '#f4b8a0', '#cfe8d4', '#e0d0f2', '#f7e7b5', '#bfe0f0']
const DARKS = ['#1b2230', '#2b1c24', '#1a2a21', '#241c30', '#2e2618']
const poster = index => {
  const sky = SKIES[index % SKIES.length]
  const light = LIGHTS[(index * 5) % LIGHTS.length]
  const dark = DARKS[index % DARKS.length]
  const accent = LIGHTS[(index * 5 + 3) % LIGHTS.length]
  const sun = 22 + (index * 23) % 56
  const scene = [
    `<circle cx="64" cy="92" r="7" fill="${dark}"/><rect x="56" y="98" width="16" height="30" rx="7" fill="${dark}"/>`,
    `<rect x="14" y="78" width="12" height="40" fill="${dark}"/><rect x="30" y="66" width="14" height="52" fill="${dark}"/><rect x="72" y="84" width="12" height="34" fill="${dark}"/>`,
    `<circle cx="36" cy="94" r="6" fill="${dark}"/><rect x="29" y="99" width="14" height="26" rx="6" fill="${dark}"/><circle cx="70" cy="90" r="7" fill="${dark}"/><rect x="62" y="96" width="16" height="30" rx="7" fill="${dark}"/>`,
    `<path d="M48 118 L62 70 L76 118 Z" fill="${dark}"/><rect x="60" y="60" width="4" height="12" fill="${dark}"/>`,
  ][index % 4]
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 140"><rect width="100" height="140" fill="${sky}"/>`
    + `<circle cx="${sun}" cy="${46 + (index * 7) % 18}" r="${12 + index % 3 * 3}" fill="${light}"/>`
    + `<path d="M0 104 Q30 ${88 + index % 4 * 3} 56 100 T100 ${94 + index % 3 * 4} V140 H0 Z" fill="${dark}" opacity="0.85"/>${scene}`
    + `<rect x="0" y="118" width="100" height="22" fill="${dark}"/><rect x="10" y="10" width="${54 + (index * 11) % 30}" height="7" rx="1" fill="${accent}"/>`
    + `<rect x="10" y="21" width="${30 + (index * 13) % 24}" height="4" rx="1" fill="${accent}" opacity="0.8"/></svg>`
}

/** A weekly show's airings from the first of November to the end of January, in Tokyo. */
const weekly = (work, first) => {
  const day = (work * 5) % 7
  const hour = [0, 1, 17, 21, 22, 23][work % 6]
  const minute = [0, 30, 0, 30, 0, 0][(work * 5) % 6]
  const start = new Date(tokyo(10, 1, 12))
  const airings = []
  let at = tokyo(10, 1 + ((day - start.getUTCDay() + 7) % 7), hour, minute)
  for (let episode = first; at < tokyo(12, 31, 0); at += 7 * 86_400_000, episode++) airings.push({ work, episode, at })
  return airings
}

/** What AniList answers for each kind of job: the season's works and their airings, and whether the schedule answers. */
const WORLDS = {
  few: { works: 3, airings: [{ work: 0, episode: 12, at: tokyo(11, 21, 23, 30) }, { work: 1, episode: 11, at: tokyo(11, 25, 0) },
    { work: 2, episode: 24, at: tokyo(11, 28, 1) }, { work: 0, episode: 13, at: tokyo(12, 4, 23, 30) }] },
  usual: { works: 12, airings: Array.from({ length: 12 }, (_, work) => weekly(work, 3 + work)).flat() },
  season: { works: 90, airings: Array.from({ length: 90 }, (_, work) => weekly(work, 2 + (work % 20))).flat() },
  partial: { works: 0, airings: [], fails: true },
  // AniList refuses the schedule for an hour: the season's next episodes alone, and the line that some may be missing
  refused: { works: 12, airings: Array.from({ length: 12 }, (_, work) => weekly(work, 3 + work)).flat(), refuses: true },
  next: { works: 1, airings: [{ work: 0, episode: 1, at: tokyo(12, 6, 22) }] },
  // the usual twelve, each with a title longer than any list row
  long: { works: 12, airings: Array.from({ length: 12 }, (_, work) => weekly(work, 3 + work)).flat(), long: true },
}

const anilist = (route, world) => {
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, accept', 'access-control-allow-methods': 'POST, OPTIONS' }
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers, body: '' })
  const { variables } = route.request().postDataJSON()
  if (variables.start != null && variables.end != null) {
    if (world.fails) return route.fulfill({ status: 503, headers, body: '' })
    if (world.refuses) return route.fulfill({ status: 429, headers: { ...headers, 'retry-after': '3600', 'access-control-expose-headers': 'retry-after' }, body: '' })
    const airingSchedules = world.airings.filter(({ at }) => at / 1000 > variables.start && at / 1000 < variables.end)
      .map(({ work, episode, at }) => ({ mediaId: 990_001 + work, episode, airingAt: at / 1000, media: { idMal: null } }))
    return route.fulfill({ headers, json: { data: { Page: { pageInfo: { hasNextPage: false }, airingSchedules } } } })
  }
  const media = Array.from({ length: world.works }, (_, work) => {
    const next = world.airings.find(airing => airing.work === work && airing.at > NOW)
    return {
      id: 990_001 + work, type: 'ANIME', format: 'TV', status: 'RELEASING', episodes: 24, isAdult: false, popularity: 100_000 - work,
      title: { english: world.long ? `The Extraordinarily Long Chronicle of the ${title(work)} Keeper Who Walked Home` : title(work) }, coverImage: { extraLarge: `${COVERS}/${work}.svg` }, season: variables.season, seasonYear: variables.seasonYear,
      ...next ? { nextAiringEpisode: { episode: next.episode, airingAt: next.at / 1000 } } : {},
    }
  })
  const page = variables.page ?? 1
  return route.fulfill({ headers, json: { data: { Page: { pageInfo: { lastPage: Math.max(1, Math.ceil(media.length / 50)) }, media: media.slice((page - 1) * 50, page * 50) } } } })
}

const FILES = join(ROOT, 'node_modules', '@fontsource-variable', 'montserrat')
const RANGES = JSON.parse(readFileSync(join(FILES, 'unicode.json'), 'utf8'))
const FACES = Object.entries(RANGES).map(([subset, unicodeRange]) => ({
  style: 'normal', unicodeRange, data: readFileSync(join(FILES, 'files', `montserrat-${subset}-wght-normal.woff2`)).toString('base64'),
}))

// Runs in every frame before its scripts: Montserrat from bytes, as tests/montserrat.ts does, the widget's settings
// and language, and a person's larger text: the browser's default size times `text`, which the root size follows.
const prepare = ({ faces, app, prefs, text, language, sessions }) => {
  for (const { data, ...descriptors } of faces) {
    document.fonts.add(new FontFace('Montserrat', Uint8Array.from(atob(data), char => char.charCodeAt(0)), { ...descriptors, weight: '100 900' }))
  }
  if (location.origin !== app) return
  localStorage.clear()
  if (prefs) localStorage.setItem('stub.calendar.widget', prefs)
  if (language) localStorage.setItem('stub.language', language)
  if (sessions) localStorage.setItem('stub.sessions', JSON.stringify(sessions))
  if (text) {
    const put = () => { const style = document.createElement('style'); style.textContent = `html { font-size: ${62.5 * text}% !important; }`; document.head.append(style) }
    if (document.head) put(); else document.addEventListener('DOMContentLoaded', put)
  }
}

// Measured in the frame, against every box that clips: what scrolls sideways; text and controls cut by a box that
// cannot scroll, or text cut inside itself with no ellipsis; pressable controls under 44 by 44 px; each text's contrast
// against the first opaque ground behind it, else the tile; whether the list opens at the line at the time now.
const measure = tile => {
  const name = el => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).join('.') : '')
  const visible = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' }
  const all = [...document.querySelectorAll('main, main *')].filter(visible)
  const sideways = all.filter(el => /(auto|scroll)/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1).map(name)
  if (document.scrollingElement.scrollWidth > innerWidth + 1) sideways.unshift('document')
  const cutBy = el => {
    const r = el.getBoundingClientRect()
    for (let box = el.parentElement; box; box = box.parentElement) {
      const s = getComputedStyle(box)
      const b = box.getBoundingClientRect()
      if (/(auto|scroll|hidden|clip)/.test(s.overflowX) && (r.right > b.right + 1 || r.left < b.left - 1)) return name(box)
      if (/(auto|scroll)/.test(s.overflowY)) return null
      if (/(hidden|clip)/.test(s.overflowY) && (r.bottom > b.bottom + 1 || r.top < b.top - 1)) return name(box)
    }
    return r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1 ? 'frame' : null
  }
  // a chip of the month is clipped at its day's edge on purpose, as a phone's calendar does: the day's name counts it
  const leaves = all.filter(el => !el.matches('.chip') && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
  const text = el => (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 28)
  const cutText = [
    ...leaves.filter(cutBy).map(el => `${name(el)} "${text(el)}" by ${cutBy(el)}`),
    ...leaves.filter(el => /(hidden|clip)/.test(getComputedStyle(el).overflowX) && getComputedStyle(el).textOverflow !== 'ellipsis' && getComputedStyle(el).webkitLineClamp === 'none' && el.scrollWidth > el.clientWidth + 1)
      .map(el => `${name(el)} "${text(el)}" ${el.scrollWidth}>${el.clientWidth}`),
  ]
  const controls = [...document.querySelectorAll('main button, main input, main a[href], main [role=gridcell][tabindex]')].filter(visible)
  const cut = controls.filter(cutBy).map(c => `${name(c)} "${text(c)}" by ${cutBy(c)}`)
  const small = controls.filter(c => !c.disabled).filter(c => { const r = c.getBoundingClientRect(); return r.width < 44 || r.height < 44 })
    .map(c => `${name(c)} ${Math.round(c.getBoundingClientRect().width)}x${Math.round(c.getBoundingClientRect().height)}`)
  const rgba = t => { const m = t.match(/rgba?\(([^)]+)\)/); if (!m) return [0, 0, 0, 0]; const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1] }
  const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const over = (top, under) => top.slice(0, 3).map((c, i) => c * top[3] + under[i] * (1 - top[3]))
  const ground = el => { const layers = []; for (let box = el; box; box = box.parentElement) { const c = rgba(getComputedStyle(box).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 1) break } let base = tile; for (const l of layers.reverse()) base = over(l, base); return base }
  const contrast = leaves.filter(el => !cutBy(el) && !el.closest(':disabled')).map(el => {
    const s = getComputedStyle(el); const back = ground(el); const ink = over(rgba(s.color), back)
    const [a, b] = [lum(ink), lum(back)].sort((x, y) => y - x)
    return { what: name(el), text: el.textContent.trim().slice(0, 24), ratio: Math.round((a + 0.05) / (b + 0.05) * 100) / 100 }
  })
  const lowest = contrast.reduce((l, c) => (!l || c.ratio < l.ratio ? c : l), undefined)
  const q = sel => document.querySelector(sel)
  const ahead = q('main .ahead')
  const grid = q('main .month-view .month-body')
  const shape = [q('main .editor') && (q('main .trackers') ? 'trackers' : 'settings'), q('main .mini') && 'mini', grid && `${grid.dataset.shape}-${grid.dataset.place}-${q('main .month-grid').dataset.density}`,
    q('main .views') && `switch${document.querySelectorAll('main .views button').length}`,
    ahead && `${ahead.dataset.step}x${getComputedStyle(ahead).gridTemplateColumns.split(' ').length}`, q('main .empty') && 'empty'].filter(Boolean).join('+')
  const scroller = q('main .list')
  const list = scroller?.getBoundingClientRect()
  const line = q('main .now')?.getBoundingClientRect()
  const top = line && list && (Math.abs(line.top - list.top) <= 1 || scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1)
  // Month's list: what it opens on, and how much of the release its end cuts shows, or that it ends there
  const agenda = q('main .day-list')
  const month = agenda && (() => {
    const box = agenda.getBoundingClientRect()
    const start = box.top + agenda.clientTop
    const end = start + agenda.clientHeight
    // the day's line stuck at the top, and what shows first under it
    const stuck = [...agenda.querySelectorAll('h3')].find(line => Math.abs(line.getBoundingClientRect().top - start) <= 1)
    const under = stuck ? stuck.getBoundingClientRect().bottom : start
    const first = [...agenda.querySelectorAll('h3, .event, .none, .note, .next')].find(row => row !== stuck && row.getBoundingClientRect().bottom > under + 1)
    const cut = [...agenda.querySelectorAll('.event')].find(row => row.getBoundingClientRect().bottom > end + 0.5)
    const shown = cut && Math.round((end - cut.getBoundingClientRect().top) / cut.getBoundingClientRect().height * 100) / 100
    const said = row => row && `${row.tagName.toLowerCase()} ${(row.querySelector('.title') ?? row).textContent.trim().slice(0, 30)}`
    return {
      opens: stuck ? `${said(stuck)} over ${said(first)}` : said(first),
      goesOn: agenda.scrollHeight - agenda.scrollTop - agenda.clientHeight < 1 ? 'ends' : shown ?? 'no release cut',
      head: Math.round(q('main .month-view .head').getBoundingClientRect().height),
    }
  })()
  return {
    shape, ...month, line: line ? (top ? 'at the top' : list && line.top >= list.top - 1 && line.bottom <= list.bottom + 1 ? 'in view' : 'out of view') : 'none',
    sideways, cut, cutText: cutText.slice(0, 10), small: [...new Set(small)], lowest,
    notes: [...document.querySelectorAll('main [role=status]')].map(n => n.textContent.trim().slice(0, 60)),
    font: getComputedStyle(document.documentElement).fontSize, dark: matchMedia('(prefers-color-scheme: dark)').matches,
    ink: getComputedStyle(document.body).color, grounds: [document.documentElement, document.body].map(el => getComputedStyle(el).backgroundColor),
  }
}

const hex = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))

// One Chromium for each computer setting. Chrome applies only the last --blink-settings, so the flag repeats Playwright's
// own headless one (hover and pointer types) before the scheme.
const browsers = {}
const browserFor = system => browsers[system] ??= chromium.launch({
  headless: true, channel: 'chromium',
  args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
    `--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4,preferredColorScheme=${system === 'dark' ? 0 : 1}`],
})
const shoot = async job => {
  const system = job.system ?? job.theme
  const browser = await browserFor(system)
  const context = await browser.newContext({
    colorScheme: null, deviceScaleFactor: 2, locale: 'en-US', timezoneId: 'Asia/Tokyo',
    viewport: { width: job.width + 2 + PAD * 2, height: job.height + 2 + PAD * 2 + HEAD }, reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  await page.clock.setFixedTime(job.at ? Date.parse(`2026-12-18T${job.at}:00+09:00`) : NOW)
  await page.addInitScript(prepare, { faces: FACES, app: APP, prefs: job.prefs ? JSON.stringify(job.prefs) : null, text: job.text ?? 0, language: job.language ?? null, sessions: job.sessions ?? null })
  const world = WORLDS[job.data]
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === HOME) return route.fulfill({ contentType: 'text/html', body: home(job) })
    if (job.opens && url.href === OSRA) return route.fulfill({ path: join(ROOT, 'node_modules', 'osra', 'build', 'index.js'), contentType: 'text/javascript' })
    if (job.opens && url.origin === FKN && url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: home(job) + broker(job.opens) })
    if (url.origin === 'https://graphql.anilist.co') return anilist(route, world)
    if (url.origin === COVERS) return route.fulfill({ contentType: 'image/svg+xml', body: poster(Number(url.pathname.slice(1).split('.')[0])) })
    if (url.origin !== APP) return route.abort()
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: sandbox(job.fkn2356) })
    if (url.pathname.startsWith('/build/')) return route.fulfill({ path: join(BUILD, url.pathname.slice('/build/'.length)) })
    return route.abort()
  })
  let result = { name: job.name }
  try {
    await page.goto(job.opens ? FKN : HOME)
    const frame = page.frame({ name: 'calendar' })
    await frame.waitForSelector('main .bar', { timeout: 30_000 })
    // the releases, or the settled note of an empty range or day: My list's, where no list holds a title
    const empty = job.data === 'partial' || job.data === 'next' || job.prefs?.statuses?.includes('LISTED')
    await frame.waitForSelector(empty ? 'main .empty .none, main .day-list .none'
      : job.data === 'refused' ? 'main [role=status]' : 'main .item, main .event, main .day-list .none', { timeout: 60_000 })
    // a state is photographed once every answer is in, which the season gives after the worker's 30 s for the sources cut off
    if (empty || job.data === 'refused') await frame.waitForFunction(() => !document.querySelector('main [aria-busy=true]'), undefined, { timeout: 60_000 })
    // `press`: the buttons pressed first, by name, as Next month is to draw a month away from today's
    for (const name of job.press ?? []) {
      await frame.getByRole('button', { name, exact: true }).click()
      await frame.waitForFunction(() => !document.querySelector('main [aria-busy=true]'), undefined, { timeout: 60_000 })
    }
    if (job.press) await page.mouse.move(0, 0)
    if (job.open || job.trackers) {
      await frame.locator('main .settings').click()
      await frame.waitForSelector('main .editor')
      await page.mouse.move(0, 0)
    }
    if (job.trackers) {
      await frame.locator('main .to-page').click()
      await frame.waitForSelector('main .tracker')
      // the controls once FKN and the backend answered, where Home opens a link
      if (job.opens?.includes('link')) await frame.waitForSelector('main .tracker a', { timeout: 30_000 })
      // the press left the pointer over whatever took the button's place: it rests on the frame's empty corner instead
      const corner = await page.locator('iframe').boundingBox()
      await page.mouse.move(corner.x + 2, corner.y + 2)
      // the focus the page opens with, on its way back, is a keyboard's: a picture shows the page as a press leaves it
      await frame.evaluate(() => document.activeElement?.blur())
    }
    await frame.evaluate(() => document.fonts.ready)
    await frame.evaluate(() => Promise.all([...document.querySelectorAll('main .cover')].map(cover => {
      const url = getComputedStyle(cover).backgroundImage.match(/url\("(.+)"\)/)?.[1]
      if (!url) return Promise.resolve()
      const image = new Image()
      image.src = url
      return image.decode().catch(() => {})
    })))
    const ground = TOKENS[job.theme].bg2
    const box = await page.locator('iframe').boundingBox()
    const png = await page.screenshot({ path: join(OUT, `${job.name}.png`) })
    // the screen's colour 2 px in from the frame's corner, where the widget draws nothing: the tile, or a backing
    const corner = await page.evaluate(async ({ bytes, x, y }) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
      canvas.drawImage(bitmap, 0, 0)
      const [r, g, b] = canvas.getImageData(x, y, 1, 1).data
      return `#${[r, g, b].map(value => value.toString(16).padStart(2, '0')).join('')}`
    }, { bytes: [...png], x: Math.round((box.x + 2) * 2), y: Math.round((box.y + 2) * 2) })
    result = { ...job, ground, corner, ...await frame.evaluate(measure, hex(ground)) }
  } catch (error) {
    result.error = String(error).split('\n')[0]
  }
  writeFileSync(join(OUT, `${job.name}.json`), JSON.stringify(result, null, 1))
  const flags = [result.error && `ERROR ${result.error}`, result.sideways?.length && `SIDEWAYS ${result.sideways.join(' ')}`,
    result.cut?.length && `CUT ${result.cut.join(' ')}`, result.cutText?.length && `TEXTCUT ${result.cutText.join(' | ')}`,
    result.small?.length && `SMALL ${result.small.join(' ')}`, result.lowest && result.lowest.ratio < 4.5 && `CONTRAST ${JSON.stringify(result.lowest)}`,
    result.corner && result.corner !== result.ground && `BACKING ${result.corner}`, result.dark !== undefined && result.dark !== (job.theme === 'dark') && 'SCHEME'].filter(Boolean)
  const month = result.goesOn ? ` opens "${result.opens}" goes on ${result.goesOn} head ${result.head}` : ''
  console.log(job.name, result.shape ?? '', `line ${result.line}${month}`, `lowest ${result.lowest?.ratio}`, flags.join(' | ') || 'ok')
  await context.close()
}
// CONCURRENCY pages at once (2 by default), each in its own context.
const queue = [...jobs]
try {
  await Promise.all(Array.from({ length: Number(process.env.CONCURRENCY ?? 2) }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await shoot(job)
  }))
} finally {
  for (const browser of Object.values(browsers)) await (await browser).close()
}
