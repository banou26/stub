import { settings } from '../settings-store'

export const TITLE_LANGUAGE_KEY = 'stub.title-language'
export type TitlePreference = '' | 'en' | 'jp-en' | 'jp'
export type DisplayTitle = { title: string, language?: string | null }

const preference = (value: string | null): TitlePreference =>
  value === 'en' || value === 'jp-en' || value === 'jp' ? value : ''

export const readTitlePreference = () => preference(settings.getItem(TITLE_LANGUAGE_KEY))
export const watchTitlePreference = (listener: () => void) => settings.watch(TITLE_LANGUAGE_KEY, listener)
export const setTitlePreference = (value: string) => {
  try {
    if (preference(value)) settings.setItem(TITLE_LANGUAGE_KEY, value)
    else settings.removeItem(TITLE_LANGUAGE_KEY)
  } catch {}
}

/** The worker already put the automatic title first. Only choose among its names for display. */
export const preferredTitle = <T extends DisplayTitle>(
  titles: readonly T[] | null | undefined, choice: TitlePreference, extra?: readonly T[] | null,
) => {
  if (choice) {
    // AniList uses jp for a work's own title, including Korean and Chinese works. AniDB uses ja.
    const matches = ({ language, title }: T) => (language === choice || (choice === 'jp' && language === 'ja')) && title.trim()
    const selected = titles?.find(matches) ?? extra?.find(matches)
    if (selected) return selected
  }
  return titles?.[0]?.title ? titles[0] : extra?.[0]
}
