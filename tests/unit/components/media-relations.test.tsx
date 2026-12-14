// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from './dom'

import { afterEach, expect, test, vi } from 'vite-plus/test'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

// lucide-react is CommonJS and requires react under node
vi.mock('lucide-react', () => ({ ChevronLeft: () => null, ChevronRight: () => null }))

const { default: MediaRelations, MediaRecommendations } = await import('../../../src/components/media-relations')
const { Route } = await import('../../../src/router/path')

const hosts: HTMLElement[] = []
afterEach(() => { while (hosts.length) unmount(hosts.pop()!) })

const draw = (vnode: preact.JSX.Element, searchPath = '') => {
  const location = memoryLocation({ searchPath })
  const host = mount(withIntl(<Router hook={location.hook} searchHook={location.searchHook}>{vnode}</Router>))
  hosts.push(host)
  return [...host.querySelectorAll('a.relation-card')].map(card => ({
    href: card.getAttribute('href'),
    label: card.querySelector('.relation')?.textContent,
    meta: card.querySelector('.meta')?.textContent,
  }))
}

const node = (id: number, title: string, status: string, type?: string) =>
  ({ uri: `anilist:${id}`, titles: [{ title }], covers: [], status, ...type ? { type } : {} })

// Mushoku Tensei's three first relations as AniList names them (the mockup of 2026-12-06)
const MUSHOKU = [
  { relation: 'SEQUEL', format: 'TV', node: node(127720, 'Mushoku Tensei: Jobless Reincarnation Cour 2', 'FINISHED') },
  { relation: 'ALTERNATIVE', format: 'MANGA', node: node(85564, 'Mushoku Tensei: Jobless Reincarnation', 'RELEASING') },
  { relation: 'SOURCE', format: 'NOVEL', node: node(85470, 'Mushoku Tensei: Jobless Reincarnation', 'FINISHED') },
]

test('a book beside an anime is a card of its kind, its status in publishing words, opening the book\'s page', () => {
  expect(draw(<MediaRelations relations={MUSHOKU as never} route={Route.TITLE}/>)).toEqual([
    { href: '/title/ag:(anilist:85470)/mushoku-tensei-jobless-reincarnation', label: 'Source', meta: 'Light Novel · Finished' },
    { href: '/title/ag:(anilist:127720)/mushoku-tensei-jobless-reincarnation-cour-2', label: 'Sequel', meta: 'TV · Finished' },
    { href: '/title/ag:(anilist:85564)/mushoku-tensei-jobless-reincarnation', label: 'Alternative', meta: 'Manga · Publishing' },
  ])
})

test('relation links are canonical even when the page was opened with old developer flags', () => {
  const cards = draw(<MediaRelations relations={MUSHOKU as never} route={Route.MEDIA}/>, 'graph=1&store=legacy&trace=1')
  expect(cards[0]?.href).toBe('/media/ag:(anilist:85470)/mushoku-tensei-jobless-reincarnation')
})

test('an anime still airing keeps its airing words beside a manga still publishing', () => {
  const airing = [{ ...MUSHOKU[0]!, node: { ...MUSHOKU[0]!.node, status: 'RELEASING' } }, MUSHOKU[1]!]
  expect(draw(<MediaRelations relations={airing as never}/>).map(card => card.meta)).toEqual(['TV · Airing', 'Manga · Publishing'])
})

test('a book\'s recommended books read their status in publishing words', () => {
  const picks = [{ node: node(101517, 'Jujutsu Kaisen', 'FINISHED', 'MANGA') }, { node: node(105398, 'Solo Leveling', 'RELEASING', 'MANGA') }]
  expect(draw(<MediaRecommendations recommendations={picks as never} route={Route.TITLE}/>).map(card => card.meta)).toEqual(['Finished', 'Publishing'])
})
