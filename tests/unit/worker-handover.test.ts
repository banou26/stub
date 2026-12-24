// What src/worker.ts hands the worker before the page's first question, and again on every change: here, the store it
// reads, the merge order (src/sources/merge-order.ts) and the languages a source added in Settings is handed
// (src/viewer-languages.ts).
import { expect, test, vi } from 'vite-plus/test'

const stored = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => { stored.set(key, value) },
  removeItem: (key: string) => { stored.delete(key) },
})
vi.stubGlobal('navigator', { languages: ['fr-FR'] })
vi.stubGlobal('location', new URL('http://localhost/title/ag:(anilist:1)'))

// every call the page makes on the worker's api, by name
const handed = vi.hoisted(() => [] as [string, unknown[]][])
const sessions = vi.hoisted(() => ({ resolvers: {}, received: [] as unknown[] }))
vi.mock('../../src/worker/index?worker', () => ({ default: class {} }))
vi.mock('../../src/tracking/site-sessions', () => ({ sessionResolvers: sessions.resolvers }))
vi.mock('@fkn/lib', () => ({ relayWorker: async () => {} }))
vi.mock('osra', () => ({
  expose: async (resolvers: unknown, { key }: { key: string }) => {
    if (key === 'sessions') sessions.received.push(resolvers)
    if (key !== 'yoga') return
    return new Proxy({}, {
      // not thenable, as the awaited osra api is not
      get: (_, name: string) => name === 'then' ? undefined : async (...args: unknown[]) => { handed.push([name, args]) },
    })
  },
}))

await import('../../src/worker')
const { keepAudioLanguage, keepSubtitleLanguage } = await import('../../src/utils/track-languages')
const { writeMergeOrder } = await import('../../src/sources/merge-order')

const languagesHanded = () => handed.filter(([name]) => name === 'setViewerLanguages').map(([, [languages]]) => languages)
const mergeOrdersHanded = () => handed.filter(([name]) => name === 'setMergeOrder').map(([, [order]]) => order)

test('the worker receives the page’s session handlers once', () => {
  expect(sessions.received).toHaveLength(1)
  expect(sessions.received[0]).toBe(sessions.resolvers)
})

test('the worker boots the catalogue once, with the saved merge order applied before the first pass', () => {
  const calls = handed.map(([name]) => name)
  expect(calls.filter(name => name === 'startGraph')).toHaveLength(1)
  expect(calls.indexOf('setMergeOrder')).toBeLessThan(calls.indexOf('startGraph'))
  expect(calls.indexOf('startGraph')).toBeLessThan(calls.indexOf('setDisabledSources'))
})

test('the merge order reaches the worker at start, and again on each change', () => {
  expect(mergeOrdersHanded()).toEqual([[]])
  writeMergeOrder(['anilist', 'mal'])
  expect(mergeOrdersHanded()).toEqual([[], ['anilist', 'mal']])
})

test("the viewer's languages reach the worker at start, and again on each pick", () => {
  const always = { alwaysSubtitles: false }
  expect(languagesHanded()).toEqual([{ language: 'fr-FR', ...always }])
  keepAudioLanguage('Japanese')
  keepSubtitleLanguage(null)
  expect(languagesHanded()).toEqual([
    { language: 'fr-FR', ...always },
    { language: 'fr-FR', audio: 'ja', ...always },
    { language: 'fr-FR', audio: 'ja', subtitles: null, ...always },
  ])
})
