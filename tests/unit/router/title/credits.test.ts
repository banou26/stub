import { afterEach, describe, expect, test } from 'vite-plus/test'

import { startLanguage } from '../../../../src/i18n'
import { castIn, characterFacts, creditLanguages, enrichTitleCredits, filterCast, genderLabel, languageLabel, roleLabel } from '../../../../src/router/title/credits'

const actor = (name: string, language: string) => ({ name, language })

// Cowboy Bebop's first three, as AniList voices them
const BEBOP = [
  { name: 'Spike Spiegel', role: 'MAIN', voiceActors: [actor('Kouichi Yamadera', 'ja'), actor('Steven Blum', 'en'), actor('José Gilberto Vilchis', 'es')] },
  { name: 'Faye Valentine', role: 'MAIN', voiceActors: [actor('Wendee Lee', 'en'), actor('Sherry Lynn', 'en'), actor('Carmen Ambrós', 'es')] },
  { name: 'Ein', role: 'BACKGROUND', voiceActors: [actor('Kouichi Yamadera', 'ja'), actor('Alfonso Ramírez', 'es')] },
]

test('Japanese comes first and is selected, then the languages voicing the most characters', () => {
  expect(creditLanguages(BEBOP)).toEqual({ options: ['ja', 'es', 'en'], selected: 'ja' })
})

test('with no Japanese, the language voicing the most is selected', () => {
  const dubbed = BEBOP.map(character => ({ ...character, voiceActors: character.voiceActors.filter(({ language }) => language !== 'ja') }))
  expect(creditLanguages(dubbed)).toEqual({ options: ['es', 'en'], selected: 'es' })
  expect(creditLanguages([BEBOP[1]!]).selected).toBe('en')
})

test('one language draws no picker', () => {
  expect(creditLanguages([{ name: 'Ein', voiceActors: [actor('Kouichi Yamadera', 'ja')] }])).toEqual({ options: [], selected: 'ja' })
  expect(creditLanguages([])).toEqual({ options: [], selected: undefined })
})

test('the cast in one language keeps a character with no actor in it, stacking two', () => {
  const cast = castIn(BEBOP, 'en')
  expect(cast.map(({ name, actors }) => [name, actors.map(({ name }) => name)])).toEqual([
    ['Spike Spiegel', ['Steven Blum']],
    ['Faye Valentine', ['Wendee Lee', 'Sherry Lynn']],
    ['Ein', []],
  ])
})

test('roles and languages read as words', () => {
  expect(roleLabel('SUPPORTING')).toBe('Supporting')
  expect(roleLabel(null)).toBeUndefined()
  expect(languageLabel('ja')).toBe('Japanese')
  expect(languageLabel('Klingon')).toBe('Klingon')
})

test('each role AniList names, and one it does not as the source wrote it', () => {
  expect(['MAIN', 'SUPPORTING', 'BACKGROUND', 'GUEST'].map(roleLabel)).toEqual(['Main', 'Supporting', 'Background', 'GUEST'])
})

// AniList's age is free text and its gender usually Male, Female or Non-binary, as the rig's Spec Sequel has them
test('a character\'s age and gender read as one line, an age alone as its bare number, and neither as no line', () => {
  expect([
    characterFacts({ age: '17', gender: 'Female' }),
    characterFacts({ age: '17-18', gender: 'Male' }),
    characterFacts({ age: null, gender: 'Non-binary' }),
    characterFacts({ age: '24', gender: null }),
    characterFacts({ age: '16 (Part 1), 19 (Part 2)', gender: 'Male' }),
    characterFacts({ age: null, gender: null }),
    characterFacts({}),
  ]).toEqual(['17, Female', '17-18, Male', 'Non-binary', '24', '16 (Part 1), 19 (Part 2), Male', undefined, undefined])
})

test('AniList\'s three genders read as words of their own, in any case, and any other as AniList gives it', () => {
  expect(['Male', 'female', 'NON-BINARY', 'Genderfluid', 'Agender', null, ''].map(genderLabel))
    .toEqual(['Male', 'Female', 'Non-binary', 'Genderfluid', 'Agender', undefined, undefined])
})

test('the languages AniList voices read in English', () => {
  expect(['ja', 'en', 'es', 'pt', 'fr', 'de', 'it', 'ko', 'zh', 'he', 'hu', 'fil'].map(languageLabel))
    .toEqual(['Japanese', 'English', 'Spanish', 'Portuguese', 'French', 'German', 'Italian', 'Korean', 'Chinese', 'Hebrew', 'Hungarian', 'Filipino'])
})

describe('in another language', () => {
  afterEach(() => startLanguage({ language: 'en', languages: ['en-US'] }))

  test('a language reads as a menu entry in it, capitalized where Intl writes it lowercase', async () => {
    await startLanguage({ language: 'fr', languages: ['fr-FR'] })
    expect(['ja', 'en', 'xx'].map(languageLabel)).toEqual(['Japonais', 'Anglais', 'xx'])
    await startLanguage({ language: 'ru', languages: ['ru-RU'] })
    expect(['ja', 'en'].map(languageLabel)).toEqual(['Японский', 'Английский'])
  })

  test('a gender reads in its catalogue, an age and one it does not name as AniList wrote them', async () => {
    await startLanguage({ language: 'fr', languages: ['fr-FR'] })
    expect([characterFacts({ age: '17', gender: 'Female' }), characterFacts({ age: '40s', gender: 'Male' }), characterFacts({ gender: 'Non-binary' })])
      .toEqual(['17, Féminin', '40s, Masculin', 'Non binaire'])
    expect(genderLabel('Genderfluid')).toBe('Genderfluid')
    await startLanguage({ language: 'ja', languages: ['ja-JP'] })
    expect([characterFacts({ age: '17', gender: 'Female' }), characterFacts({ gender: 'Male' })]).toEqual(['17, 女性', '男性'])
  })

  test('a role reads in its catalogue, and one it does not name as the source wrote it', async () => {
    await startLanguage({ language: 'de', languages: ['de-DE'] })
    expect(['MAIN', 'SUPPORTING', 'BACKGROUND', 'GUEST'].map(roleLabel)).toEqual(['Hauptrolle', 'Nebenrolle', 'Statist', 'GUEST'])
  })
})

test('live action names no language: no picker, and every actor is drawn', () => {
  const cast = [{ name: 'Walter White', voiceActors: [{ name: 'Bryan Cranston', language: null }] }]
  const languages = creditLanguages(cast)
  expect(languages).toEqual({ options: [], selected: undefined })
  expect(castIn(cast, languages.selected)[0]!.actors.map(({ name }) => name)).toEqual(['Bryan Cranston'])
})

test('filterCast matches character or actor names case- and diacritic-insensitively', () => {
  const cast = castIn([
    { name: 'Café Manager', voiceActors: [{ name: 'José García', language: null }] },
    { name: 'Jesse Pinkman', voiceActors: [{ name: 'Aaron Paul', language: null }] },
  ], undefined)
  expect(filterCast(cast, '').map(c => c.name)).toEqual(['Café Manager', 'Jesse Pinkman'])
  expect(filterCast(cast, 'cafe').map(c => c.name)).toEqual(['Café Manager'])
  expect(filterCast(cast, 'garcia').map(c => c.name)).toEqual(['Café Manager'])
  expect(filterCast(cast, 'aaron').map(c => c.name)).toEqual(['Jesse Pinkman'])
  expect(filterCast(cast, 'missing')).toEqual([])
})

test('enrichTitleCredits backfills missing actor photos, character stills, and IMDb URIs without duplicating', () => {
  const existingChars = [
    { name: 'Walter White', image: null, url: null, role: null, voiceActors: [{ uri: 'tvmaze:1', name: 'Bryan Cranston', image: null, url: null, language: null }] },
  ]
  const existingStaff = [
    { uri: null, name: 'Vince Gilligan', image: null, url: null, roles: ['Creator'] },
  ]
  const imdbCredits = {
    characters: [
      {
        names: ['Walter White'],
        image: 'https://m.media-amazon.com/walt._V1_UY256_.jpg',
        voiceActors: [{ language: null, person: { id: 'imdb:nm0186505', name: 'Bryan Cranston', image: 'https://m.media-amazon.com/bryan._V1_UY256_.jpg', url: 'https://www.imdb.com/name/nm0186505' } }],
      },
      {
        names: ['Jesse Pinkman'],
        voiceActors: [{ language: null, person: { id: 'imdb:nm0666739', name: 'Aaron Paul', image: 'https://m.media-amazon.com/aaron._V1_UY256_.jpg', url: 'https://www.imdb.com/name/nm0666739' } }],
      },
    ],
    staff: [{ person: { id: 'imdb:nm0319213', name: 'Vince Gilligan', image: 'https://m.media-amazon.com/vince._V1_UY256_.jpg', url: 'https://www.imdb.com/name/nm0319213' }, roles: ['Creator'] }],
  }

  const enriched = enrichTitleCredits(existingChars, existingStaff, imdbCredits)
  expect(enriched.characters).toHaveLength(2)
  expect(enriched.characters[0]).toEqual({
    name: 'Walter White',
    image: 'https://m.media-amazon.com/walt._V1_UY256_.jpg',
    url: null,
    role: null,
    voiceActors: [{
      uri: 'imdb:nm0186505',
      name: 'Bryan Cranston',
      image: 'https://m.media-amazon.com/bryan._V1_UY256_.jpg',
      url: 'https://www.imdb.com/name/nm0186505',
      language: null,
    }],
  })
  expect(enriched.staff[0]).toEqual({
    uri: 'imdb:nm0319213',
    name: 'Vince Gilligan',
    image: 'https://m.media-amazon.com/vince._V1_UY256_.jpg',
    url: 'https://www.imdb.com/name/nm0319213',
    roles: ['Creator'],
  })
})
