// FIRST: ../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount } from '../components/dom'

import type { DetailsEpisode } from '../../../src/router/home/media-details'
import type { WatchSource } from '../../../src/components/source-selector'
import type { FknBackend } from '../../../src/utils/fkn-backend'

import { afterEach, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'

import { viewerIn } from '../sources/justwatch/viewer'

const fkn = vi.hoisted(() => ({ backend: 'cloud' as FknBackend }))
// as the worker answers: the origins asked for among the ones it knows, and no other
vi.mock('urql', () => ({
  useSubscription: ({ variables }: { variables: { input: { ids: string[] } } }) => [{
    data: { originPage: { nodes: ['extsrc', 'catalogue', 'amazon'].filter(id => variables.input.ids.includes(id)).map(id => ({ id, name: id, icon: null, color: null })) } },
    operation: { variables },
  }],
}))
vi.mock('../../../src/worker', () => ({}))
vi.mock('../../../src/plugins', () => ({
  pluginStatuses: () => [{ uri: 'npm:spec', state: 'connected', sources: [{ origin: 'extsrc', name: 'ExtSource', hasPlayer: true }, { origin: 'catalogue', name: 'Catalogue' }] }],
  onPluginsChange: () => () => {},
}))
vi.mock('../../../src/utils/fkn-backend', () => ({ detectBackend: async () => fkn.backend }))
// lucide-react is CommonJS and requires react under node; no behaviour here
vi.mock('lucide-react', () => ({ ChevronLeft: () => null, ChevronRight: () => null }))

const { useWatchSources } = await import('../../../src/router/home/media-details')

const release = (id: string) => ({ relation: 'SAME_AS', node: { uri: `extsrc:${id}`, origin: 'extsrc', url: `plugin-stream://${id}` } })
const episode = { uri: 'ag:(anilist:1-1,extsrc:b,extsrc:a)', handles: [release('b'), release('a')] } as unknown as DetailsEpisode

const hosts: HTMLElement[] = []
afterEach(() => { while (hosts.length) unmount(hosts.pop()!) })

test('a registered player with several releases links to its first release', () => {
  let sources: WatchSource[] = []
  const Probe = () => {
    sources = useWatchSources(episode, 'ag:(anilist:1)').sources
    return null
  }
  hosts.push(mount(<Probe/>))
  expect(sources.map(({ id, href }) => ({ id, href }))).toEqual([{ id: 'extsrc', href: '/watch/ag:(anilist:1)/ag:(anilist:1-1)/extsrc:b' }])
})

// A file on the viewer's own server is one row, and its address never leaves the source that plays it.
test('a registered player with one release and no address links to that release', () => {
  const file = { uri: 'ag:(anilist:1-1,extsrc:a)', handles: [{ relation: 'SAME_AS', node: { uri: 'extsrc:a', origin: 'extsrc', url: null } }] } as unknown as DetailsEpisode
  let answer: ReturnType<typeof useWatchSources> | undefined
  const Probe = () => {
    answer = useWatchSources(file, 'ag:(anilist:1)')
    return null
  }
  hosts.push(mount(<Probe/>))
  expect(answer?.sources.map(({ id, href, external, releases }) => ({ id, href, external, releases }))).toEqual([
    { id: 'extsrc', href: '/watch/ag:(anilist:1)/ag:(anilist:1-1)/extsrc:a', external: false, releases: undefined },
  ])
  expect(answer?.ids, 'the origins the links beside the sources leave out').toEqual(['extsrc'])
  expect(answer?.answered).toBe(true)
})

test('an added source with no player is no source with one row and no address', () => {
  const row = { uri: 'ag:(anilist:1-1,catalogue:a)', handles: [{ relation: 'SAME_AS', node: { uri: 'catalogue:a', origin: 'catalogue', url: null } }] } as unknown as DetailsEpisode
  let answer: ReturnType<typeof useWatchSources> | undefined
  const Probe = () => {
    answer = useWatchSources(row, 'ag:(anilist:1)')
    return null
  }
  hosts.push(mount(<Probe/>))
  expect(answer?.sources).toEqual([])
  expect(answer?.ids).toEqual([])
})

test('a Prime Video episode outside Japan links to the watch page with or without the extension', async () => {
  viewerIn('America/Toronto')
  const url = 'https://app.primevideo.com/watch?gti=amzn1.dv.gti.1'
  const prime = {
    uri: 'ag:(anilist:1-1,amazon:amzn1.dv.gti.1)',
    handles: [{ relation: 'SAME_AS', node: { uri: 'amazon:amzn1.dv.gti.1', origin: 'amazon', url } }],
  } as unknown as DetailsEpisode
  const hrefOn = async (backend: FknBackend) => {
    fkn.backend = backend
    let sources: WatchSource[] = []
    const Probe = () => {
      sources = useWatchSources(prime, 'ag:(anilist:1)').sources
      return null
    }
    hosts.push(mount(<Probe/>))
    await act(async () => {})
    return sources.map(({ id, href, external }) => ({ id, href, external }))
  }
  expect(await hrefOn('extension')).toEqual([{ id: 'amazon', href: `/watch/ag:(anilist:1)/${prime.uri}/amazon:amzn1.dv.gti.1`, external: false }])
  expect(await hrefOn('cloud')).toEqual([{ id: 'amazon', href: `/watch/ag:(anilist:1)/${prime.uri}/amazon:amzn1.dv.gti.1`, external: false }])
})
