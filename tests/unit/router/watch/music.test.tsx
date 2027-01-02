// FIRST: ../../components/dom installs the document @emotion/react reads at module scope.
import { button, mount, unmount, withIntl } from '../../components/dom'

import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { MusicControl } from '../../../../src/router/watch/music'

const broker = vi.hoisted(() => ({ connect: vi.fn(), install: vi.fn() }))
vi.mock('@fkn/lib/packages', () => broker)
vi.mock('lucide-react', () => ({ Music: () => null, X: () => null }))

const match = { status: 'match', track: { provider: 'shazam', title: 'Song', artist: 'Artist', url: 'https://www.shazam.com/track/1' } }
const bytes = new ArrayBuffer(512)
const listen = vi.fn()
const embed = { contentDocument: { [Symbol.for('stub.player.listen')]: listen } } as unknown as HTMLIFrameElement
const scan = vi.fn()
const decode = vi.fn()
const clip = (seconds: number, heard = seconds) => ({
  numberOfChannels: 1, sampleRate: 16_000, duration: seconds, length: seconds * 16_000,
  getChannelData: () => Float32Array.from({ length: seconds * 16_000 }, (_, i) => i < heard * 16_000 && i % 2 ? .5 : 0),
})
let host: HTMLElement
const press = (name: string) => act(() => {
  (button(host, name) ?? host.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`))!.click()
})
const says = (words: string) => vi.waitFor(() => expect(host.querySelector('[role="status"]')!.textContent).toBe(words), 10_000)

beforeEach(() => {
  vi.resetAllMocks()
  listen.mockImplementation(async (signal, started) => {
    started(signal)
    return bytes
  })
  broker.install.mockResolvedValue({ uri: 'https:magni.fkn.app' })
  decode.mockResolvedValue(clip(8))
  scan.mockResolvedValue(match)
  broker.connect.mockResolvedValue({ remote: { identify: scan }, closed: new Promise(() => {}) })
  vi.stubGlobal('OfflineAudioContext', class { decodeAudioData = decode })
  host = mount(withIntl(<MusicControl embed={embed}/>))
  press('Identify music')
})
afterEach(() => {
  vi.doUnmock('@banou/magni')
  vi.unstubAllGlobals()
  unmount(host)
})

test('one click asks the Magni that viewers installed and shows its song', async () => {
  const answer = Promise.withResolvers<typeof match>()
  scan.mockReturnValue(answer.promise)
  decode.mockResolvedValue(clip(8.5))
  press('Listen')
  await says('Searching...')
  answer.resolve(match)
  await says('SongArtistShazam')
  expect(broker.connect).toHaveBeenCalledExactlyOnceWith('https:magni.fkn.app', expect.anything())
  expect(scan).toHaveBeenCalledExactlyOnceWith(expect.any(Float32Array), 'shazam')
  expect(scan.mock.calls[0]![0]).toHaveLength(8 * 16_000)
  expect(broker.connect.mock.calls[0]![1]).toMatchObject({ protocol: 'magni@1', signal: { aborted: true } })
  expect(host.querySelector('a')!.href).toBe('https://www.shazam.com/track/1')
})

test.each(['https://lis.tn/album', 'https://song.link/track'])('a Shazam match with a link to %s shows only the song', async url => {
  scan.mockResolvedValue({ ...match, track: { ...match.track, url } })
  press('Listen')
  await vi.waitFor(() => expect(host.querySelector('[role="status"]')!.textContent).toContain('SongArtist'))
  expect(host.querySelector('a')).toBeNull()
})

test.each<[string, string, () => void]>([
  ['a miss', 'No results found.', () => { scan.mockResolvedValue({ status: 'no-match', provider: 'shazam' }) }],
  ['a failed connection', 'Search did not answer.', () => { broker.connect.mockRejectedValue({ code: 'timeout' }) }],
  ['a file renamed by a deploy', 'Search did not answer.', () => { vi.doMock('@banou/magni', () => { throw Error('gone') }) }],
  ['a refused install', '', () => { broker.install.mockResolvedValue(null) }],
  ['an unavailable install', 'Search did not answer.', () => { broker.install.mockRejectedValue(Error('offline')) }],
])('%s ends a search with "%s"', async (_, words, arrange) => {
  arrange()
  press('Listen')
  await vi.waitFor(() => expect(button(host, 'Listen')).toBeDefined(), 10_000)
  await says(words)
})

test.each<[string, () => Promise<unknown>]>([
  ['silence', async () => clip(8, 0)],
  ['a short beep', async () => clip(8, .5)],
  ['one second', async () => clip(1)],
  ['an unreadable recording', async () => { throw new DOMException('Decoding failed', 'EncodingError') }],
])('%s never contacts Magni, and the tab can be shared instead', async (_, decoded) => {
  vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia: vi.fn() } })
  decode.mockImplementation(decoded)
  press('Listen')
  await says('No audio detected.')
  expect(button(host, 'Share tab audio')).toBeDefined()
  expect(broker.connect).not.toHaveBeenCalled()
})

test('the install starts during recording and Cancel reaches it before a late answer', async () => {
  const audio = Promise.withResolvers<ArrayBuffer>()
  const installation = Promise.withResolvers<{ uri: string }>()
  listen.mockImplementation((signal, started) => {
    started(signal)
    return audio.promise
  })
  broker.install.mockReturnValue(installation.promise)
  press('Listen')
  await vi.waitFor(() => expect(broker.install).toHaveBeenCalledOnce())
  const signal = listen.mock.calls[0]![0] as AbortSignal
  expect(broker.install).toHaveBeenCalledExactlyOnceWith('https:magni.fkn.app', { noConfirm: true, signal })
  expect(signal.aborted).toBe(false)
  await says('Listening…')
  expect(broker.connect).not.toHaveBeenCalled()
  audio.resolve(bytes)
  await says('Searching...')
  press('Cancel')
  expect(signal.aborted).toBe(true)
  installation.resolve({ uri: 'https:magni.fkn.app' })
  await vi.dynamicImportSettled()
  await says('')
  expect(broker.connect).not.toHaveBeenCalled()
  expect(scan).not.toHaveBeenCalled()
})

test('a refused recording adds nothing', async () => {
  listen.mockRejectedValue(new DOMException('Cancelled', 'AbortError'))
  press('Listen')
  await vi.waitFor(() => expect(button(host, 'Listen')).toBeDefined())
  expect(broker.install).not.toHaveBeenCalled()
  expect(broker.connect).not.toHaveBeenCalled()
})

test('a recording that ends after Cancel neither starts a search nor stops the next one', async () => {
  const [first, second] = [Promise.withResolvers<ArrayBuffer>(), Promise.withResolvers<ArrayBuffer>()]
  listen.mockImplementationOnce((signal, started) => {
    started(signal)
    return first.promise
  }).mockImplementationOnce((signal, started) => {
    started(signal)
    return second.promise
  })
  press('Listen')
  press('Cancel')
  expect(listen.mock.calls[0]![0].aborted).toBe(true)
  press('Listen')
  first.resolve(bytes)
  await vi.dynamicImportSettled()
  await says('Listening…')
  second.resolve(bytes)
  await says('SongArtistShazam')
  expect(decode).toHaveBeenCalledOnce()
})
