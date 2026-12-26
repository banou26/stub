import type { Fetch } from './types'

import { AbortSignal } from '@banou/ponyfill/abort-signal'

import { fetch as relay } from '../../utils/fetch'
import { withDirectFetch } from '../../worker/direct-fetch'
import { region } from '../justwatch/region'
import { resolveOffer } from './offers'
import { regionalServices, streamingUrl } from './services'

type Video = { url: string, title: string, attribution?: string, creditUrl?: string }

/** A copied player address cannot substitute a different site, title or release. The caller's signal
 * cancels the whole lookup, including any metadata request that follows the initial match. */
export const resolveVideo = async (
  origin: string,
  sourceUri: string,
  url: string,
  fetch: Fetch = withDirectFetch(relay, globalThis.fetch),
  signal?: AbortSignal,
): Promise<Video | undefined> => {
  const address = URL.parse(url)
  if (!address || !streamingUrl(origin, address) || !sourceUri.startsWith(origin + ':')) return
  const request: Fetch = signal ? (input, init) => {
    signal.throwIfAborted()
    return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal })
  } : fetch
  const id = sourceUri.slice(origin.length + 1)
  const service = regionalServices.get(origin)
  if (service) return resolveOffer(service, id, url, region(), request)
  const parts = /^(tt\d{7,10})\.(\d+|(?:fr|en)\.[a-zA-Z0-9_-]+)$/.exec(id)
  if (!parts) return
  const { matchFilm, filmEdition } = await import('./commons')
  const film = matchFilm([{ origin, id: parts[1]! }])
  if (!film) return
  const edition = await filmEdition(origin, film, request, parts[2]?.startsWith('fr.') ? 'fr' : 'en', parts[2])
  if (edition && ('attribution' in edition ? edition.creditUrl : edition.url) === url) return edition
}
