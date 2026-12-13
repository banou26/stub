import type { MessageDescriptor } from 'react-intl'
import type { SourceCredits, SourcePerson } from '../../sources/credits'

import { defineMessages } from 'react-intl'

import { intl, joinFacts } from '../../i18n'
import { nameKey, preferPersonUri } from '../../worker/graph/plugins/credits'

type Person = { uri?: string | null, name: string, image?: string | null, url?: string | null, language?: string | null }
type StaffCredit = { uri?: string | null, name: string, image?: string | null, url?: string | null, roles?: readonly string[] | null }
type Character = { name: string, image?: string | null, url?: string | null, role?: string | null, age?: string | null, gender?: string | null, voiceActors: readonly Person[] }

/**
 * The languages the picker offers, Japanese first and selected, then the others by how many characters
 * each voices; with no Japanese, the language that voices the most is selected. No options under two
 * languages, so no picker is drawn.
 */
export const creditLanguages = (characters: readonly Character[]): { options: string[], selected: string | undefined } => {
  const counts = new Map<string, number>()
  for (const character of characters) {
    for (const language of new Set(character.voiceActors.map(actor => actor.language).filter((language): language is string => Boolean(language)))) {
      counts.set(language, (counts.get(language) ?? 0) + 1)
    }
  }
  const languages = [...counts.keys()].sort((a, b) =>
    Number(b === 'ja') - Number(a === 'ja') || counts.get(b)! - counts.get(a)! || a.localeCompare(b))
  return { options: languages.length < 2 ? [] : languages, selected: languages[0] }
}

/**
 * Every character, each with only its actors in `language`; one with none there keeps its card. With no
 * language, the actors that name none: live action's.
 */
export const castIn = <T extends Character>(characters: readonly T[], language: string | undefined): (T & { actors: T['voiceActors'][number][] })[] =>
  characters.map(character => ({ ...character, actors: character.voiceActors.filter(actor => (actor.language ?? undefined) === language) }))

const ROLES: Readonly<Record<string, MessageDescriptor>> = defineMessages({
  MAIN: { id: 'Main#character role', defaultMessage: 'Main', description: 'character role' },
  SUPPORTING: { id: 'Supporting#character role', defaultMessage: 'Supporting', description: 'character role' },
  BACKGROUND: { id: 'Background#character role', defaultMessage: 'Background', description: 'character role' },
})

export const roleLabel = (role: string | null | undefined): string | undefined =>
  !role ? undefined : ROLES[role] ? intl.formatMessage(ROLES[role]) : role

const GENDERS: Readonly<Record<string, MessageDescriptor>> = defineMessages({
  male: { id: 'Male#character gender', defaultMessage: 'Male', description: 'character gender' },
  female: { id: 'Female#character gender', defaultMessage: 'Female', description: 'character gender' },
  'non-binary': { id: 'Non-binary#character gender', defaultMessage: 'Non-binary', description: 'character gender' },
})

/** A character's gender in the language shown, for AniList's usual three, or as AniList writes any other. */
export const genderLabel = (gender: string | null | undefined): string | undefined => {
  const known = gender ? GENDERS[gender.toLowerCase()] : undefined
  return known ? intl.formatMessage(known) : gender || undefined
}

/** A character's age as AniList writes it and its gender, as one line ("17, Female"), or nothing when it has neither. */
export const characterFacts = ({ age, gender }: { age?: string | null, gender?: string | null }): string | undefined =>
  joinFacts([age, genderLabel(gender)], ', ') || undefined

/** A language code's name in the language shown, as a menu entry, or the source's own word when it is not a code. */
export const languageLabel = (language: string): string => {
  const name = /^[a-z]{2,3}$/.test(language) ? intl.formatDisplayName(language, { type: 'language' }) ?? language : language
  // Intl.DisplayNames writes a name as inside a sentence (French japonais, Russian японский), where CLDR capitalizes a
  // menu's entry; a code it has no name for stays as given
  return name === language ? name : name.charAt(0).toLocaleUpperCase(intl.locale) + name.slice(1)
}

const foldSearch = (text: string): string =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

/** Filters characters by substring match against either character name or any displayed actor name. */
export const filterCast = <T extends { name: string, actors: readonly { name: string }[] }>(
  cast: readonly T[],
  query: string,
): readonly T[] => {
  const needle = foldSearch(query.trim())
  if (!needle) return cast
  return cast.filter(entry =>
    foldSearch(entry.name).includes(needle)
    || entry.actors.some(actor => foldSearch(actor.name).includes(needle)))
}

/**
 * Enriches existing live-action characters and staff with missing actor photos, character stills,
 * external URLs, and IMDb `imdb:nm...` URIs without reordering or duplicating already listed entries.
 */
export const enrichTitleCredits = <C extends Character, S extends StaffCredit>(
  characters: readonly C[],
  staff: readonly S[],
  imdbCredits: SourceCredits | undefined,
): { characters: C[], staff: S[] } => {
  if (!imdbCredits) return { characters: [...characters], staff: [...staff] }

  const imdbActorsByName = new Map<string, SourcePerson>()
  for (const imdbChar of imdbCredits.characters) {
    for (const { person } of imdbChar.voiceActors) {
      const key = nameKey(person.name)
      if (key && !imdbActorsByName.has(key)) imdbActorsByName.set(key, person)
    }
  }

  const matchedImdbChars = new Set<number>()
  const enrichedChars: C[] = characters.length
    ? characters.map(character => {
        const actorKeys = new Set(character.voiceActors.map(actor => nameKey(actor.name)).filter(Boolean))
        const charKey = nameKey(character.name)
        const charIdx = imdbCredits.characters.findIndex(imdbChar =>
          imdbChar.voiceActors.some(({ person }) => actorKeys.has(nameKey(person.name)))
          || (charKey && imdbChar.names.some(n => nameKey(n) === charKey)))
        const matchedChar = charIdx >= 0 ? imdbCredits.characters[charIdx] : undefined
        if (charIdx >= 0) matchedImdbChars.add(charIdx)

        const voiceActors = character.voiceActors.map(actor => {
          const aKey = nameKey(actor.name)
          const imdbPerson =
            matchedChar?.voiceActors.find(({ person }) => nameKey(person.name) === aKey)?.person
            ?? (aKey ? imdbActorsByName.get(aKey) : undefined)
          if (!imdbPerson) return actor
          return {
            ...actor,
            uri: preferPersonUri(actor.uri ?? null, imdbPerson.id),
            image: actor.image ?? imdbPerson.image ?? null,
            url: actor.url ?? imdbPerson.url ?? null,
          }
        })

        return {
          ...character,
          image: character.image ?? matchedChar?.image ?? null,
          url: character.url ?? matchedChar?.url ?? null,
          voiceActors,
        }
      })
    : []

  const existingCharKeys = new Set(enrichedChars.map(c => nameKey(c.name)).filter(Boolean))
  imdbCredits.characters.forEach((imdbChar, index) => {
    if (matchedImdbChars.has(index)) return
    const primary = imdbChar.names[0]
    if (!primary || (characters.length && imdbChar.names.some(n => existingCharKeys.has(nameKey(n))))) return
    enrichedChars.push({
      name: primary,
      image: imdbChar.image ?? null,
      url: imdbChar.url ?? null,
      role: imdbChar.role ?? null,
      voiceActors: imdbChar.voiceActors.map(({ language, person }) => ({
        uri: person.id ?? null,
        name: person.name,
        image: person.image ?? null,
        url: person.url ?? null,
        language,
      })),
    } as unknown as C)
  })

  const imdbStaffByName = new Map<string, { person: SourcePerson, roles: string[] }>()
  for (const item of imdbCredits.staff) {
    const key = nameKey(item.person.name)
    if (key && !imdbStaffByName.has(key)) imdbStaffByName.set(key, item)
  }

  const seenStaffKeys = new Set<string>()
  const enrichedStaff: S[] = staff.map(person => {
    const key = nameKey(person.name)
    if (key) seenStaffKeys.add(key)
    const imdbItem = key ? imdbStaffByName.get(key) : undefined
    if (!imdbItem) return person
    return {
      ...person,
      uri: preferPersonUri(person.uri ?? null, imdbItem.person.id),
      image: person.image ?? imdbItem.person.image ?? null,
      url: person.url ?? imdbItem.person.url ?? null,
    }
  })

  if (!staff.length) {
    for (const item of imdbCredits.staff) {
      const key = nameKey(item.person.name)
      if (!key || seenStaffKeys.has(key)) continue
      seenStaffKeys.add(key)
      enrichedStaff.push({
        uri: item.person.id ?? null,
        name: item.person.name,
        image: item.person.image ?? null,
        url: item.person.url ?? null,
        roles: item.roles,
      } as unknown as S)
    }
  }

  return { characters: enrichedChars, staff: enrichedStaff }
}
