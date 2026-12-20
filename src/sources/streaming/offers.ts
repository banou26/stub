import type { Fetch } from './types'
import type { Service } from './services'

import { destination, originOf, services } from './services'

type Offer = {
  monetizationType: string
  package: { shortName: string }
  deeplinkURL?: string | null
  standardWebURL?: string | null
}
type Episode = {
  id?: string
  objectId: number
  content: { episodeNumber: number, seasonNumber: number, title?: string, isReleased?: boolean }
  offers?: Offer[]
}
type Node = {
  id: string
  objectId: number
  show?: { objectId: number }
  content: { title?: string, seasonNumber?: number }
  episodes?: Episode[]
  offers?: Offer[]
}
type Selection = { key: string, number: number, season?: number, title: string, url: string }

const offer = `offers(country: $country, platform: WEB, filter: { monetizationTypes: [ADS, FREE], bestOnly: true }) {
  monetizationType package { shortName } standardWebURL deeplinkURL(platform: WEB)
}`
const query = `query StreamOffers($nodeId: ID!, $country: Country!) {
  node(id: $nodeId) {
    id
    ... on Movie {
      objectId content(country: $country, language: en) { title }
      ${offer}
    }
    ... on Season {
      objectId show { objectId } content(country: $country, language: en) { seasonNumber }
      episodes(limit: 100) {
        id objectId content(country: $country, language: en) { episodeNumber seasonNumber title isReleased }
        ${offer}
      }
    }
  }
}`

const single = (service: Service, offers: Offer[], position?: { season: number, number: number }) => {
  const matches = new Set<string>()
  for (const row of offers) {
    if (row?.package?.shortName !== service.code || !['FREE', 'ADS'].includes(row.monetizationType)) continue
    const link = destination(service, row.deeplinkURL, !position, position) ?? destination(service, row.standardWebURL, !position, position)
    if (link) matches.add(link)
  }
  if (matches.size === 1) return [...matches][0]
}

// A generic show URL reused for several episodes cannot identify what to play.
const select = (service: Service, node: Node): Selection[] => {
  if (node.id.startsWith('tm')) {
    const url = single(service, node.offers ?? [])
    return url ? [{ key: node.id, number: 1, title: node.content.title || service.name, url }] : []
  }
  const season = node.content.seasonNumber
  if (!season || !Number.isSafeInteger(season) || season < 1) return []
  const entries: Selection[] = []
  const paths = new Set<string>()
  const numbers = new Set<number>()
  const keys = new Set<string>()
  const repeated = new Set<string | number>()
  for (const episode of node.episodes ?? []) {
    const number = episode.content?.episodeNumber
    if (episode.content?.isReleased === false || episode.content?.seasonNumber !== season || !Number.isSafeInteger(number) || number < 1 ||
        !episode.id || !/^tse[1-9]\d*$/.test(episode.id) || episode.id !== 'tse' + episode.objectId) continue
    const url = single(service, episode.offers ?? [], { season, number })
    if (!url) continue
    if (keys.has(episode.id)) repeated.add(episode.id)
    keys.add(episode.id)
    if (paths.has(url)) repeated.add(url)
    if (numbers.has(number)) repeated.add(number)
    paths.add(url)
    numbers.add(number)
    entries.push({ key: episode.id, number, season, title: episode.content.title || service.name, url })
  }
  return entries.filter(entry => !repeated.has(entry.key) && !repeated.has(entry.url) && !repeated.has(entry.number))
}

/** Reuse the viewer's own JustWatch response. A show or a second region never supplies a player. */
export const regionalReleases = (id: string, node: Node) => {
  if (id !== (node.show ? node.show.objectId + '-' + node.objectId : String(node.objectId)) ||
      node.id !== (node.show ? 'tss' : 'tm') + node.objectId) return []
  return services.flatMap(service => select(service, node).map(edition => ({
    origin: originOf(service), id: id + '.' + edition.key, url: edition.url,
    seasonNumber: edition.season, episodeNumber: edition.number,
  })))
}

/** Recheck the free offer against its own region and episode at play time, including after a reload. */
export const resolveOffer = async (service: Service, release: string, url: string, country: string, fetch: Fetch) => {
  const match = /^([1-9]\d{0,8})(?:-([1-9]\d{0,8}))?\.(tm\d+|tse\d+)$/.exec(release)
  if (!match || !/^[A-Z]{2}$/.test(country)) return
  const nodeId = match[2] ? 'tss' + match[2] : 'tm' + match[1]
  if (match[2] ? !match[3]!.startsWith('tse') : match[3] !== nodeId) return
  const response = await fetch('https://apis.justwatch.com/graphql', {
    method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
    headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ query, variables: { country, nodeId } }),
  })
  if (!response.ok) return
  const { data, errors } = await response.json() as { data?: { node?: Node }, errors?: unknown[] }
  const node = data?.node
  if (errors?.length || !node?.content || node.id !== nodeId || node.objectId !== Number(match[2] ?? match[1]) ||
      (match[2] && node.show?.objectId !== Number(match[1]))) return
  return select(service, node).find(item => item.key === match[3] && item.url === url)
}
