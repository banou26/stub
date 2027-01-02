import { mount, unmount, withIntl } from './dom'

import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vite-plus/test'

import { ReleaseNotes } from '../../../src/components/release-notes'

vi.mock('lucide-react', () => ({ ChevronDown: () => null }))

let host: HTMLElement
afterEach(() => {
  unmount(host)
  vi.unstubAllGlobals()
})

const draw = (version: string, commit?: string) => {
  vi.stubGlobal('__STUB_VERSION__', version)
  vi.stubGlobal('__STUB_COMMIT__', commit)
  vi.stubGlobal('fetch', vi.fn())
  host = mount(withIntl(<ReleaseNotes/>))
  return host.querySelector('button')!
}

test('What’s new starts closed and toggles the same labelled region without fetching anything', () => {
  const button = draw('0.0.147', 'abc1234')
  expect(button.textContent).toBe('What’s new')
  expect(button.type).toBe('button')
  expect(button.getAttribute('aria-expanded')).toBe('false')
  const panel = document.getElementById(button.getAttribute('aria-controls')!)!
  expect(panel.hidden).toBe(true)
  expect(document.getElementById(panel.getAttribute('aria-labelledby')!)).toBe(button)
  act(() => { button.click() })
  expect(button.getAttribute('aria-expanded')).toBe('true')
  expect(panel.hidden).toBe(false)
  expect([...panel.querySelectorAll('h3')].map(title => title.textContent)).toEqual([
    'Current version v0.0.147 abc1234', 'v0.0.148-site.67', 'v0.0.148-site.66', 'v0.0.148-site.65', 'v0.0.148-site.64',
  ])
  const notes = [...panel.querySelectorAll('ul')].map(list => list.textContent)
  expect(notes[0]).toMatch(/Color theme.*Interface size.*Miniplayer.*offline/)
  expect(notes[1]).toMatch(/Edit details.*Mark as watched at 85%.*Opening and ending previews.*Show adult titles/)
  expect(notes[2]).toMatch(/trending.*forum discussions.*friends’ episode progress/)
  expect(notes[3]).toMatch(/Filler and recap badges.*Skip filler.*Skip repeated.*Sequels You Missed/)
  expect(notes[4]).toMatch(/Title language.*Hide episode spoilers.*Search or jump.*Ctrl\+K.*Gamepad navigation.*Back and Forward/)
  act(() => { button.click() })
  expect(button.getAttribute('aria-expanded')).toBe('false')
  expect(panel.hidden).toBe(true)
  expect(fetch).not.toHaveBeenCalled()
})

test('Escape dismisses the open disclosure without replacing its focused button or taking over other keys', () => {
  const button = draw('0.0.148-site.70')
  const press = (key: string) => {
    const event = Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), { key })
    act(() => { button.dispatchEvent(event) })
    return event.defaultPrevented
  }
  const blur = vi.fn()
  button.addEventListener('blur', blur)
  button.focus()
  expect(press('Escape')).toBe(false)
  act(() => { button.click() })
  expect(host.querySelector('h3')?.textContent).toBe('Current version v0.0.148-site.70')
  expect(press('Tab')).toBe(false)
  expect(button.getAttribute('aria-expanded')).toBe('true')
  expect(press('Escape')).toBe(true)
  expect(host.querySelector('button')).toBe(button)
  expect(blur).not.toHaveBeenCalled()
  expect(button.getAttribute('aria-expanded')).toBe('false')
})
