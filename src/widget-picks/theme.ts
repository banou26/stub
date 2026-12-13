const HEX = /^#[0-9a-f]{6}$/i

const channel = (value: number) => {
  const c = value / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

const rgb = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const
}

const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex)
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/** WCAG's contrast ratio of two 6 digit hex colours. */
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

const mix = (from: string, to: string, share: number) => {
  const [a, b] = [rgb(from), rgb(to)]
  return `#${a.map((value, i) => Math.round(value + (b[i]! - value) * share).toString(16).padStart(2, '0')).join('')}`
}

// Social's Steel, for a theme told with a colour missing or not a 6 digit hex
const STEEL = { bg: '#13161a', panel: '#20252c', raised: '#2b333e', text: '#f0f2f5', muted: '#adb5c0', line: '#38414e', accent: '#8cb4d8' }

const colourOf = (value: unknown, fallback: string) => typeof value === 'string' && HEX.test(value) ? value : fallback

/**
 * The page's theme, as Social tells it in `watch`, as the widget's custom properties on its root. Read defensively, so a
 * theme missing a colour or naming one Social does not write never throws: that colour is Steel's. A control's border
 * (`colors.control`) and the text drawn on the accent (`colors.accentText`) are Social's own where it tells them, which
 * an older Social does not: then the first is the theme's line moved toward its text until it stands 3 to 1 on every
 * surface, as Social builds its own, and the second the theme's text or background, whichever reads better on the
 * accent.
 */
export const themeStyle = (theme: unknown): Record<string, string> => {
  const told = (theme as { mode?: unknown, colors?: Record<string, unknown> } | null | undefined) ?? {}
  const toldColours = typeof told.colors === 'object' && told.colors !== null ? told.colors : {}
  const colours = Object.fromEntries(Object.entries(STEEL).map(([name, fallback]) => [name, colourOf(toldColours[name], fallback)])) as typeof STEEL
  const surfaces = [colours.bg, colours.panel, colours.raised]
  let control = colours.line
  for (let share = 0.05; share <= 1 && surfaces.some(surface => contrast(control, surface) < 3); share += 0.05) control = mix(colours.line, colours.text, share)
  const onAccent = contrast(colours.text, colours.accent) >= contrast(colours.bg, colours.accent) ? colours.text : colours.bg
  return {
    'color-scheme': told.mode === 'light' ? 'light' : 'dark',
    '--bg': colours.bg,
    '--panel': colours.panel,
    '--raised': colours.raised,
    '--text': colours.text,
    '--muted': colours.muted,
    '--line': colours.line,
    '--control': colourOf(toldColours.control, control),
    '--accent': colours.accent,
    '--on-accent': colourOf(toldColours.accentText, onAccent),
  }
}
