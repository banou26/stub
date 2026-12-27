// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from './dom'

import { h } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import Collapsible from '../../../src/components/collapsible'
import Footer from '../../../src/components/footer'

// HOR-1026 (stub in the viewer's language): the footer and a long description's toggle, as their English reads, pinned
// before it moves into messages

const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.unstubAllGlobals()
})
const show = (vnode: preact.ComponentChild) => {
  const host = mount(withIntl(vnode))
  hosts.push(host)
  return host
}

test('the footer links Legal and Privacy, names its version and commit, and links Stub feedback and source code', () => {
  // vite.config.ts defines both for a build, and vitest.config.ts neither
  vi.stubGlobal('__STUB_VERSION__', '0.0.62')
  vi.stubGlobal('__STUB_COMMIT__', 'abc1234')
  const host = show(<Router hook={memoryLocation({ path: '/' }).hook}><Footer/></Router>)
  expect([...host.querySelectorAll('footer a')].map(link => link.textContent || link.getAttribute('aria-label')))
    .toEqual(['stub', 'Legal', 'Privacy', 'Stub feedback on Discord', 'Source code'])
  const invite = host.querySelector('footer a.discord')
  expect(invite?.getAttribute('href')).toBe('https://discord.gg/ng6MtBRjUV')
  expect(invite?.getAttribute('title')).toBe('Stub feedback on Discord')
  expect(invite?.getAttribute('rel')).toBe('noreferrer noopener')
  expect(invite?.getAttribute('target')).toBe('_blank')
  expect(invite?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  expect(host.querySelector('footer a.source')?.getAttribute('title')).toBe('Source code')
  const version = host.querySelector('.version')!
  expect([version.textContent, version.getAttribute('title')]).toEqual(['v0.0.62 abc1234', 'stub v0.0.62, commit abc1234'])
})

test('a description taller than its clamp reads Expand, and Collapse once open', async () => {
  const host = show(h(Collapsible, { collapsedHeight: 200, children: h('p', null, 'A long description.') }))
  Object.defineProperty(host.querySelector('.clip > div')!, 'offsetHeight', { value: 1000 })
  // the observer reports the first size a turn later (./dom) and the box measures a frame after that: two timers, which
  // a machine that ran none for 10 ms let a fixed wait of 10 ms end between (the lead's gate, 2026-12-19)
  await vi.waitFor(async () => {
    await act(() => new Promise(resolve => setTimeout(resolve, 5)))
    expect(host.querySelector('button'), 'the toggle is drawn').not.toBeNull()
  })
  const toggle = host.querySelector('button')!
  expect(toggle.textContent).toBe('Expand')
  act(() => { toggle.click() })
  expect(toggle.textContent).toBe('Collapse')
})
