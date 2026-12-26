import type { Fetch } from '../../../../src/sources/streaming/types'
import { getEventListeners } from 'node:events'
import { afterEach, expect, test, vi } from 'vite-plus/test'

import { resolveVideo } from '../../../../src/sources/streaming/resolve'

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

test.each(['deadline', 'unmount'])('the provider recheck stops on %s', async reason => {
  vi.stubGlobal('navigator', { vendor: 'Apple Computer, Inc.' })
  const deadline = new AbortController()
  const unmount = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal)
  const fetch = vi.fn<Fetch>(async () => Response.json({ data: { node: null } }))
  await resolveVideo('plex', 'plex:244584.tm244584', 'https://watch.plex.tv/movie/anthropoid-2016', fetch, unmount.signal)
  expect(fetch).toHaveBeenCalledOnce()
  const signal = fetch.mock.calls[0]![1]?.signal
  expect(signal?.aborted).toBe(false)
  // WebKit can collect a joined signal without a listener once fetch returns the response.
  expect(getEventListeners(signal!, 'abort').length).toBeGreaterThan(0)
  if (reason === 'deadline') deadline.abort()
  else unmount.abort()
  expect(signal?.aborted).toBe(true)
})

test('leaving during the first metadata request prevents the subsequent Commons lookup', async () => {
  const unmount = new AbortController()
  const fetch = vi.fn<Fetch>(async () => {
    unmount.abort()
    return Response.json({ claims: { P10: [{
      rank: 'normal', mainsnak: { datavalue: { value: 'Example.webm' } }, qualifiers: { P3831: [{ datavalue: { value: { id: 'Q89347362' } } }] },
    }] } })
  })
  await expect(resolveVideo('wikicommons', 'wikicommons:tt1254207.40108642', 'https://commons.wikimedia.org/wiki/File:Example.webm', fetch, unmount.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetch).toHaveBeenCalledOnce()
  expect(fetch.mock.calls[0]![1]?.signal).toBe(unmount.signal)
})
