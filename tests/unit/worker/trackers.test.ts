// The trackers the worker serves, with the server each is built on replaced: what an answer names a
// tracker as when the tracker itself could not (it has not answered yet, or its server failed).
import { expect, test, vi } from 'vite-plus/test'

import type { PageApi, SiteSession } from '../../../src/tracking/site-session'

type Context = { session: (site: string) => SiteSession<PageApi> }
const { contexts, trackerListScope } = vi.hoisted(() => ({
  contexts: new Map<string, () => Context>(),
  trackerListScope: vi.fn((_site: string) => undefined),
}))
vi.mock('../../../src/worker/extractor', () => ({
  makeExtractor: (extractor: { origin: string }, { context }: { context: () => Context }) => {
    contexts.set(extractor.origin, context)
    return { extractor }
  },
}))
vi.mock('../../../src/worker/site-sessions', () => ({ siteSession: () => ({}), trackerListScope }))

const { copies, trackerOf, trackers } = await import('../../../src/worker/trackers')

test('an active list checks the provider session before copying and skips a device-only sign-in', () => {
  const close = copies.observe('VIDEO', new AbortController().signal)
  try {
    const { session } = contexts.get('anilist')!()
    expect(session('anilist').beginListCopy!('VIDEO')).toBeUndefined()
    expect(trackerListScope).toHaveBeenCalledExactlyOnceWith('anilist')
  } finally {
    close()
  }
})

test('names Crunchyroll as keeping Plan to watch alone, on 5 stars, and Simkl as scoring on 10 before resolving title restrictions', () => {
  const named = Object.fromEntries(trackers.map(entry => [entry.extractor.origin, trackerOf(entry)]))
  expect(Object.keys(named).sort()).toEqual(['anilist', 'cr', 'mal', 'simkl', 'stub', 'trakt'])
  expect(named.cr).toMatchObject({ id: 'cr', name: 'Crunchyroll', canWrite: false, statuses: ['PLANNING'], scoreScale: 'POINT_5' })
  expect(named.simkl).toMatchObject({ name: 'Simkl', canWrite: false, scoreScale: 'POINT_10' })
  for (const id of ['anilist', 'mal', 'stub', 'trakt']) expect(named[id]!.statuses, id).toBeNull()
})
