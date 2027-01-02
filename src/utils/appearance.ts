import { settings } from '../settings-store'

export const THEME_KEY = 'stub.appearance.theme'
export const UI_SIZE_KEY = 'stub.appearance.size'

const palette = (background: string, surface: string, text: string, muted: string, accent: string) => ({
  '--stub-background': background,
  '--stub-surface': surface,
  '--stub-text': text,
  '--stub-muted': muted,
  '--stub-accent': accent,
})

export const palettes = {
  dark: palette('#0f0f0f', '#181819', '#fafafa', '#aaaab0', '#ff9554'),
  light: palette('#f6f6f4', '#ffffff', '#1c1c21', '#555761', '#a73c0c'),
  classic: palette('#000000', '#121212', '#ffffff', '#bdbdbd', '#ff713d'),
  dracula: palette('#282a36', '#333545', '#f8f8f2', '#c4c6da', '#bd93f9'),
  mocha: palette('#1e1e2e', '#29293c', '#cdd6f4', '#a6adc8', '#f5c2e7'),
  gruvbox: palette('#282828', '#32302f', '#ebdbb2', '#bdae93', '#fabd2f'),
}

export type Palette = ReturnType<typeof palette>
export type Theme = { name: keyof typeof palettes | 'system' | 'custom', custom?: Palette }
const keys = Object.keys(palettes.dark) as (keyof Palette)[]

const luminance = (hex: string) => {
  const channel = (offset: number) => {
    const v = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

export const lightPalette = (colors: Palette) => luminance(colors['--stub-background']) > luminance(colors['--stub-text'])

const readable = (colors: Palette, background: string) => {
  const light = lightPalette(colors)
  const base = luminance(background) + .05
  return [colors['--stub-text'], colors['--stub-muted'], colors['--stub-accent']].every(foreground => {
    const ratio = base / (luminance(foreground) + .05)
    return (light ? ratio : 1 / ratio) >= 4.5
  })
}

// A low-contrast mix must not turn a readable palette into an unreadable button.
export const surfaceColors = (colors: Palette) => {
  const base = colors['--stub-surface']
  const mix = (ink: string, amount: number) => {
    const color = '#' + [1, 3, 5].map(i => {
      const channel = (hex: string) => Number.parseInt(hex.slice(i, i + 2), 16)
      return Math.round(channel(base) * (1 - amount) + channel(ink) * amount).toString(16).padStart(2, '0')
    }).join('')
    return readable(colors, color) ? color : base
  }
  return {
    '--stub-control': mix(colors['--stub-text'], .07),
    '--stub-hover': mix(colors['--stub-text'], .12),
    '--stub-tint': mix(colors['--stub-accent'], .09),
  }
}

// Import a fixed set of opaque colors, never a stylesheet. All foregrounds must work on both surfaces.
export const parsePalette = (input: unknown): Palette | undefined => {
  if (!input || typeof input !== 'object' || Object.keys(input).length !== keys.length) return
  const colors = input as Palette
  if (!keys.every(key => Object.hasOwn(colors, key) && typeof colors[key] === 'string' && /^#[0-9a-f]{6}$/i.test(colors[key]))) return
  if (readable(colors, colors['--stub-background']) && readable(colors, colors['--stub-surface'])) return colors
}

export const decodeTheme = (raw: string | null): Theme => {
  if (raw && raw.length <= 1024) {
    try {
      const { name, custom } = JSON.parse(raw)
      const colors = parsePalette(custom)
      if (typeof name === 'string' && (Object.hasOwn(palettes, name) || name === 'system' || (name === 'custom' && colors))) {
        return { name: name as Theme['name'], custom: colors }
      }
    } catch { /* Ignore an unreadable preference. */ }
  }
  return { name: 'dark' }
}

export const colorsOf = ({ name, custom }: Theme, light: boolean) =>
  name === 'system' ? (light ? palettes.light : palettes.dark) : name === 'custom' ? custom ?? palettes.dark : palettes[name]

export const readTheme = () => settings.getItem(THEME_KEY)
export const watchTheme = (notify: () => void) => settings.watch(THEME_KEY, notify)
export const saveTheme = (choice: Theme) => {
  if (choice.name === 'dark' && !choice.custom) settings.removeItem(THEME_KEY)
  else settings.setItem(THEME_KEY, JSON.stringify(choice))
}

export const MIN_SIZE = 80
export const MAX_SIZE = 140
export const SIZE_STEP = 5
export const validSize = (size: number) => Number.isInteger(size) && size >= MIN_SIZE && size <= MAX_SIZE && size % SIZE_STEP === 0

// Screen size belongs to the device. A TV's confirmed size must not propagate to a phone.
export const readSize = () => {
  try {
    const size = Number(globalThis.localStorage.getItem(UI_SIZE_KEY))
    if (validSize(size)) return size
  } catch { /* Browser storage unavailable. */ }
  return 100
}
const listeners = new Set<() => void>()
export const watchSize = (notify: () => void) => {
  const changed = (event: StorageEvent) => { if (!event.key || event.key === UI_SIZE_KEY) notify() }
  listeners.add(notify)
  globalThis.addEventListener?.('storage', changed)
  return () => {
    listeners.delete(notify)
    globalThis.removeEventListener?.('storage', changed)
  }
}
export const saveSize = (size: number) => {
  if (!validSize(size)) return
  if (size === 100) globalThis.localStorage.removeItem(UI_SIZE_KEY)
  else globalThis.localStorage.setItem(UI_SIZE_KEY, String(size))
  for (const notify of listeners) notify()
}
