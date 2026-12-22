import { languageTag } from '@banou/media-player/language'

import offered from '../i18n/offered.json' with { type: 'json' }

let names: Map<string, string> | undefined
const key = (label: string) => label.normalize('NFKC').trim().toLowerCase()

// A service can display a menu in a language different from both the browser and Stub.
const translatedNames = () => {
  if (names) return names
  names = new Map()
  const tags = new Set([...offered, ...offered.map(locale => locale.split('-')[0]!), 'es-ES', 'pt-PT', 'en-US', 'en-GB'])
  for (const locale of offered) {
    const display = new Intl.DisplayNames(locale, { type: 'language', fallback: 'none' })
    for (const tag of tags) {
      const name = display.of(tag)
      if (name) names.set(key(name), tag)
    }
  }
  return names
}

/** A language hint for a track label. Opaque source IDs and unknown names have no hint. */
export const trackLanguage = (label: string) => languageTag(label) ?? translatedNames().get(key(label))
