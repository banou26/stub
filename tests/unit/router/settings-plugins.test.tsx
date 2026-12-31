// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { button, mount, unmount, withIntl } from '../components/dom'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vite-plus/test'
import { render as renderTree } from 'preact'
import { act } from 'preact/test-utils'

import type { PluginStatus } from '../../../src/plugins'

// The Plugins category of the settings page: the packages the viewer added, each with its state and
// settings, and the two ways to add more. FKN is faked: the plugin runtime is replaced by a list in
// memory, and this browser's storage by a map.

const fake = vi.hoisted(() => ({
  statuses: [] as PluginStatus[],
  listeners: new Set<() => void>(),
}))
const calls = vi.hoisted(() => ({
  showPluginSettings: vi.fn(),
  addPlugins: vi.fn(async () => {}),
  installPlugin: vi.fn(async (uri: string): Promise<string | null> => uri),
  disablePlugin: vi.fn(async (_uri: string) => {}),
  configurePlugin: vi.fn(async (_uri: string, _values: object) => {}),
}))
// The host dialog's focus management is covered in browser tests.
vi.mock('../../../src/components/modal-backdrop', () => ({
  default: ({ children, onClose }: { children: any, onClose: () => void }) =>
    <div role="dialog"><button type="button" onClick={onClose}>Dismiss</button>{children}</div>,
}))
vi.mock('../../../src/plugins', () => ({
  pluginStatuses: () => fake.statuses,
  onPluginsChange: (listener: () => void) => {
    fake.listeners.add(listener)
    return () => { fake.listeners.delete(listener) }
  },
  ...calls,
}))

const { PluginsSection } = await import('../../../src/router/settings/plugins')
const { startLanguage } = await import('../../../src/i18n')
const { PLUGIN_VALUES_KEY } = await import('../../../src/plugin-list')
const { readPluginSettings } = await import('../../../src/worker/plugin-sources')

const stored = new Map<string, string>()
const hosts: HTMLElement[] = []
beforeEach(() => {
  for (const call of Object.values(calls)) call.mockClear()
  stored.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
    removeItem: (key: string) => { stored.delete(key) },
  })
})
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  fake.statuses = []
  vi.unstubAllGlobals()
})

const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })

const render = (statuses: PluginStatus[] = []) => {
  fake.statuses = statuses
  const host = mount(withIntl(<PluginsSection/>))
  hosts.push(host)
  const row = (uri: string) => host.querySelector<HTMLElement>(`[data-plugin="${uri}"]`)!
  return { host, row }
}

const CONNECTED: PluginStatus = { uri: 'npm:@spec/one', state: 'connected', sources: [{ origin: 'one', name: 'One', icon: 'https://one.spec.test/icon.png', isApiOnly: false }] }
const FAMILY: PluginStatus = {
  uri: 'npm:@spec/family',
  state: 'connected',
  sources: [{ origin: 'a', name: 'Alpha' }, { origin: 'b', name: 'Beta' }, { origin: 'c', name: 'Gamma' }],
  rejected: [{ origin: 'd', reason: 'no catalogue' }],
}
const CONNECTING: PluginStatus = { uri: 'npm:@spec/slow', state: 'connecting' }
const FAILED: PluginStatus = { uri: 'npm:@spec/broken', state: 'error' }

test('with nothing added, says so in place of the list', () => {
  const { host } = render()
  expect(host.querySelector('.empty')?.textContent).toBe('No sources added yet.')
  expect(host.querySelectorAll('[data-plugin]')).toHaveLength(0)
  expect(render([CONNECTED]).host.querySelector('.empty'), 'and not once one is added').toBeNull()
})

test('each source shows its name, its address beneath, and its state', () => {
  const { row } = render([CONNECTED, CONNECTING, FAILED])
  const pill = (uri: string) => row(uri).querySelector('.pill')!
  expect(row(CONNECTED.uri).querySelector('.name')!.textContent).toBe('One')
  expect(row(CONNECTED.uri).querySelector('.uri')!.textContent).toBe('npm:@spec/one')
  expect([pill(CONNECTED.uri), pill(CONNECTING.uri), pill(FAILED.uri)].map(element => [element.getAttribute('data-state'), element.textContent]))
    .toEqual([['connected', 'Connected'], ['connecting', 'Connecting'], ['error', 'Error']])
  expect(row(CONNECTING.uri).querySelector('.name')!.textContent, 'before it registers, the package names it').toBe('@spec/slow')
  expect(row(CONNECTING.uri).querySelector('.meta'), 'and its address is not said twice').toBeNull()
})

test('a source that failed says so in one line under its row', () => {
  const { row } = render([FAILED, CONNECTED])
  expect(row(FAILED.uri).querySelector('.failure')!.textContent).toBe('Could not connect to this source.')
  expect(row(CONNECTED.uri).querySelector('.failure')).toBeNull()
})

test('a package registering several sources says how many, and how many could not be', () => {
  const { row } = render([FAMILY])
  expect(row(FAMILY.uri).querySelector('.name')!.textContent).toBe('Alpha, Beta, Gamma')
  expect(row(FAMILY.uri).querySelector('.meta')!.textContent).toBe('npm:@spec/family · 3 sources · 1 unavailable')
})

test('a package of two sources is named by both, and one of one source counts only those it could not register', () => {
  const PAIR: PluginStatus = { uri: 'npm:@spec/pair', state: 'connected', sources: [{ origin: 'a', name: 'Alpha' }, { origin: 'b', name: 'Beta' }] }
  const PARTLY: PluginStatus = { ...CONNECTED, rejected: [{ origin: 'x', reason: 'no catalogue' }, { origin: 'y', reason: 'no catalogue' }] }
  const { row } = render([PAIR, PARTLY])
  expect(row(PAIR.uri).querySelector('.name')!.textContent).toBe('Alpha, Beta')
  expect(row(PAIR.uri).querySelector('.meta')!.textContent).toBe('npm:@spec/pair · 2 sources')
  expect(row(PAIR.uri).querySelector('button')!.getAttribute('aria-label')).toBe('Remove Alpha, Beta')
  expect(row(PARTLY.uri).querySelector('.meta')!.textContent).toBe('npm:@spec/one · 2 unavailable')
})

test('Remove is named for its source and removes that one', async () => {
  const { row } = render([CONNECTED, FAILED])
  const remove = button(row(FAILED.uri), 'Remove')!
  expect(remove.getAttribute('aria-label')).toBe('Remove @spec/broken')
  await act(async () => { remove.click() })
  expect(calls.disablePlugin).toHaveBeenCalledWith(FAILED.uri)
})

test('Browse sources opens FKN\'s picker', async () => {
  const { host } = render()
  await act(async () => { button(host, 'Browse sources')!.click() })
  expect(calls.addPlugins).toHaveBeenCalledTimes(1)
})

const typeAddress = async (host: HTMLElement, value: string) => {
  const input = host.querySelector<HTMLInputElement>('.group input')!
  await act(async () => {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  return input
}
const submit = (host: HTMLElement) => act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })

test('the address input and its Add button are one group, under a label', () => {
  const { host } = render()
  const group = host.querySelector('.group')!
  const input = group.querySelector('input')!
  expect([...group.children].map(child => child.tagName)).toEqual(['INPUT', 'BUTTON'])
  expect(group.querySelector('button')!.textContent).toBe('Add')
  expect(input.getAttribute('placeholder')).toBe('npm:@scope/package')
  expect(host.querySelector(`label[for="${input.id}"]`)?.textContent).toBe('Or add one by its address')
})

test('while adding, the button reads Adding... and is disabled; once added, the address is cleared', async () => {
  let finish!: (uri: string) => void
  calls.installPlugin.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const { host } = render()
  const input = await typeAddress(host, '  npm:@spec/one  ')
  await submit(host)

  expect(calls.installPlugin).toHaveBeenCalledWith('npm:@spec/one')
  const add = host.querySelector<HTMLButtonElement>('.group button')!
  expect(add.textContent).toBe('Adding...')
  expect(add.disabled).toBe(true)

  await act(async () => { finish('npm:@spec/one') })
  await flush()
  expect(add.textContent).toBe('Add')
  expect(add.disabled).toBe(false)
  expect(input.value).toBe('')
})

test('an address FKN refuses says so in one line under the group, marks the group and keeps the address', async () => {
  calls.installPlugin.mockRejectedValueOnce(new Error("'nope' is not an npm package or a local address"))
  const { host } = render()
  const input = await typeAddress(host, 'nope')
  await submit(host)
  await flush()

  const error = host.querySelector('[role="alert"]')!
  expect(error.textContent).toBe('Could not add this source. Check the address.')
  expect(input.getAttribute('aria-describedby')!.split(' ')).toContain(error.id)
  expect(input.getAttribute('aria-invalid')).toBe('true')
  expect(host.querySelector('.group')!.classList.contains('invalid')).toBe(true)
  expect(input.value).toBe('nope')

  // and the next try starts clean
  await typeAddress(host, 'npm:@spec/one')
  await submit(host)
  await flush()
  expect(error.textContent).toBe('')
  expect(input.hasAttribute('aria-invalid')).toBe(false)
  expect(host.querySelector('.group')!.classList.contains('invalid')).toBe(false)
})

// what the field hands FKN's installer for each address typed, the installer added it or not
const handed = async (typed: string) => {
  const { host } = render()
  await typeAddress(host, typed)
  await submit(host)
  await flush()
  return calls.installPlugin.mock.lastCall?.[0]
}

// APP-1461 (Settings refuses a source's address typed as https://host): FKN's installer takes `https:host`, a path
// written after an `@` in base64url, and read a pasted link as no address
test('a source\'s address typed as an https link is handed over in the installer\'s form, its path kept', async () => {
  expect(await handed('https://sources.spec.test')).toBe('https:sources.spec.test')
  expect(await handed('  https://sources.spec.test/  ')).toBe('https:sources.spec.test')
  expect(await handed('https://sources.spec.test/one/two//')).toBe('https:sources.spec.test@L29uZS90d28')
  expect(await handed('https://sources.spec.test//one//two')).toBe('https:sources.spec.test@L29uZS90d28')
})

// a browser opens each at https://sources.spec.test, and FKN refuses a host in capitals or the default port
test('a link\'s scheme and host in capitals and its default port are handed over as a browser reads them', async () => {
  expect(await handed('HTTPS://Sources.Spec.test')).toBe('https:sources.spec.test')
  expect(await handed('https://sources.spec.test:443/One')).toBe('https:sources.spec.test@L09uZQ')
  expect(await handed('https://sources.spec.test:8443')).toBe('https:sources.spec.test:8443')
})

// what comes before an `@` in a link is a name, never the source's host
test('a link carrying a name, a password, a query or a fragment is handed over as typed', async () => {
  for (const typed of ['https://name:secret@sources.spec.test', 'https://sources.spec.test@L3g', 'https://sources.spec.test/?one=two', 'https://sources.spec.test#one']) {
    expect(await handed(typed), typed).toBe(typed)
  }
})

test('the installer\'s own forms, an http link and anything else are handed over as typed', async () => {
  for (const typed of ['https:sources.spec.test', 'https:sources.spec.test@L29uZQ', 'https:sources.spec.test/one/', 'npm:@spec/one', 'http://sources.spec.test', 'https://', 'https:///one', 'nope']) {
    expect(await handed(`  ${typed} `), typed).toBe(typed)
  }
})

test('declining FKN\'s confirm keeps the address, and an empty one asks nothing', async () => {
  calls.installPlugin.mockResolvedValueOnce(null)
  const { host } = render()
  const input = await typeAddress(host, 'npm:@spec/one')
  await submit(host)
  await flush()
  expect(input.value).toBe('npm:@spec/one')

  calls.installPlugin.mockClear()
  await typeAddress(host, '   ')
  await submit(host)
  expect(calls.installPlugin).not.toHaveBeenCalled()
})

test('right to left, each count after a package\'s address is isolated', async () => {
  try {
    await startLanguage({ language: 'ar', languages: ['ar'] })
    const { row } = render([FAMILY])
    expect(row(FAMILY.uri).querySelector('.meta')!.textContent).toBe('npm:@spec/family · \u2068\u20683\u2069 مصادر\u2069 · \u2068غير متاح: \u20681\u2069\u2069')
  } finally {
    await startLanguage({ language: 'en', languages: ['en-US'] })
  }
})

describe('in Russian', () => {
  beforeAll(() => startLanguage({ language: 'ru', languages: ['ru-RU'] }))
  afterAll(() => startLanguage({ language: 'en', languages: ['en-US'] }))

  test('a package counts its sources and those it could not register in the forms each count takes', () => {
    const FIVE: PluginStatus = {
      uri: 'npm:@spec/five',
      state: 'connected',
      sources: ['a', 'b', 'c', 'd', 'e'].map(origin => ({ origin: `five-${origin}`, name: origin.toUpperCase() })),
      rejected: [{ origin: 'x', reason: 'no catalogue' }, { origin: 'y', reason: 'no catalogue' }],
    }
    const { row } = render([FAMILY, FIVE])
    expect(row(FAMILY.uri).querySelector('.name')!.textContent).toBe('Alpha, Beta, Gamma')
    expect(row(FAMILY.uri).querySelector('.meta')!.textContent).toBe('npm:@spec/family · 3 источника · 1 недоступен')
    expect(row(FIVE.uri).querySelector('.meta')!.textContent).toBe('npm:@spec/five · 5 источников · 2 недоступны')
    expect(row(FIVE.uri).querySelector('.pill')!.textContent).toBe('Подключён')
    expect(row(FIVE.uri).querySelector('button')!.getAttribute('aria-label')).toBe('Удалить A, B, C, D, E')
  })
})

describe('a source that lists settings', () => {
  const ASKING: PluginStatus = {
    ...CONNECTED,
    settings: [
      { key: 'address', label: 'Server address', kind: 'url', required: true },
      { key: 'apiKey', label: 'Server key', kind: 'secret', required: true },
      { key: 'category', label: 'Category', kind: 'text' },
    ],
  }
  const SECRET = 'a-secret-the-page-keeps'
  const keep = (values: object) => stored.set(PLUGIN_VALUES_KEY, JSON.stringify({ [ASKING.uri]: values }))
  const field = (row: HTMLElement, label: string) => [...row.querySelectorAll('label')].find(item => item.textContent === label)!.querySelector('input')!
  const fill = (input: HTMLInputElement, value: string) => act(() => {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const save = (row: HTMLElement) => act(async () => { row.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  const saveButton = (row: HTMLElement) => row.querySelector('form button')!

  test('shows a form on its row in the words of the plugin, each field its kind, and one that lists none shows none', () => {
    const { row } = render([ASKING, { ...FAILED }, { ...CONNECTED, uri: 'npm:@spec/two' }])
    expect([...row(ASKING.uri).querySelectorAll('label')].map(label => label.textContent)).toEqual(['Server address', 'Server key', 'Category'])
    expect([...row(ASKING.uri).querySelectorAll('input')].map(input => input.getAttribute('type'))).toEqual(['url', 'password', 'text'])
    expect([...row(ASKING.uri).querySelectorAll('input')].map(input => input.getAttribute('aria-required'))).toEqual(['true', 'true', null])
    expect(row(FAILED.uri).querySelector('form')).toBeNull()
    expect(row('npm:@spec/two').querySelector('form')).toBeNull()
  })

  test('a field keyed after a member of every object, as the worker reads it, leaves the form and the row standing', () => {
    const settings = readPluginSettings([{ key: 'constructor', label: 'Odd', kind: 'text' }, ASKING.settings![0]])
    const { row } = render([{ ...ASKING, settings }])
    expect([...row(ASKING.uri).querySelectorAll('label')].map(label => label.textContent)).toEqual(['Server address'])
  })

  test('what is kept but cannot be read shows an empty form, and the row stays', () => {
    stored.set(PLUGIN_VALUES_KEY, '{not json')
    const { row } = render([ASKING])
    expect(field(row(ASKING.uri), 'Server address').value).toBe('')
    expect(row(ASKING.uri).querySelector('.pill')!.textContent).toBe('Connected')
  })

  test('a secret is a password input, and what was saved for it is never on the page as text', () => {
    keep({ address: 'https://server.spec.test', apiKey: SECRET })
    const { host, row } = render([ASKING])
    const input = field(row(ASKING.uri), 'Server key')
    expect(input.getAttribute('type')).toBe('password')
    expect(input.value, 'it can be replaced or cleared').toBe(SECRET)
    expect(host.textContent).not.toContain(SECRET)
  })

  test('Save hands over what was entered, trimmed, without what was left empty, and has nothing to do until the next change', async () => {
    keep({ category: 'old' })
    const { row } = render([ASKING])
    const form = row(ASKING.uri)
    expect(saveButton(form).getAttribute('aria-disabled'), 'nothing to save yet').toBe('true')
    await save(form)
    expect(calls.configurePlugin).not.toHaveBeenCalled()

    await fill(field(form, 'Server address'), '  https://server.spec.test ')
    await fill(field(form, 'Server key'), SECRET)
    await fill(field(form, 'Category'), '   ')
    expect(saveButton(form).getAttribute('aria-disabled')).toBeNull()
    await save(form)
    expect(calls.configurePlugin).toHaveBeenCalledExactlyOnceWith(ASKING.uri, { address: 'https://server.spec.test', apiKey: SECRET, category: null })
    expect(field(form, 'Server address').value).toBe('https://server.spec.test')
    expect(saveButton(form).getAttribute('aria-disabled')).toBe('true')
  })

  test('what another site saved shows in an open form, keeps what is being typed, and a save does not put the old value back', async () => {
    keep({ address: 'https://old.spec.test', apiKey: 'old' })
    const { row } = render([ASKING])
    const form = row(ASKING.uri)
    await fill(field(form, 'Category'), 'typing')

    keep({ address: 'https://server.spec.test', apiKey: SECRET })
    await act(async () => { for (const listener of fake.listeners) listener() })
    expect(field(form, 'Server address').value).toBe('https://server.spec.test')
    expect(field(form, 'Category').value, 'the field being typed in').toBe('typing')

    await save(form)
    expect(calls.configurePlugin).toHaveBeenCalledExactlyOnceWith(ASKING.uri, { category: 'typing' })
  })

  test('a form that has not heard of what this browser holds saves only what the viewer changed in it', async () => {
    keep({ address: 'https://server.spec.test', apiKey: 'old' })
    const { row } = render([ASKING])
    const form = row(ASKING.uri)

    keep({ address: 'https://server.spec.test', apiKey: 'newer, from another tab' })
    await fill(field(form, 'Category'), 'typing')
    await save(form)
    expect(calls.configurePlugin).toHaveBeenCalledExactlyOnceWith(ASKING.uri, { category: 'typing' })
  })

  test('a field the package no longer asks for goes at the next save', async () => {
    keep({ address: 'https://server.spec.test', retired: 'kept-from-an-older-version' })
    const { row } = render([ASKING])
    const form = row(ASKING.uri)
    await fill(field(form, 'Category'), 'typing')
    await save(form)
    expect(calls.configurePlugin).toHaveBeenCalledExactlyOnceWith(ASKING.uri, { category: 'typing', retired: null })
  })

  // without `act` a page's effects wait for the next frame, as they do on a page, and nothing tells a form not yet subscribed
  test('what arrives between the form\'s first render and its subscribing shows', async () => {
    keep({ apiKey: 'old' })
    fake.statuses = [ASKING]
    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)
    renderTree(withIntl(<PluginsSection/>), host)
    const form = host.querySelector<HTMLElement>(`[data-plugin="${ASKING.uri}"]`)!
    expect(field(form, 'Server key').value).toBe('old')

    keep({ apiKey: SECRET })
    await vi.waitFor(async () => {
      await flush()
      expect(field(form, 'Server key').value).toBe(SECRET)
    })
  })

  test('Save stays on the page, whether or not there is anything to save', async () => {
    const { row } = render([ASKING])
    const submit = new Event('submit', { bubbles: true, cancelable: true })
    await act(async () => { row(ASKING.uri).querySelector('form')!.dispatchEvent(submit) })
    expect(submit.defaultPrevented).toBe(true)
  })

  test('a required field left empty shows in one line on its row, until it is saved, and the rest of the list stays', async () => {
    keep({ address: 'https://server.spec.test' })
    const { row } = render([ASKING, FAMILY])
    const form = row(ASKING.uri)
    expect(form.querySelector('.failure')!.textContent).toBe('Required: Server key')
    expect(row(FAMILY.uri).querySelector('.failure'), 'on its own row').toBeNull()
    expect(row(FAMILY.uri).querySelector('.pill')!.textContent).toBe('Connected')

    await fill(field(form, 'Server key'), SECRET)
    expect(form.querySelector('.failure'), 'typed is not saved').not.toBeNull()
    await save(form)
    expect(form.querySelector('.failure')).toBeNull()
  })

  test('a required field can be saved empty, and so can every field', async () => {
    keep({ address: 'https://server.spec.test', apiKey: SECRET })
    const { row } = render([ASKING])
    const form = row(ASKING.uri)
    await fill(field(form, 'Server address'), '')
    await fill(field(form, 'Server key'), '')
    await save(form)
    expect(calls.configurePlugin).toHaveBeenCalledExactlyOnceWith(ASKING.uri, { address: null, apiKey: null })
    expect(form.querySelector('.failure')!.textContent).toBe('Required: Server address, Server key')
  })
})

test('Settings opens the connected package once, keeps the ordinary form, and closes on disconnect', async () => {
  const release = vi.fn()
  calls.showPluginSettings.mockReturnValue(release)
  const own: PluginStatus = {
    ...FAMILY, hasSettingsPanel: true, settings: [{ kind: 'text', key: 'ordinary', label: 'Ordinary', required: false }],
  }
  const { row } = render([own, CONNECTED, { ...FAILED, hasSettingsPanel: true }])
  const open = row(own.uri).querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!
  expect(open.textContent).toBe('Settings')
  expect(row(own.uri).querySelector('form input')).not.toBeNull()
  expect(row(CONNECTED.uri).querySelector('button[aria-haspopup="dialog"]')).toBeNull()
  expect(row(FAILED.uri).querySelector('button[aria-haspopup="dialog"]')).toBeNull()
  expect(calls.showPluginSettings).not.toHaveBeenCalled()
  act(() => { open.click() })
  await flush()
  expect(calls.showPluginSettings).toHaveBeenCalledExactlyOnceWith(own.uri, row(own.uri).querySelector('.slot'), expect.any(Function))
  act(() => { button(row(own.uri), 'Close')!.click() })
  await flush()
  expect(row(own.uri).querySelector('[role="dialog"]')).toBeNull()
  expect(release).toHaveBeenCalledOnce()
  act(() => { open.click() })
  await flush()
  act(() => {
    fake.statuses = [{ ...own, state: 'connecting' }]
    for (const listener of fake.listeners) listener()
  })
  await flush()
  expect(release).toHaveBeenCalledTimes(2)
  expect(row(own.uri).querySelector('[role="dialog"]')).toBeNull()
  expect(calls.configurePlugin).not.toHaveBeenCalled()
})

test('retry a failed source without removing its data or making a temporary package permanent', async () => {
  const tab: PluginStatus = { ...FAILED, uri: 'npm:@spec/temporary', temporary: true }
  const { row } = render([FAILED, CONNECTED, tab])
  expect(button(row(CONNECTED.uri), 'Retry')).toBeUndefined()
  expect(button(row(tab.uri), 'Retry')).toBeUndefined()
  await act(async () => { button(row(FAILED.uri), 'Retry')!.click() })
  expect(calls.installPlugin).toHaveBeenCalledExactlyOnceWith(FAILED.uri)
  expect(calls.disablePlugin).not.toHaveBeenCalled()
})
