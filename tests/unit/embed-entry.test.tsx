// FIRST: ./components/dom installs the document the embed renders into.
import './components/dom'

import type { PlayerProps } from '../../src/sources/players'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

// stub's own embed page, which reads what to play from its url and hands it to the source's player

const played = vi.hoisted(() => [] as PlayerProps[])
const account = vi.hoisted(() => ({ availability: vi.fn(), readFileSealed: vi.fn() }))
vi.mock('../../src/tracking/account-trackers-live', () => ({ trackerLinkStorage: {
  ...account, onChange: async () => () => {}, encryption: async () => ({ unlocked: true }),
} }))
vi.mock('../../src/sources/players', () => ({
  getPlayer: () => (props: PlayerProps) => {
    played.push(props)
    return null
  },
}))
vi.mock('../../src/embed-title', () => ({ receiveEmbedTitle: () => () => {} }))

const lib = vi.hoisted(() => ({ extension: false, taken: [] as (() => void)[] }))
vi.mock('@fkn/lib', () => ({
  isExtensionExposed: () => lib.extension,
  shell: { onUpdateTaken: (handler: () => void) => { lib.taken.push(handler); return () => {} } },
}))
// what the lib does when an FKN update is taken in any tab: the page's handlers run, or with none it reloads
const reload = vi.fn()
const takeFknUpdate = () => lib.taken.length ? lib.taken.forEach(handler => handler()) : reload()

const check = vi.hoisted(() => ({ calls: [] as unknown[][], answer: Promise.resolve(['r3']) }))
vi.mock('../../src/sources/crunchyroll/relay-check', () => ({
  unlistedRelays: (...args: unknown[]) => {
    check.calls.push(args)
    return check.answer
  },
}))

// the embed reads its url once, as its module loads
const open = async (params: Record<string, string>) => {
  const before = played.length
  vi.stubGlobal('location', { search: `?${new URLSearchParams(params)}` })
  vi.resetModules()
  await import('../../src/embed')
  await vi.waitFor(() => expect(played.length).toBeGreaterThan(before))
  return played.at(-1)!
}

const CRUNCHYROLL = { mediaUri: 'ag:(anilist:1)', episodeUri: 'ag:(anilist:1-1,cr:S-A-E1)', sourceUri: 'cr:S-A-E1', url: 'https://www.crunchyroll.com/watch/E1', triedRelays: 'r1,r2' }

test('a standalone embed with another site’s address starts neither the player nor its preflight', async () => {
  const query = new URLSearchParams({ ...CRUNCHYROLL, url: 'https://other.example/watch/E1' })
  vi.stubGlobal('location', { search: '?' + query })
  vi.resetModules()
  await import('../../src/embed')
  await vi.waitFor(() => expect(document.getElementById('app')!.textContent).toBe('Unsupported or missing parameters'))
  expect(played).toEqual([])
  expect(check.calls).toEqual([])
})

beforeEach(() => {
  document.body.replaceChildren(Object.assign(document.createElement('div'), { id: 'app' }))
  played.length = 0
  account.availability.mockReset().mockResolvedValue('disconnected')
  account.readFileSealed.mockReset()
  check.calls = []
  lib.extension = false
  lib.taken = []
  reload.mockClear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

test('the player starts past the relays the watch page handed over', async () => {
  expect((await open(CRUNCHYROLL)).triedRelays).toEqual(['r1', 'r2'])
})

test('the loading screen receives the episode immediately and the saved tracker only after the account answers', async () => {
  const pending = Promise.withResolvers<string>()
  account.availability.mockReturnValueOnce(pending.promise)
  account.readFileSealed.mockResolvedValue({ data: new TextEncoder().encode('["cr"]'), sealedAt: 'now', updatedAt: '1' })
  try {
    const opening = await open(CRUNCHYROLL)
    expect(opening.url).toBe(CRUNCHYROLL.url)
    expect(opening.tracker).toBeNull()
  } finally {
    pending.resolve('connected')
  }
  await vi.waitFor(() => expect(played.at(-1)?.tracker).toMatchObject({ linked: true }))
  expect(account.readFileSealed).toHaveBeenCalledExactlyOnceWith('tracking/linked-players-v1.json')
})

test('the player starts in the languages the watch page handed over, Automatic in the viewer\'s', async () => {
  vi.stubGlobal('navigator', { languages: ['fr-CA'] })
  expect((await open({ ...CRUNCHYROLL, 'stub.player.audio-language': 'Japanese', 'stub.player.subtitle-language': 'off', 'stub.player.always-subtitles': 'on' })).languages)
    .toEqual({ audio: 'Japanese', subtitles: null, alwaysSubtitles: true })
  expect((await open(CRUNCHYROLL)).languages).toEqual({ audio: 'fr-CA', subtitles: 'fr-CA', alwaysSubtitles: false })
})

test('a Crunchyroll episode is checked past those relays as the page loads, and the player gets the answer', async () => {
  const props = await open(CRUNCHYROLL)

  expect(check.calls).toEqual([['https://www.crunchyroll.com/watch/E1', ['r1', 'r2']]])
  expect(props.unlistedRelays).toBe(check.answer)
})

test('with the extension nothing is checked, as its frame has no relay to choose', async () => {
  lib.extension = true
  const props = await open(CRUNCHYROLL)

  expect(check.calls).toEqual([])
  expect(props.unlistedRelays).toBeUndefined()
})

test('another source\'s episode is not checked', async () => {
  const props = await open({ mediaUri: 'ag:(tmdb:1)', episodeUri: 'ag:(tmdb:1-1,amazon:G)', sourceUri: 'amazon:G', url: 'https://watch.amazon.co.jp/watch?gti=amzn1.dv.gti.G' })

  expect(check.calls).toEqual([])
  expect(props.unlistedRelays).toBeUndefined()
})

test('an FKN update taken while the player plays leaves it playing, for the watch page to reload it with itself', async () => {
  await open(CRUNCHYROLL)
  takeFknUpdate()

  expect(reload).not.toHaveBeenCalled()
})
