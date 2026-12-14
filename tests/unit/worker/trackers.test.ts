// The trackers the worker serves, with the server each is built on replaced: what an answer names a
// tracker as when the tracker itself could not (it has not answered yet, or its server failed).
import { expect, test, vi } from 'vite-plus/test'

vi.mock('../../../src/worker/extractor', () => ({ makeExtractor: (extractor: unknown) => ({ extractor }) }))
vi.mock('../../../src/worker/site-sessions', () => ({ siteSession: () => ({}) }))

const { trackerOf, trackers } = await import('../../../src/worker/trackers')

test('names Crunchyroll as keeping Plan to watch alone, on 5 stars, and Simkl as scoring on 10 before resolving title restrictions', () => {
  const named = Object.fromEntries(trackers.map(entry => [entry.extractor.origin, trackerOf(entry)]))
  expect(Object.keys(named).sort()).toEqual(['anilist', 'cr', 'mal', 'simkl', 'stub', 'trakt'])
  expect(named.cr).toMatchObject({ id: 'cr', name: 'Crunchyroll', canWrite: false, statuses: ['PLANNING'], scoreScale: 'POINT_5' })
  expect(named.simkl).toMatchObject({ name: 'Simkl', canWrite: false, scoreScale: 'POINT_10' })
  for (const id of ['anilist', 'mal', 'stub', 'trakt']) expect(named[id]!.statuses, id).toBeNull()
})
