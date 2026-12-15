import { mount, unmount, withIntl } from '../components/dom'

import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { HomeCalendar } from '../../../src/router/home/calendar'

vi.mock('lucide-react', () => ({ ChevronRight: () => null }))
vi.mock('../../../src/utils/use-now', () => ({ useNow: () => new Date(2026, 11, 16, 9).getTime() }))

const work = (uri: string, title: string, day: number, hour: number) => ({
  uri,
  titles: [{ title }],
  covers: [],
  nextAiringEpisode: { episodeNumber: 3, airingAt: new Date(2026, 11, day, hour).toISOString() },
})
type Props = Parameters<typeof HomeCalendar>[0]
const hosts: HTMLElement[] = []
const draw = (props: Props) => {
  const location = memoryLocation({ path: '/' })
  const host = mount(withIntl(<Router hook={location.hook}><HomeCalendar {...props}/></Router>))
  hosts.push(host)
  return host
}
afterEach(() => { while (hosts.length) unmount(hosts.pop()!) })

test('a shared show has one airing, a day opens in place, and its heading leads to Calendar', () => {
  const shared = work('ag:(anilist:1)', 'Sunlight', 16, 10)
  const host = draw({
    season: [shared, work('ag:(anilist:2)', 'Evening', 16, 19)],
    series: [work('ag:(tvmaze:8)', 'Noon', 16, 12), shared, work('ag:(tvmaze:9)', 'Next day', 17, 11)],
  })
  const labels = () => [...host.querySelectorAll('li b')].map(node => node.textContent)
  expect(labels()).toEqual(['Sunlight', 'Noon', 'Evening'])
  expect(host.querySelector('h2 a')?.getAttribute('href')).toBe('/calendar')
  expect(host.querySelectorAll('button')).toHaveLength(7)
  expect(host.querySelector('[data-date="2026-12-18"]')?.hasAttribute('disabled')).toBe(true)
  act(() => host.querySelector<HTMLButtonElement>('[data-date="2026-12-17"]')!.click())
  expect(labels()).toEqual(['Next day'])
  expect(host.querySelector('li a')?.getAttribute('href')).toBe('/media/ag:(tvmaze:9)/next-day')
})

test('a week without a dated broadcast leaves no empty row', () => {
  expect(draw({ season: [], series: [work('ag:(tvmaze:1)', 'Too late', 23, 12)] }).innerHTML).toBe('')
})
