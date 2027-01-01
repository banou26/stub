import { afterEach, expect, test, vi } from 'vite-plus/test'
import { handoffPath, resetInterfaces, showScreen, type Visit } from '../../../src/interfaces/navigation'

const router = vi.hoisted(() => ({ navigate: vi.fn(), useLocationProperty: vi.fn() }))
vi.mock('wouter/use-browser-location', () => router)

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const title = { title: 'Test', format: 'series' as const, source: 'anilist', id: 123 }

test('the URL is a normal Stub route and an account switch revokes its in-memory visit immediately', () => {
  const pin = { uri: 'npm:example', name: 'Example', installedAt: 500, version: '1' }
  const visit: Visit = { id: 'visit', preview: true, pin, revoke: vi.fn() }
  const history = { state: null }
  vi.stubGlobal('history', history)
  vi.stubGlobal('requestAnimationFrame', vi.fn())
  router.navigate.mockImplementation((_path, options) => { history.state = options.state })
  showScreen(visit, { kind: 'title', title })
  expect(router.navigate.mock.calls[0]?.[0]).toMatch(/^\/title\/ag:\(anilist:123\)/)
  expect(Object.keys(history.state!)).toEqual(['stubInterface', 'stubDefault'])
  const oldState = history.state
  resetInterfaces()
  expect(visit.revoke).toHaveBeenCalledOnce()
  expect(router.navigate).toHaveBeenLastCalledWith('/settings#appearance', expect.objectContaining({ replace: true }))
  history.state = oldState
  resetInterfaces()
  expect(visit.revoke).toHaveBeenCalledOnce()
})

test('native reader and playback addresses are made from the verified edition and episode', () => {
  expect(handoffPath({ title, part: { kind: 'episode', number: 2, mediaUri: 'ag:(jw:4-26)', uri: 'ag:(jw:23)' } }))
    .toBe('/watch/ag:(jw:4-26)/ag:(jw:23)')
  expect(handoffPath({ title: { ...title, format: 'book' }, part: {
    kind: 'chapter', number: 1, mediaUri: 'ag:(anilist:123,webtoon:en.2154)', uri: 'webtoon:en.2154-1',
  } })).toBe('/read/ag:(anilist:123,webtoon:en.2154)/webtoon:en.2154-1')
})
