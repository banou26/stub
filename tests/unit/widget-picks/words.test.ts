import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { parse, TYPE } from '@formatjs/icu-messageformat-parser'
import { createIntl } from 'react-intl'
import { describe, expect, test } from 'vite-plus/test'

import appConfig from '../../../vite.config'
import OFFERED from '../../../src/i18n/offered.json'
import { isRightToLeft as appRightToLeft } from '../../../src/i18n/languages'
import { MESSAGE_IDS, MESSAGES, widgetWords } from '../../../src/widget-picks/messages'
import { CATALOGUES, completeOf, isRightToLeft, languageOf, writerOf } from '../../../src/widget-picks/words'

const ROOT = join(import.meta.dirname, '..', '..', '..')

// the words the widget brought to stub's catalogues; every other one it shows is a message stub's own pages show
const NEW = [
  'Pick anime', 'Edit picks', 'No anime picked yet.', 'Your picks', 'Done', 'Saving...', 'Saved', 'Not saved.', 'Try again',
  'Search did not answer.', 'Search is not allowed here.', 'Added', 'Full', 'Clear search', 'Add {name}',
]

const sources = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? (['generated', 'widget-picks'].includes(entry.name) ? [] : sources(join(directory, entry.name)))
  : /\.tsx?$/.test(entry.name) ? [join(directory, entry.name)]
  : [])

describe('the widget\'s words', () => {
  test('are the 15 new ones and messages stub\'s own pages already show', () => {
    const app = sources(join(ROOT, 'src')).map(file => readFileSync(file, 'utf8')).join('\n')
    const reused = MESSAGE_IDS.filter(id => !NEW.includes(id))
    expect(NEW.filter(id => !MESSAGE_IDS.includes(id))).toEqual([])
    expect(reused.filter(id => !app.includes(`id: '${id}'`))).toEqual([])
  })

  test('are written in every language stub offers, so each is used whole', () => {
    expect(Object.keys(CATALOGUES).sort()).toEqual(OFFERED.filter(language => language !== 'en').sort())
  })

  test('the control: a language missing one word is not used at all', () => {
    const whole = Object.fromEntries(MESSAGE_IDS.map(id => [id, `fr ${id}`]))
    const { [MESSAGES.full.id]: _, ...short } = whole
    expect(Object.keys(completeOf({ '../locales/fr.json': whole, '../locales/de.json': short }))).toEqual(['fr'])
  })

  // stub's own pages show none of the 15, so the app's builds leave them out and build/index.js ships as it did before
  // the widget: each catalogue's chunk the same bytes
  test('stay out of the app\'s language chunks, which keep every other word of a catalogue', () => {
    type Words = { name: string, transform: { filter: { id: RegExp }, handler: (code: string, id: string) => { code: string } } }
    const plugins = [appConfig({ command: 'build', mode: 'production' }).plugins].flat(3) as Words[]
    const words = plugins.find(plugin => plugin?.name === 'stub-app-words')
    expect(words?.transform.filter.id.test(join(ROOT, 'src/locales/fr.json'))).toBe(true)
    const app = sources(join(ROOT, 'src')).map(file => readFileSync(file, 'utf8')).join('\n')
    expect(NEW.filter(id => app.includes(`id: '${id}'`))).toEqual([])
    for (const language of OFFERED.filter(one => one !== 'en')) {
      const file = join(ROOT, `src/locales/${language}.json`)
      const catalogue = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>
      const kept = JSON.parse(words!.transform.handler(readFileSync(file, 'utf8'), file).code) as Record<string, string>
      expect(kept, language).toEqual(Object.fromEntries(Object.entries(catalogue).filter(([id]) => !NEW.includes(id))))
    }
  })

  test('the bundle keeps the widget\'s words of a catalogue and none of stub\'s others', () => {
    const french = JSON.parse(readFileSync(join(ROOT, 'src/locales/fr.json'), 'utf8')) as Record<string, string>
    const kept = widgetWords(french)
    expect(Object.keys(kept).sort()).toEqual([...MESSAGE_IDS].sort())
    expect(kept['Full screen']).toBeUndefined()
    expect(kept['Pick anime']).toBe(french['Pick anime'])
  })

  test('hold no ICU form but plain values, the ones their English names, in any catalogue', () => {
    const valuesOf = (text: string) => parse(text).flatMap((element) => {
      if (element.type === TYPE.literal) return []
      if (element.type === TYPE.argument) return [element.value]
      return [`unexpected ${TYPE[element.type]}`]
    }).sort()
    for (const [language, catalogue] of Object.entries(CATALOGUES)) {
      for (const id of MESSAGE_IDS) expect(valuesOf(catalogue[id]!), `${language} ${id}`).toEqual(valuesOf(id))
    }
  })

  test('are written as react-intl writes stub\'s pages, values isolated right to left as stub isolates them', () => {
    for (const language of ['en', ...Object.keys(CATALOGUES)]) {
      const write = writerOf(language)
      const intl = createIntl({ locale: language, defaultLocale: 'en', messages: CATALOGUES[language] ?? {}, onError: () => {} })
      for (const message of Object.values(MESSAGES)) {
        const values = { name: 'Frieren: Beyond Journey’s End', term: 'frieren' }
        const ours = write(message, values)
        const theirs = intl.formatMessage(message, values)
        if (isRightToLeft(language) && /\{\w+\}/.test(message.id)) {
          expect(ours, `${language} ${message.id}`).toContain(`\u2068${message.id.includes('{name}') ? values.name : values.term}\u2069`)
          expect(ours.replace(/[\u2068\u2069]/g, ''), `${language} ${message.id}`).toBe(theirs)
        } else {
          expect(ours, `${language} ${message.id}`).toBe(theirs)
        }
      }
    }
  })
})

describe('the language the widget speaks', () => {
  test('is the viewer\'s first that it has whole, as stub picks its own, else English', () => {
    expect(languageOf(['fr-CA', 'en'])).toBe('fr')
    expect(languageOf(['pt-PT'])).toBe('pt-BR')
    expect(languageOf(['zh-TW'])).toBe('zh-Hant')
    expect(languageOf(['es-MX'])).toBe('es-419')
    expect(languageOf(['xx', 'de-AT'])).toBe('de')
    expect(languageOf(['en-GB', 'fr'])).toBe('en')
    expect(languageOf(['eo'])).toBe('en')
    expect(languageOf([])).toBe('en')
  })

  test('reads right to left exactly where stub\'s pages do', () => {
    for (const language of [...OFFERED, 'fa', 'ur', 'yi', 'he-IL', 'ar-EG']) expect(isRightToLeft(language), language).toBe(appRightToLeft(language))
  })
})
