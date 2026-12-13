import type { Message } from './messages'

import { bestLanguage } from '../i18n/best-language'
import { MESSAGE_IDS } from './messages'

type Catalogue = Readonly<Record<string, string>>

// Eager, so the widget is one file. vite.widget.config.ts keeps the widget's messages alone of each catalogue, so its
// bundle carries its own words and no other of stub's
const FILES = import.meta.glob('../locales/*.json', { eager: true, import: 'default' }) as Record<string, Catalogue>

/**
 * Each catalogue of `files`, by its path, that holds every word of the widget, by its language's tag: a language is
 * used only whole, so no screen of the widget mixes two.
 */
export const completeOf = (files: Readonly<Record<string, Catalogue>>): Record<string, Catalogue> => Object.fromEntries(Object.entries(files)
  .map(([path, catalogue]) => [path.slice(path.lastIndexOf('/') + 1, -'.json'.length), catalogue] as const)
  .filter(([, catalogue]) => MESSAGE_IDS.every(id => typeof catalogue[id] === 'string')))

/** Each language the widget has every word of, by its tag, English aside. */
export const CATALOGUES: Readonly<Record<string, Catalogue>> = completeOf(FILES)

// src/i18n/languages.ts's list, which that module cannot lend: it reads the settings store, and the widget keeps none
const RIGHT_TO_LEFT = new Set(['ar', 'ckb', 'dv', 'fa', 'he', 'ps', 'sd', 'ug', 'ur', 'yi'])

/**
 * The language the widget speaks to a browser wanting `wanted`: the first the widget has every word of, as stub picks
 * its own (`bestLanguage`), else English. The widget is its own document, so `navigator.languages` is the viewer's;
 * Social tells no language.
 */
export const languageOf = (wanted: readonly string[]) => bestLanguage(wanted, ['en', ...Object.keys(CATALOGUES)]) ?? 'en'

/** Whether `language` is written right to left. */
export const isRightToLeft = (language: string) => RIGHT_TO_LEFT.has(language.split('-')[0]!)

/**
 * A writer of the widget's messages in `language`, each `{name}` filled with its value. Right to left, a value is
 * isolated (U+2068 and U+2069), as stub's pages isolate theirs, so a Latin title keeps its own order in an Arabic
 * sentence. The catalogues hold no ICU form but plain values in these messages, which tests/unit/widget-picks checks.
 */
export const writerOf = (language: string) => {
  const catalogue = CATALOGUES[language] ?? {}
  const isolate = isRightToLeft(language)
  return (message: Message, values: Readonly<Record<string, string>> = {}) =>
    (catalogue[message.id] ?? message.defaultMessage).replace(/\{(\w+)\}/g, (_, name: string) => isolate ? `\u2068${values[name] ?? ''}\u2069` : values[name] ?? '')
}

/** The language this document shows. */
export const LANGUAGE = languageOf(globalThis.navigator?.languages ?? [])

/** Writes one of the widget's messages in `LANGUAGE`. */
export const t = writerOf(LANGUAGE)
