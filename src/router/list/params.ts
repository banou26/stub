import { MEDIA, SORTS, TABS, type Shown, type Sort, type Tab } from './model'

export const MODES = ['grid', 'list'] as const

type ListView = {
  medium: Shown
  tab: Tab
  sort: Sort
  mode: typeof MODES[number]
  term: string
  page: number
}

const defaults: ListView = { medium: 'ALL', tab: 'WATCHING', sort: 'updated', mode: 'grid', term: '', page: 1 }

/** Read the raw query once. A repeated or invalid selection falls back to the ordinary list. */
export const listView = (search: string): ListView => {
  const query = new URLSearchParams(search)
  const one = (key: string) => {
    const values = query.getAll(key)
    return values.length === 1 ? values[0] : undefined
  }
  const pick = <T extends string>(key: string, values: readonly T[], fallback: T) => {
    const value = one(key)
    return values.find(item => item === value) ?? fallback
  }
  const page = one('page') ?? ''
  return {
    medium: pick('medium', MEDIA, defaults.medium),
    tab: pick('tab', TABS, defaults.tab),
    sort: pick('sort', SORTS, defaults.sort),
    mode: pick('mode', MODES, defaults.mode),
    term: one('term') ?? '',
    page: /^[1-9]\d*$/.test(page) && Number.isSafeInteger(Number(page)) ? Number(page) : 1,
  }
}

/** Keep unrelated parameters, including plugin URLs. Only a change to the results resets the page. */
export const listSearch = (search: string, change: Partial<ListView>): string => {
  const query = new URLSearchParams(search)
  const view = listView(search)
  const next = { ...view, ...change }
  if (next.medium !== view.medium || next.tab !== view.tab || next.term !== view.term || next.sort !== view.sort) next.page = 1
  for (const key of Object.keys(defaults) as (keyof ListView)[]) {
    if (next[key] === defaults[key]) query.delete(key)
    else query.set(key, String(next[key]))
  }
  const encoded = query.toString()
  return encoded ? '?' + encoded : ''
}
