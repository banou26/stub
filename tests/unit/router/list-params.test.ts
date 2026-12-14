import { expect, test } from 'vite-plus/test'

import { listSearch, listView } from '../../../src/router/list/params'

const defaults = { medium: 'ALL', tab: 'WATCHING', sort: 'updated', mode: 'grid', term: '', page: 1 } as const

test('My list round-trips the whole view and returns to a short address at its defaults', () => {
  const term = '%41 + 50% / 旅 & #2'
  const selected = { medium: 'BOOK', tab: 'ALL', sort: 'score', mode: 'list', term } as const
  const search = listSearch(listSearch('', selected), { page: 3 })
  expect(listView(search)).toEqual({ ...selected, page: 3 })
  expect(listSearch(search, defaults)).toBe('')
  expect(listView('')).toEqual(defaults)
})

test('invalid or repeated options cannot leave the page without a selection', () => {
  expect(listView('?medium=FILM&tab=ALL&tab=PLANNING&mode=card&sort=year&term=a&term=b&page=1.2')).toEqual(defaults)
  for (const page of ['0', '-1', '1e3', '3x', '99999999999999999999', '2&page=3']) {
    expect(listView('page=' + page)).toEqual(defaults)
  }
})

test('changing the results resets pagination, but the layout and unrelated parameters survive', () => {
  const search = '?plugins=a&plugins=b&sort=title&term=hello&page=5'
  const layout = listSearch(search, { mode: 'list' })
  expect(listView(layout)).toMatchObject({ mode: 'list', page: 5 })
  expect(listView(listSearch(layout, { term: 'hello' })).page).toBe(5)
  for (const change of [{ medium: 'VIDEO' }, { sort: 'updated' }, { term: '' }, { tab: 'COMPLETED' }] as const) {
    const next = listSearch(layout, change)
    expect(listView(next)).toMatchObject({ ...change, mode: 'list', page: 1 })
    expect(new URLSearchParams(next).getAll('plugins')).toEqual(['a', 'b'])
  }
})
