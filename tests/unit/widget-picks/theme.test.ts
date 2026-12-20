import { describe, expect, test } from 'vite-plus/test'

import type { Accent, Theme } from '../../widget-picks-social'

import { contrast, themeStyle } from '../../../src/widget-picks/theme'
import { ACCENTS, THEME_CONTROLS, THEMES, widgetThemeOf } from '../../widget-picks-social'

// The colours the widget draws in, from the theme Social tells, over every page theme and accent Social offers
// (tests/widget-picks-social.ts, copied from Social's src/app/tokens.ts and src/ui/widget-frame.tsx).

const PAIRS = (Object.keys(THEMES) as Theme[]).flatMap(theme => [null, ...Object.keys(ACCENTS) as Accent[]].map(accent => [theme, accent] as const))

const legacy = (theme: Theme, accent: Accent | null) => {
  const told = widgetThemeOf(theme, accent)
  const { control: _control, accentText: _accent, ...colors } = told.colors
  return { ...told, colors }
}

describe('an older Social, which tells no control or on-accent colour', () => {
  test('a control\'s border stands 3 to 1 on every surface, and text on the accent 4.5 to 1, on every theme and accent', () => {
    for (const [theme, accent] of PAIRS) {
      const style = themeStyle(legacy(theme, accent))
      for (const surface of ['--bg', '--panel', '--raised']) {
        expect(contrast(style['--control']!, style[surface]!), `${theme} ${accent} control on ${surface}`).toBeGreaterThanOrEqual(3)
      }
      expect(contrast(style['--on-accent']!, style['--accent']!), `${theme} ${accent}`).toBeGreaterThanOrEqual(4.5)
      // the focus ring, drawn in the accent on the widget's background
      expect(contrast(style['--accent']!, style['--bg']!), `${theme} ${accent}`).toBeGreaterThanOrEqual(3)
    }
  })

  test('the derived border is no further from the theme\'s line than Social\'s own needs to be', () => {
    for (const theme of Object.keys(THEMES) as Theme[]) {
      const style = themeStyle(legacy(theme, null))
      expect(contrast(style['--control']!, THEMES[theme].bg), theme).toBeLessThanOrEqual(contrast(THEME_CONTROLS[theme], THEMES[theme].bg) + 0.5)
    }
  })
})

describe('a newer Social', () => {
  test('its own control and on-accent colours are used as told', () => {
    for (const [theme, accent] of PAIRS) {
      const told = widgetThemeOf(theme, accent)
      const onAccent = accent === null ? THEMES[theme].accentText : ACCENTS[accent][THEMES[theme].light ? 'light' : 'dark'].text
      const style = themeStyle(told)
      expect(style['--control']).toBe(THEME_CONTROLS[theme])
      expect(style['--on-accent']).toBe(onAccent)
    }
  })
})

describe('a theme read defensively', () => {
  test('a colour missing or not a 6 digit hex is Steel\'s, and nothing throws', () => {
    const steel = themeStyle(legacy('steel', null))
    for (const told of [undefined, null, 'steel', 42, {}, { colors: null }, { colors: 'x' }, { mode: 'light', colors: { bg: 'red', text: '#fff', control: 'url(x)', accentText: 7 } }]) {
      const style = themeStyle(told)
      for (const name of ['--bg', '--text', '--control', '--on-accent']) expect(style[name], `${JSON.stringify(told)} ${name}`).toBe(steel[name])
    }
  })

  test('the page\'s mode sets the widget\'s colour scheme', () => {
    expect(themeStyle(widgetThemeOf('daylight', null))['color-scheme']).toBe('light')
    expect(themeStyle(widgetThemeOf('steel', null))['color-scheme']).toBe('dark')
    expect(themeStyle({ mode: 'sepia' })['color-scheme']).toBe('dark')
  })
})
