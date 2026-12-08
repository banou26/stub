// FIRST: ../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount } from '../components/dom'

import { expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'

const plugins = vi.hoisted(() => ({ statuses: [] as object[], listeners: new Set<() => void>() }))
vi.mock('../../../src/plugins', () => ({
  pluginStatuses: () => plugins.statuses,
  onPluginsChange: (listener: () => void) => {
    plugins.listeners.add(listener)
    return () => { plugins.listeners.delete(listener) }
  },
}))

const { declaredAccess, usePluginStatuses } = await import('../../../src/utils/use-plugin-statuses')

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
