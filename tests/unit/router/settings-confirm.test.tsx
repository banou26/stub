// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { button, mount, unmount, withIntl } from '../components/dom'

import { afterEach, expect, test, vi } from 'vite-plus/test'
import { createRef } from 'preact'
import { useState } from 'preact/hooks'
import { act } from 'preact/test-utils'

const { ConfirmAction } = await import('../../../src/router/settings/confirm')

// The inline confirmation every destructive action on the settings page asks first: what a screen reader
// is told, and where focus goes. linkedom keeps no focus, so the calls to focus() are what is read here;
// tests/settings.spec.ts checks the same in a browser.

const hosts: HTMLElement[] = []
afterEach(() => { while (hosts.length) unmount(hosts.pop()!) })

const render = () => {
  const onConfirm = vi.fn()
  const host = mount(withIntl(
    <ConfirmAction label="Clear" name="Clear watch history" confirmLabel="Yes, clear" busyLabel="Clearing..." question="Clear every watched episode?" onConfirm={onConfirm}/>,
  ))
  hosts.push(host)
  return { host, onConfirm }
}

test('the button is named for what it clears, not only "Clear"', () => {
  const { host } = render()
  const trigger = button(host, 'Clear')!
  expect(trigger.getAttribute('aria-label')).toBe('Clear watch history')
})

test('the question names what it acts on, and both answers are described by it', async () => {
  const { host } = render()
  await act(async () => { button(host, 'Clear')!.click() })

  const group = host.querySelector('[role="group"]')!
  expect(group.getAttribute('aria-label')).toBe('Clear watch history')
  const question = [...host.querySelectorAll('p')].find(paragraph => paragraph.textContent === 'Clear every watched episode?')!
  expect(question.id).toBeTruthy()
  for (const label of ['Yes, clear', 'Cancel']) expect(button(host, label)!.getAttribute('aria-describedby'), label).toBe(question.id)
})

test('a name left out is the label', () => {
  const host = mount(withIntl(<ConfirmAction label="Sign out" confirmLabel="Yes" busyLabel="..." question="Sure?" onConfirm={() => {}}/>))
  hosts.push(host)
  expect(button(host, 'Sign out')!.getAttribute('aria-label')).toBeNull()
})

const focused = () => {
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  return { focus, last: () => focus.mock.contexts.at(-1) as HTMLElement | undefined }
}

const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })

const withHome = (onConfirm: () => Promise<unknown> | void) => {
  const home = createRef<HTMLHeadingElement>()
  const host = mount(withIntl(
    <div>
      <h3 ref={home} tabIndex={-1}>Watch history</h3>
      <ConfirmAction label="Clear" name="Clear watch history" confirmLabel="Yes, clear" busyLabel="Clearing..." question="Clear every watched episode?" onConfirm={onConfirm} home={home}/>
    </div>,
  ))
  hosts.push(host)
  return { host, home }
}

test('opening focuses Cancel, and Cancel gives focus back to the button', async () => {
  const { focus, last } = focused()
  try {
    const { host } = withHome(() => {})
    await act(async () => { button(host, 'Clear')!.click() })
    expect(last()?.textContent).toBe('Cancel')
    await act(async () => { button(host, 'Cancel')!.click() })
    expect(last()).toBe(button(host, 'Clear'))
  } finally {
    focus.mockRestore()
  }
})

test('a confirm hands focus to the row, while the button is still there too', async () => {
  const { focus, last } = focused()
  try {
    const { host, home } = withHome(async () => {})
    await act(async () => { button(host, 'Clear')!.click() })
    await act(async () => { button(host, 'Yes, clear')!.click() })
    await flush()
    expect(button(host, 'Clear'), 'the question closed').toBeTruthy()
    expect(last()).toBe(home.current)
  } finally {
    focus.mockRestore()
  }
})

test('a sign-out that replaces its own button returns focus to the surviving heading', async () => {
  const { focus, last } = focused()
  const home = createRef<HTMLHeadingElement>()
  const Row = () => {
    const [connected, setConnected] = useState(true)
    return (
      <div>
        <h3 ref={home} tabIndex={-1}>AniList</h3>
        {connected
          ? <ConfirmAction label="Sign out" confirmLabel="Yes" busyLabel="..." question="Sure?" onConfirm={() => setConnected(false)} home={home}/>
          : <button>Sign in</button>}
      </div>
    )
  }
  try {
    const host = mount(withIntl(<Row/>))
    hosts.push(host)
    await act(async () => { button(host, 'Sign out')!.click() })
    await act(async () => { button(host, 'Yes')!.click() })
    expect(button(host, 'Sign in')).toBeTruthy()
    expect(last()).toBe(home.current)
  } finally {
    focus.mockRestore()
  }
})

test('a confirm that settles after the viewer moved on leaves focus where they put it', async () => {
  const { focus } = focused()
  let settle!: () => void
  const outside = document.createElement('button')
  document.body.appendChild(outside)
  try {
    const { host } = withHome(() => new Promise<void>(resolve => { settle = resolve }))
    await act(async () => { button(host, 'Clear')!.click() })
    await act(async () => { button(host, 'Yes, clear')!.click() })
    Object.defineProperty(document, 'activeElement', { configurable: true, get: () => outside })
    focus.mockClear()
    await act(async () => { settle() })
    await flush()
    expect(focus, 'neither the row nor the button takes it').not.toHaveBeenCalled()
    expect(button(host, 'Clear'), 'the question still closed').toBeTruthy()
  } finally {
    delete (document as { activeElement?: unknown }).activeElement
    outside.remove()
    focus.mockRestore()
  }
})
