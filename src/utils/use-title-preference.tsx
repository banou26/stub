import type { ComponentChildren } from 'preact'
import type { DisplayTitle, TitlePreference } from './title-preference'

import { createContext } from 'preact'
import { useContext } from 'preact/hooks'

import { preferredTitle, readTitlePreference, watchTitlePreference } from './title-preference'
import { useSetting } from './use-setting'

const Preference = createContext<TitlePreference>('')

/** Share one settings subscription across all the visible posters. */
export const TitlePreferenceProvider = ({ children }: { children: ComponentChildren }) => (
  <Preference.Provider value={useSetting(readTitlePreference, watchTitlePreference)}>{children}</Preference.Provider>
)

export const useTitlePreference = () => useContext(Preference)

export const useDisplayTitle = <T extends DisplayTitle>(titles: readonly T[] | null | undefined, extra?: readonly T[] | null) =>
  preferredTitle(titles, useTitlePreference(), extra)
