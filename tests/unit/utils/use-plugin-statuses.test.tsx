// FIRST: ../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount } from '../components/dom'

import { expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'
import { intl } from '../../../src/i18n'

const plugins = vi.hoisted(() => ({ statuses: [] as object[], listeners: new Set<() => void>() }))
vi.mock('../../../src/plugins', () => ({
  pluginStatuses: () => plugins.statuses,
  onPluginsChange: (listener: () => void) => {
    plugins.listeners.add(listener)
    return () => { plugins.listeners.delete(listener) }
  },
}))

const { declaredAccess, pluginName, usePluginStatuses } = await import('../../../src/utils/use-plugin-statuses')

test('a large source family uses its package address in notices and Settings instead of listing dozens of names', () => {
  const sources = Array.from({ length: 59 }, (_, i) => ({ origin: 'reader' + i, name: 'Publisher ' + i }))
  expect(pluginName(intl, { uri: 'https:readers.example', sources })).toBe('readers.example')
  expect(pluginName(intl, { uri: 'npm:@example/readers', sources })).toBe('@example/readers')
  expect(pluginName(intl, { uri: 'npm:@example/readers', sources: sources.slice(0, 1) })).toBe('Publisher 0')
})

const States = () => <p>{usePluginStatuses().map(status => (status as { state: string }).state).join()}</p>

test('a package that connects between the first render and the subscription is heard', () => {
  plugins.statuses = [{ uri: 'npm:source', state: 'connecting' }]
  let host!: HTMLElement
  act(() => {
    host = mount(<States/>)
    plugins.statuses = [{ uri: 'npm:source', state: 'connected' }]
    for (const listener of plugins.listeners) listener()
  })
  expect(host.textContent).toBe('connected')
  unmount(host)
})

// a film's cards and the watch page's read one answer: a card reading Account in one and nothing in the other says two things
test('what an added source declared playing it needs: of a connected source that plays, else nothing', () => {
  const statuses = [
    { uri: 'npm:family', state: 'connected' as const, sources: [
      { origin: 'library', name: 'Library', access: 'account' as const },
      { origin: 'plan', name: 'Plan', access: 'paid' as const },
      { origin: 'open', name: 'Open' },
      { origin: 'subs', name: 'Subtitles', access: 'account' as const, subtitlesOnly: true as const },
    ] },
    { uri: 'npm:failed', state: 'error' as const, sources: [{ origin: 'gone', name: 'Gone', access: 'paid' as const }] },
    { uri: 'npm:early', state: 'connecting' as const },
  ]
  expect(['library', 'plan', 'open', 'subs', 'gone', 'unknown'].map(origin => declaredAccess(statuses, origin)))
    .toEqual(['account', 'paid', 'none', 'none', 'none', 'none'])
})
