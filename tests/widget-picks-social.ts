import type { WidgetData, WidgetDataValue, WidgetTheme } from '@banou/social'

// Social's side of `social-widget@1`, copied from its source so that tests/unit/widget-picks and tests/widget-picks.spec.ts
// hold the widget to Social's own rules without Social's repository at run time. Copied on 2026-12-13 from
// /Users/banou/dev/social at main 8db10ce, each part as written there but for its imports and types:
//
// - src/package/identity/text.ts lines 3 to 20 (`isControl`, `checkText`) and 34 to 45 (`checkLink`)
// - src/package/widgets.ts lines 5 to 11 (the caps), 16 to 22 and 32 to 85 (`canonicalWidgetData`)
// - src/ui/widget-frame.tsx lines 11, 44 and 46 to 64 (`MAX_LINK`, `heightOf`, `oneAtATime`) and 14 to 30 (`widgetThemeOf`)
// - src/app/tokens.ts lines 9 to 17 (`ACCENTS`), 34 to 59 (`THEMES`), 114 to 121 (`THEME_CONTROLS`) and 182 (`accentOn`)

export type Theme = 'steel' | 'midnight' | 'forest' | 'crimson' | 'slate' | 'daylight'
export type Accent = 'purple' | 'pink' | 'red' | 'orange' | 'green' | 'teal' | 'grey'

// C0 and C1 controls and DEL, and the bidi embeddings, overrides and isolates, which make text render
// as something other than what it is
const isControl = (code: number) =>
  code <= 0x1f || (code >= 0x7f && code <= 0x9f) || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)

export const checkText = (raw: string, { max, multiline }: { max: number, multiline: boolean }): 'too-long' | 'characters' | null => {
  if (raw.normalize('NFC') !== raw) return 'characters'
  let length = 0
  for (const char of raw) {
    if (isControl(char.codePointAt(0) as number) && !(multiline && char === '\n')) return 'characters'
    length += 1
  }
  return length > max ? 'too-long' : null
}

export const checkLink = (raw: string, max = 200): string | null => {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  return url.protocol === 'https:' && url.href.length <= max ? url.href : null
}

export const MAX_WIDGET_DATA_BYTES = 2_048
const MAX_WIDGET_DATA_DEPTH = 4
const MAX_WIDGET_DATA_KEYS = 32
const MAX_WIDGET_DATA_KEY_LEN = 64
export const MIN_WIDGET_HEIGHT = 120
export const MAX_WIDGET_HEIGHT = 640
export const DEFAULT_WIDGET_HEIGHT = 260

const encoder = new TextEncoder()

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

const checkWidgetString = (raw: string): string | null => {
  const nfc = raw.normalize('NFC')
  if (!nfc.isWellFormed()) return null
  return checkText(nfc, { max: MAX_WIDGET_DATA_BYTES, multiline: true }) === null ? nfc : null
}

const canonicalValue = (raw: unknown, depth: number): { ok: true, value: WidgetDataValue } | { ok: false } => {
  if (raw === null || typeof raw === 'boolean') return { ok: true, value: raw }
  if (typeof raw === 'number') return Number.isFinite(raw) ? { ok: true, value: raw } : { ok: false }
  if (typeof raw === 'string') {
    const checked = checkWidgetString(raw)
    return checked === null ? { ok: false } : { ok: true, value: checked }
  }
  if (depth >= MAX_WIDGET_DATA_DEPTH) return { ok: false }
  if (Array.isArray(raw)) {
    const items: WidgetDataValue[] = []
    for (const item of raw) {
      if (item === undefined) return { ok: false }
      const next = canonicalValue(item, depth + 1)
      if (!next.ok) return { ok: false }
      items.push(next.value)
    }
    return { ok: true, value: items }
  }
  if (isPlainObject(raw)) {
    const keys = Object.keys(raw).filter((key) => raw[key] !== undefined).sort()
    if (keys.length > MAX_WIDGET_DATA_KEYS) return { ok: false }
    const out: Record<string, WidgetDataValue> = {}
    for (const key of keys) {
      if (key.length === 0 || key.length > MAX_WIDGET_DATA_KEY_LEN || !key.isWellFormed()) return { ok: false }
      if (checkText(key, { max: MAX_WIDGET_DATA_KEY_LEN, multiline: false }) !== null) return { ok: false }
      const next = canonicalValue(raw[key], depth + 1)
      if (!next.ok) return { ok: false }
      out[key] = next.value
    }
    return { ok: true, value: out }
  }
  return { ok: false }
}

/**
 * A widget's data with its keys in one order, so a panel signs the same bytes: at most 4 deep, 32 keys
 * an object, and 2 KB as UTF-8 JSON. Undefined when absent or empty, null when it is none of that.
 */
export const canonicalWidgetData = (raw: unknown): WidgetData | undefined | null => {
  if (raw === undefined) return undefined
  if (!isPlainObject(raw)) return null
  const result = canonicalValue(raw, 0)
  if (!result.ok || !isPlainObject(result.value)) return null
  const data = result.value as WidgetData
  if (Object.keys(data).length === 0) return undefined
  if (encoder.encode(JSON.stringify(data)).length > MAX_WIDGET_DATA_BYTES) return null
  return data
}

export const MAX_LINK = 512

export const heightOf = (raw: unknown) => typeof raw === 'number' && Number.isFinite(raw) ? Math.max(MIN_WIDGET_HEIGHT, Math.min(MAX_WIDGET_HEIGHT, Math.round(raw))) : MIN_WIDGET_HEIGHT

// one save at a time: one asked while another runs waits, a later one takes its place, and each that
// waited answers what the one that ran answered
export const oneAtATime = (run: (data: WidgetData | null) => Promise<boolean>) => {
  let running = false
  let waiting: { data: WidgetData | null, answers: ((ok: boolean) => void)[] } | null = null
  const drain = async (data: WidgetData | null, answers: ((ok: boolean) => void)[]) => {
    running = true
    const ok = await run(data).catch(() => false)
    for (const answer of answers) answer(ok)
    const next = waiting
    waiting = null
    running = next !== null
    if (next !== null) void drain(next.data, next.answers)
  }
  return (data: WidgetData | null) => new Promise<boolean>((answer) => {
    if (running) waiting = { data, answers: [...waiting?.answers ?? [], answer] }
    else void drain(data, [answer])
  })
}

type Colours = { accent: string, text: string }

export const ACCENTS = {
  purple: { label: 'Purple', light: { accent: '#7442c8', text: '#ffffff' }, dark: { accent: '#b99cff', text: '#1f1236' } },
  pink: { label: 'Pink', light: { accent: '#b8327a', text: '#ffffff' }, dark: { accent: '#ff8ac4', text: '#3a0f26' } },
  red: { label: 'Red', light: { accent: '#c0352b', text: '#ffffff' }, dark: { accent: '#ff8f84', text: '#3d0f0b' } },
  orange: { label: 'Orange', light: { accent: '#b04e0f', text: '#ffffff' }, dark: { accent: '#ffa163', text: '#3a1a05' } },
  green: { label: 'Green', light: { accent: '#2a7a3b', text: '#ffffff' }, dark: { accent: '#6fd38a', text: '#0b2a13' } },
  teal: { label: 'Teal', light: { accent: '#0f7671', text: '#ffffff' }, dark: { accent: '#5fd0c8', text: '#062a28' } },
  grey: { label: 'Grey', light: { accent: '#5c5a55', text: '#ffffff' }, dark: { accent: '#bdb9b0', text: '#1d1c1a' } },
} as const satisfies Record<Accent, { label: string, light: Colours, dark: Colours }>

export const THEMES = {
  steel: {
    label: 'Steel', light: false, bg: '#13161a', sheet: '#181c21', panel: '#20252c', head: '#2b333e',
    border: '#38414e', text: '#f0f2f5', muted: '#adb5c0', accent: '#8cb4d8', accentText: '#0f1720',
  },
  midnight: {
    label: 'Midnight', light: false, bg: '#11161d', sheet: '#151c26', panel: '#1c2431', head: '#243245',
    border: '#34465e', text: '#eef2f7', muted: '#a4b2c4', accent: '#7ea8de', accentText: '#0c1422',
  },
  forest: {
    label: 'Forest', light: false, bg: '#111714', sheet: '#151e19', panel: '#1c2721', head: '#23372c',
    border: '#334d3f', text: '#edf4ef', muted: '#a5bdaf', accent: '#76d690', accentText: '#0a2412',
  },
  crimson: {
    label: 'Crimson', light: false, bg: '#181214', sheet: '#20171a', panel: '#281d21', head: '#3c242c',
    border: '#54353f', text: '#f7eef0', muted: '#c4a8b0', accent: '#ee95a3', accentText: '#290b12',
  },
  slate: {
    label: 'Slate', light: false, bg: '#141416', sheet: '#1b1c1f', panel: '#222428', head: '#2d3036',
    border: '#3d4149', text: '#f1f2f4', muted: '#b2b6be', accent: '#c4c8d0', accentText: '#141518',
  },
  daylight: {
    label: 'Daylight', light: true, bg: '#eceef2', sheet: '#ffffff', panel: '#f5f6f9', head: '#e3e7ef',
    border: '#cfd5e0', text: '#14161a', muted: '#505662', accent: '#2752c4', accentText: '#ffffff',
  },
} as const

export const THEME_CONTROLS: Record<Theme, string> = {
  steel: '#777d87',
  midnight: '#707d8f',
  forest: '#6d8176',
  crimson: '#876e76',
  slate: '#777a80',
  daylight: '#7f838b',
}

export const accentOn = (theme: Theme, accent: Accent) => ACCENTS[accent][THEMES[theme].light ? 'light' : 'dark']

/** The page's theme and accent as a widget is told them. */
export const widgetThemeOf = (theme: Theme, accent: Accent | null): WidgetTheme => {
  const t = THEMES[theme]
  return {
    name: theme,
    accent: accent ?? 'theme',
    mode: t.light ? 'light' : 'dark',
    colors: {
      bg: t.bg,
      panel: t.panel,
      raised: t.head,
      text: t.text,
      muted: t.muted,
      line: t.border,
      control: THEME_CONTROLS[theme],
      accentText: accent === null ? t.accentText : accentOn(theme, accent).text,
      accent: accent === null ? t.accent : accentOn(theme, accent).accent,
    },
  }
}
