// Stub's text in the viewer's language, through react-intl. Each message is written in the code in English, its
// defaultMessage, with that English as its id (`formatjs/enforce-id` with `[content]`, vite.config.ts, writes it), so
// English loads no catalogue; src/locales/<tag>.json holds each other language's text by id, and
// `npm run i18n:check` keeps the two in step. A description is part of the id (`Play#verb`), which tells apart two
// messages spelled alike. Components format with useIntl().formatMessage: <FormattedMessage> renders, but its React 19
// type is no JSX element under preact/compat's (TS2786).

import { parse, TYPE, type MessageFormatElement } from '@formatjs/icu-messageformat-parser'
import { createIntl, createIntlCache, type IntlShape } from 'react-intl'

import { saidOf, type Said, type SaidValue } from './said'

import { formatLocale, isRightToLeft, uiLanguage } from './languages'

export { LANGUAGE_KEY, OFFERED, automaticLanguage, bestLanguage, contentLanguage, formatLocale, isRightToLeft, pickLanguage, readPickedLanguage, uiLanguage } from './languages'
export type { Said } from './said'

/** A language's text by message id. */
export type Catalogue = Readonly<Record<string, string>>

/**
 * How `intl.formatList` joins names (studios, genres, artists): narrow conjunction writes US English as stub always
 * joined them, `A, B, C`, and each other language its own way, `A、B、C` in Japanese, `A, B und C` in German.
 */
export const NAME_LIST = { type: 'conjunction', style: 'narrow' } as const

const cache = createIntlCache()

// U+2068 and U+2069 around each plain value, as <bdi> would: in a right to left sentence a Latin name otherwise takes the
// punctuation beside it into its own order. On the parsed message, the one place a value is told from a branch's text
const isolated = (elements: MessageFormatElement[]) => elements.flatMap((element): MessageFormatElement[] =>
  element.type === TYPE.argument ? [{ type: TYPE.literal, value: '\u2068' }, element, { type: TYPE.literal, value: '\u2069' }]
  : element.type === TYPE.tag ? [{ ...element, children: isolated(element.children) }]
  : element.type === TYPE.select || element.type === TYPE.plural
    ? [{ ...element, options: Object.fromEntries(Object.entries(element.options).map(([key, option]) => [key, { ...option, value: isolated(option.value) }])) }]
  : [element])

/**
 * `parts` joined by `joiner`, the empty ones left out, for a line of facts such as `ONA · 19 March 2026 · 1 Episode`.
 * Right to left, each part is isolated as a message's values are: a Latin `ONA` before a date that opens on a digit
 * would otherwise take the day into its own left to right run, away from its month.
 */
export const joinFacts = (parts: readonly (string | null | undefined)[], joiner = ' · '): string => {
  const named = parts.filter((part): part is string => !!part)
  return (isRightToLeft(intl.locale) ? named.map(part => `\u2068${part}\u2069`) : named).join(joiner)
}

// a message that does not parse stays text, which formatjs answers with its English, as in any other language
const isolatedText = (text: string) => {
  try { return isolated(parse(text)) } catch { return text }
}

// English shown, the defaultLocale is the browser's own English: against plain `en`, react-intl reports each message
// of an en-GB page missing and writes its numbers in `en`
const intlOf = (language: string, locale: string, messages: Record<string, string | MessageFormatElement[]>) =>
  createIntl({ locale, defaultLocale: language === 'en' ? locale : 'en', messages: messages as Record<string, string> }, cache)

/**
 * The page's react-intl object, which RawIntlProvider hands to every component's useIntl(), for text written outside
 * a component. startLanguage() replaces it, so read it where the text is shown, never at module scope.
 */
export let intl: IntlShape = intlOf('en', 'en', {})

const written = (value: SaidValue): string | number =>
  typeof value !== 'object' ? value
  : 'time' in value ? intl.formatTime(value.time, { hour: '2-digit', minute: '2-digit' })
  : 'list' in value ? intl.formatList(value.list.map(item => String(written(item))), value.join === 'and' ? { type: 'conjunction' } : NAME_LIST)
  : wordsOf(value)

/** `said` in the language shown: one of stub's messages with its values written in, or a site's own words as they came. */
export const wordsOf = (said: Said): string => {
  if (typeof said === 'string') return said
  // a descriptor the linter and `formatjs extract` leave alone, held in a variable: each message is read where
  // forPage.formatMessage writes it, and its id is its English
  const descriptor = { id: said.message, defaultMessage: said.message }
  return intl.formatMessage(descriptor, said.values && Object.fromEntries(Object.entries(said.values).map(([name, value]) => [name, written(value)])))
}

/** The words saidError gave an error, in the language shown, or else `otherwise`: an error's own message is for the console. */
export const wordsOfError = (error: unknown, otherwise: string): string => {
  const said = saidOf(error)
  return typeof said === 'string' ? otherwise : wordsOf(said)
}

// one chunk per language, by its path as the pattern writes it. No type argument: Vitest 5 leaves a module out of its
// on-disk cache only when its source reads `import.meta.glob(`, and `glob<Catalogue>(` kept the catalogues found
// before src/locales existed (2026-10-26)
const CATALOGUES = import.meta.glob('../locales/*.json', { import: 'default' }) as Record<string, () => Promise<Catalogue>>

/**
 * Shows `language` on this page from now on: loads its catalogue, makes `intl` write in it, with dates and numbers in
 * formatLocale(), and marks `<html>` with its `lang` and, right to left, its `dir`. A catalogue that fails to load
 * leaves the page in English until the next load. Returns the new `intl`.
 */
export const startLanguage = async ({ language = uiLanguage(), languages, catalogues = CATALOGUES, html = globalThis.document?.documentElement }: {
  language?: string
  /** The browser's languages, which formatLocale() reads. */
  languages?: readonly string[]
  /** Each catalogue's loader by its path, `../locales/<tag>.json`. */
  catalogues?: Readonly<Record<string, () => Promise<Catalogue>>>
  html?: HTMLElement
} = {}) => {
  const catalogue = language === 'en' ? {} : await catalogues[`../locales/${language}.json`]?.().catch(() => undefined)
  const shown = catalogue ? language : 'en'
  const messages = catalogue && isRightToLeft(shown)
    ? Object.fromEntries(Object.entries(catalogue).map(([id, text]) => [id, isolatedText(text)]))
    : catalogue ?? {}
  intl = intlOf(shown, formatLocale(shown, languages), messages)
  if (html) {
    html.lang = shown
    if (isRightToLeft(shown)) html.dir = 'rtl'
    else html.removeAttribute('dir')
  }
  return intl
}
