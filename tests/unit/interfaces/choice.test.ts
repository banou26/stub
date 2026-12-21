import { afterEach, expect, test, vi } from 'vite-plus/test'

import { canKeep, INTERFACE_KEY, PAPER, permitted, samePin, savedChoice, separateTenant, setChoice, STUB_ID } from '../../../src/interfaces/choice'

const candidate = { uri: 'npm:example', version: '1.2.3', installedAt: 500, name: 'Example' }
afterEach(() => vi.unstubAllGlobals())

test('Stub may not mount its own package, aliases, a same-origin tenant or an arbitrary target', () => {
  for (const uri of ['npm:@banou/stub', 'npm:@banou/stub@1', 'https:stub.fkn.app', 'https:anime.fkn.app', 'https:series.fkn.app', 'https:movies.fkn.app', 'javascript:unknown']) {
    expect(permitted({ ...candidate, uri })).toBe(false)
  }
  expect(permitted({ ...candidate, appId: STUB_ID })).toBe(false)
  const origin = 'https://00a' + STUB_ID.slice(8) + '.sdbx.app'
  expect(separateTenant('https://another.sdbx.app/', origin)).toBe(true)
  for (const url of [origin, origin.replace('00a', 'g0a'), 'https://host.sdbx.app.example.org', 'https://host.sdbx.app:8000', 'http://host.sdbx.app', 'https://example.org']) {
    expect(separateTenant(url, origin)).toBe(false)
  }
  expect(separateTenant('https://another.sdbx.app/test', 'https://another.sdbx.app')).toBe(false)
})

test('installation, temporary use, unpinned sites, a different device and a changed version grant no default', () => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key),
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
  for (const pin of [{ ...candidate, temporary: true as const }, { ...candidate, version: null }]) {
    expect(canKeep(pin)).toBe(false)
    setChoice('here', pin)
  }
  expect(values.size).toBe(0)
  setChoice('here', candidate)
  expect(savedChoice('there')).toBeUndefined()
  expect(savedChoice('here')).toEqual(candidate)
  for (const update of [{ installedAt: 501 }, { version: '2' }, { temporary: true as const }]) {
    expect(samePin(candidate, { ...candidate, ...update })).toBe(false)
  }
  setChoice('here', PAPER)
  expect(savedChoice('here')).toBe(PAPER)
  setChoice('here')
  expect(values.size).toBe(0)
  values.set(INTERFACE_KEY, 'invalid')
  expect(savedChoice('here')).toBeUndefined()
})
