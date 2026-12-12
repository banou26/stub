// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount } from './dom'

import type { Person } from '../../../src/social'

import { act } from 'preact/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'

const { default: PartyAvatar } = await import('../../../src/components/party-avatar')

const hosts: HTMLElement[] = []
beforeEach(() => { vi.stubGlobal('location', { origin: 'https://stub.fkn.app' }) })
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.unstubAllGlobals()
})

const person = (picture: string, over: Partial<Person> = {}): Person => ({ name: 'alice', displayName: 'Alice', friend: false, picture, ...over })
const drawn = (who?: Person) => {
  const host = mount(<PartyAvatar person={who}/>)
  hosts.push(host)
  return host
}

describe('PartyAvatar', () => {
  // Social hands each picture over as a blob: address of this page, the identicon included
  test('draws a data:image/ address or a blob: of this page, and the initial for any other', () => {
    for (const good of ['data:image/png;base64,iVBORw0KGgo=', 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"/>', 'blob:https://stub.fkn.app/5d0c1a52-6b1e-4c38-9e1f-3a0f2b7c9d11']) {
      expect(drawn(person(good)).querySelector('img')?.getAttribute('src'), good).toBe(good)
    }
    for (const bad of [
      'https://evil.example/avatar.png',
      'http://evil.example/avatar.png',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'blob:https://evil.example/5d0c1a52-6b1e-4c38-9e1f-3a0f2b7c9d11',
      'blob:https://stub.fkn.app.evil.example/5d0c1a52-6b1e-4c38-9e1f-3a0f2b7c9d11',
      '',
    ]) {
      const host = drawn(person(bad))
      expect(host.querySelector('img'), bad).toBeNull()
      expect(host.textContent, bad).toBe('A')
    }
  })

  test('a picture that will not draw, as one revoked under it, leaves the initial, and the next picture draws', async () => {
    const host = drawn(person('blob:https://stub.fkn.app/old'))
    await act(() => { host.querySelector('img')!.dispatchEvent(new Event('error')) })
    expect([host.querySelector('img'), host.textContent]).toEqual([null, 'A'])
    const { render } = await import('preact')
    await act(() => { render(<PartyAvatar person={person('blob:https://stub.fkn.app/new')}/>, host) })
    expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:https://stub.fkn.app/new')
  })

  test("marks a friend by Social's own word, the initial from the name Social gives, and draws nothing for nobody proved", () => {
    expect(drawn(person('', { friend: true, displayName: 'mina' })).querySelector('.party-avatar')?.getAttribute('data-status')).toBe('friend')
    expect(drawn(person('', { displayName: 'mina' })).textContent).toBe('M')
    expect(drawn(person('')).querySelector('.party-avatar')?.hasAttribute('data-status'), 'the control: not a friend').toBe(false)
    expect(drawn(undefined).innerHTML).toBe('')
  })
})
