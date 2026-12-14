import type { WidgetData } from '@banou/social'
import type { Accent, Theme } from './widget-picks-social'

import FIXTURE from './fixtures/widget-picks/anilist.json'
import { ACCENTS, canonicalWidgetData, checkLink, heightOf, MAX_LINK, oneAtATime, THEME_CONTROLS, THEMES, widgetThemeOf } from './widget-picks-social'

// The Social page around one widget panel that tests/widget-picks.spec.ts drives: the panel's frame drawn as Social's
// WidgetPanel draws it (src/ui/widget-frame.tsx), the widget's document on an origin of its own, and Social's side of
// `social-widget@1` answering its calls over postMessage (tests/widget-picks-packages.ts is the other side), with
// Social's own rules (tests/widget-picks-social.ts). The address's query sets it up:
//   place      `editor` for the holder's own editor, which can save, else a visitor's page
//   editing    `1` or `0` told to the widget, nothing told when absent, as an older Social
//   theme      a Social page theme, `steel` by default, and accent one of its accents, none by default
//   colors     `new` tells the control and on-accent colours as a newer Social does
//   border     `0` sizes the document to the height asked, as a newer Social does; else the frame's 1 px border is
//              inside it
//   width      the frame's width in px, 648 by default (a panel beside the Links rail)
//   picks      the panel's data, that many picks of the fixture; or data, the panel's data as JSON
//   csp        the widget's document refuses both AniList hosts, as FKN's network rule would
// `window.harness` records each call and lets the spec change the theme, the panel's data and the saves' answers.

const params = new URLSearchParams(location.search)
const place = params.get('place') === 'editor' ? 'editor' : 'visitor'
const editing = params.get('editing')
const width = Number(params.get('width') ?? 648)
const newColors = params.get('colors') === 'new'
const border = params.get('border') !== '0'
const fixturePicks = FIXTURE.picks as [string, string][]

const initial = (): WidgetData | undefined => {
  if (params.has('data')) return canonicalWidgetData(JSON.parse(params.get('data')!)) ?? undefined
  const count = Number(params.get('picks') ?? 0)
  return count > 0 ? { picks: fixturePicks.slice(0, count).map(([file]) => {
    const id = /(\d+)-/.exec(file)![1]
    return `ag:(archive:run-${id},shelf:${id},third:${id})`
  }), v: 2 } : undefined
}

const harness = {
  panel: { data: initial() as WidgetData | undefined, height: 260 },
  theme: (params.get('theme') ?? 'steel') as Theme,
  accent: (params.get('accent') || null) as Accent | null,
  editing: editing === null ? undefined : editing === '1',
  calls: [] as string[],
  heights: [] as number[],
  opened: [] as string[],
  saves: 0,
  writes: [] as (WidgetData | null)[],
  failSaves: false,
  holdNextSave: false,
  releaseSave: undefined as (() => void) | undefined,
  setTheme: (theme: Theme, accent: Accent | null) => {
    harness.theme = theme
    harness.accent = accent
    draw()
    tell()
  },
  setData: (data: WidgetData | undefined) => {
    harness.panel.data = data
    tell()
  },
}
Object.assign(window, { harness })

const toldTheme = () => {
  const theme = widgetThemeOf(harness.theme, harness.accent)
  if (!newColors) return theme
  const accentText = harness.accent === null ? THEMES[harness.theme].accentText : ACCENTS[harness.accent][THEMES[harness.theme].light ? 'light' : 'dark'].text
  return { ...theme, colors: { ...theme.colors, control: THEME_CONTROLS[harness.theme], accentText } }
}
const context = () => ({ name: 'kiri', data: harness.panel.data ?? null, theme: toldTheme(), ...harness.editing === undefined ? {} : { editing: harness.editing } })

const style = document.head.appendChild(document.createElement('style'))
const page = document.body.appendChild(document.createElement('main'))
page.innerHTML = '<section class="panel" data-panel><h2>My anime picks</h2><div class="body"><iframe></iframe></div></section>'
const iframe = page.querySelector('iframe')!

const draw = () => {
  const t = THEMES[harness.theme]
  style.textContent = `
    html { background: ${t.sheet}; color: ${t.text}; font: 13px/1.45 system-ui, sans-serif; color-scheme: ${t.light ? 'light' : 'dark'}; }
    body { margin: 0; }
    main { display: grid; justify-content: center; padding: 24px 12px; }
    .panel { background: ${t.panel}; border: 1px solid ${t.border}; border-radius: 8px; inline-size: max-content; }
    .panel h2 { margin: 0; padding: 10px 12px; font-size: 14px; background: ${t.head}; border-start-start-radius: 8px; border-start-end-radius: 8px; }
    .body { padding: 12px; }
    iframe { display: block; inline-size: ${width}px; block-size: ${harness.panel.height}px; border: 1px solid ${t.border}; border-radius: 5px; background: ${t.bg};
      box-sizing: ${border ? 'border-box' : 'content-box'}; }
  `
}
draw()

// a click anywhere activates this document, and only one in the widget leaves the focus in its frame
const clicked = () => navigator.userActivation?.isActive === true && document.activeElement === iframe

const write = oneAtATime(async (data) => {
  if (JSON.stringify(data) === JSON.stringify(harness.panel.data ?? null)) return true
  harness.writes.push(data)
  if (harness.failSaves) return false
  if (harness.holdNextSave) {
    harness.holdNextSave = false
    await new Promise<void>(resolve => { harness.releaseSave = resolve })
    harness.releaseSave = undefined
  }
  harness.panel.data = data ?? undefined
  tell()
  return true
})

const host = {
  resize: async (to: unknown) => {
    const next = heightOf(to)
    harness.panel.height = next
    harness.heights.push(next)
    draw()
    return next
  },
  open: async (url: unknown) => {
    const link = typeof url === 'string' ? checkLink(url, MAX_LINK) : null
    if (link === null || !clicked()) return false
    harness.opened.push(link)
    return true
  },
  save: async (data: unknown) => {
    harness.saves += 1
    const checked = data === null ? undefined : canonicalWidgetData(data)
    return place === 'editor' && clicked() && checked !== null && write(checked ?? null)
  },
}

let watched = false
const tell = () => { if (watched) iframe.contentWindow?.postMessage({ kind: 'told', told: context() }, '*') }

addEventListener('message', async ({ data, source }) => {
  if (source !== iframe.contentWindow || typeof data !== 'object' || data === null) return
  if (data.kind === 'watch') {
    watched = true
    tell()
  }
  if (data.kind === 'call') {
    const method = data.method as keyof typeof host
    const value = await host[method](...(data.args as [never]))
    harness.calls.push(`${method} ${JSON.stringify(value)}`)
    iframe.contentWindow?.postMessage({ kind: 'answer', id: data.id, value }, '*')
  }
})

iframe.title = 'My anime picks'
iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms')
iframe.referrerPolicy = 'no-referrer'
if (globalThis.crossOriginIsolated) iframe.allow = 'cross-origin-isolated'
iframe.src = `https://widget.test/widget.html${params.has('csp') ? '?csp=1' : ''}`
