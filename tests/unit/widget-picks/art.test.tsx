// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount } from '../components/dom'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, expect, test } from 'vite-plus/test'

const { Art } = await import('../../../src/widget-picks/shelf')

const hosts: HTMLElement[] = []
afterEach(() => { while (hosts.length) unmount(hosts.pop()!) })

const media = (...urls: string[]) => ({ covers: urls.map(url => ({ url })) }) as never
const drawn = (host: HTMLElement) => [host.querySelector('[data-art]')?.getAttribute('data-art'), host.querySelector('img')?.getAttribute('src') ?? null]
const refuse = (host: HTMLElement) => act(() => { host.querySelector('img')!.dispatchEvent(new Event('error')) })

test('a cover that fails gives way to the next one with an address, and with none left the tile is plain', async () => {
  const host = mount(<Art media={media('https://first.test/a.jpg', '', 'https://second.test/b.jpg')}/>)
  hosts.push(host)
  expect(drawn(host)).toEqual(['cover', 'https://first.test/a.jpg'])
  await refuse(host)
  expect(drawn(host)).toEqual(['cover', 'https://second.test/b.jpg'])
  await refuse(host)
  expect(drawn(host)).toEqual(['missing', null])
})

// the selection draws the search's card until the details answer, which can bring covers the search had not
test('a later answer keeps a refused cover out and draws its next one', async () => {
  const host = mount(<Art media={media('https://first.test/a.jpg')}/>)
  hosts.push(host)
  await refuse(host)
  expect(drawn(host)).toEqual(['missing', null])
  act(() => render(<Art media={media('https://first.test/a.jpg', 'https://second.test/b.jpg')}/>, host))
  expect(drawn(host)).toEqual(['cover', 'https://second.test/b.jpg'])
})
