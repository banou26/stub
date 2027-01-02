import { useSyncExternalStore } from 'preact/compat'
import { useLayoutEffect, useMemo } from 'preact/hooks'

import { colorsOf, decodeTheme, lightPalette, palettes, readSize, readTheme, surfaceColors, watchSize, watchTheme } from '../utils/appearance'
import { useMediaQuery } from '../utils/use-media-query'

export const useTheme = () => {
  const raw = useSyncExternalStore(watchTheme, readTheme)
  const choice = useMemo(() => decodeTheme(raw), [raw])
  const light = useMediaQuery('(prefers-color-scheme: light)')
  return { choice, colors: colorsOf(choice, light), light }
}

const BuiltinAppearance = () => {
  const { colors } = useTheme()
  const size = useSyncExternalStore(watchSize, readSize)
  useLayoutEffect(() => {
    const root = document.documentElement
    if (colors === palettes.dark) return
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name=theme-color]')
    const prior = themeColor?.content
    if (themeColor) themeColor.content = colors['--stub-background']
    root.dataset.stubPalette = lightPalette(colors) ? 'light' : 'dark'
    const variables = { ...colors, ...surfaceColors(colors) }
    for (const [key, value] of Object.entries(variables)) root.style.setProperty(key, value)
    return () => {
      if (themeColor && prior != null) themeColor.content = prior
      delete root.dataset.stubPalette
      for (const key of Object.keys(variables)) root.style.removeProperty(key)
    }
  }, [colors])
  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--stub-size', String(size / 100))
    root.toggleAttribute('data-stub-enlarged', size > 100)
    return () => {
      root.style.removeProperty('--stub-size')
      delete root.dataset.stubEnlarged
    }
  }, [size])
  return null
}

export default BuiltinAppearance
