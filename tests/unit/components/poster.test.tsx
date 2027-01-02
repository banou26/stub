import { mount, unmount, withIntl } from './dom'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

vi.mock('lucide-react', () => ({ Users: () => null }))
const { default: MediaTitle } = await import('../../../src/components/media-title')

beforeEach(() => {
  vi.stubGlobal('Image', class {
    naturalWidth = 800
    naturalHeight = 1100
    onload?: () => void
    onerror?: () => void
    set src (url: string) {
      if (url.endsWith('broken.jpg')) this.onerror?.()
      else this.onload?.()
    }
  })
})

const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.unstubAllGlobals()
})

type Props = Parameters<typeof MediaTitle>[0]
const title = 'A very long title that needs more than three lines on a small poster'
const destination = '/media/anilist:1/long-title'
const draw = async (layout: Props['layout'], fields: Partial<Props['media']>, kind?: Props['kind']) => {
  const media = { _id: 'anilist:1', titles: [{ title, language: 'en' }], covers: [], ...fields }
  const host = mount(withIntl(<Router hook={memoryLocation().hook}>
    <MediaTitle layout={layout} to={destination} media={media} kind={kind}/>
  </Router>))
  hosts.push(host)
  await act(() => new Promise(resolve => setTimeout(resolve, 0)))
  return host.querySelector<HTMLElement>('.category-item')!
}

test('a poster and search both honor a viewer’s custom cover order and keep their own captions', async () => {
  const covers = [{ url: 'https://art.example/custom.jpg' }, { url: 'https://s4.anilist.co/clean.jpg' }]
  const media = { covers, episodeCount: 12 }
  const poster = await draw('poster', media)
  expect(poster.style.backgroundImage).toContain('custom.jpg')
  expect(poster.querySelector('.count')?.textContent).toBe('12 EPS')
  const grid = await draw(undefined, { covers: covers.map(({ url }) => ({ url: url + '?grid' })), episodeCount: 12 })
  expect(grid.style.backgroundImage).toContain('custom.jpg')
  expect(grid.querySelector('.information')?.textContent).toBe(title)
})

test('a cached sharp fallback gives way to a loaded AniList portrait, including on search cards', async () => {
  for (const layout of ['poster', undefined] as const) {
    const fallback = { url: `https://art.example/${layout}-cached.jpg` }
    const preferred = { url: `https://s4.anilist.co/${layout}-new.jpg` }
    await draw(layout, { covers: [fallback] })
    const card = await draw(layout, { covers: [preferred, fallback] })
    expect(card.style.backgroundImage).toContain(preferred.url)
  }
})

test('a portrait keeps another cover ahead of a cropped banner, while landscape replaces a cached cover', async () => {
  const covers = [{ url: 'https://art.example/cover.jpg' }]
  const banners = [{ url: 'https://art.example/banner.jpg' }]
  const poster = await draw('poster', { covers: [{ url: 'https://anilist.co/broken.jpg' }, ...covers], banners })
  expect(poster.style.backgroundImage).toContain('cover.jpg')
  const landscape = await draw('landscape', { covers, banners })
  expect(landscape.style.backgroundImage).toContain('banner.jpg')
  const fallback = await draw('landscape', { covers, banners: [{ url: 'https://art.example/broken.jpg' }] })
  expect(fallback.style.backgroundImage).toContain('cover.jpg')
})

test('both links retain the destination and the full title remains available with progress instead of a total', async () => {
  const card = await draw('poster', { episodeCount: 12 }, <span className="facts">Episode 4</span>)
  const name = card.querySelector('.title-text')!
  expect(name.textContent).toBe(title)
  expect(name.getAttribute('aria-label')).toBe(title)
  expect([name.getAttribute('href'), card.querySelector('.link')?.getAttribute('href')]).toEqual([destination, destination])
  expect(card.querySelector('.kind-line .facts')?.textContent).toBe('Episode 4')
  expect(card.querySelector('.count')).toBeNull()
})

test('a book counts chapters and a film omits the episode count', async () => {
  const book = await draw('poster', { type: 'MANGA', chapterCount: 24 })
  expect(book.querySelector('.count')?.textContent).toBe('24 Chapters')
  const film = await draw('landscape', { type: 'MOVIE', episodeCount: 1 })
  expect(film.querySelector('.count')).toBeNull()
})

test('a portrait uses the exact source score and a movie runtime without guessing from a percentage', async () => {
  const film = await draw('poster', { type: 'MOVIE', duration: 126, ratings: [{ source: 'MAL', value: 8.4, scale: 10 }] })
  expect(film.querySelector('.count')?.textContent).toBe('2h 6m')
  expect(film.querySelector('.rating')?.textContent).toBe('MAL 8.40')
  const show = await draw('poster', { episodeCount: 1, ratings: [{ source: 'AniList', value: 87, scale: 100 }] })
  expect(show.querySelector('.count')?.textContent).toBe('1 EP')
  expect(show.querySelector('.rating')).toBeNull()
})

test('a pending title still names its keyboard link and does not request missing artwork', async () => {
  const card = await draw('poster', { titles: [] })
  expect(card.querySelector('a.title-text')?.textContent).toBe('Unknown title')
  expect(card.getAttribute('style') ?? '').not.toContain('url(')
})
