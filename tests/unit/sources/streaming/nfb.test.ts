import { expect, test, vi } from 'vite-plus/test'

import { publicMovie } from '../../../../src/sources/streaming/extractor'
import { resolveVideo } from '../../../../src/sources/streaming/resolve'
import { playerUrl } from '../../../../src/sources/playable'

const claim = (slug: string, id: string) => ({
  rank: 'normal', mainsnak: { datavalue: { value: slug } },
  qualifiers: { P407: [{ datavalue: { value: { id } } }] },
})

const en = 'https://www.nfb.ca/film/neighbours_voisins/'
const fr = 'https://www.onf.ca/film/voisins-neighbours/'
const film = (url: string) => `
  <script type="application/ld+json">${JSON.stringify({
    '@type': ['Movie', 'VideoObject'], url, embedUrl: url + 'embed/player/', name: url === en ? 'Neighbours' : 'Voisins',
  })}</script>
  <nfb-work-page-title is-unavailable="false"></nfb-work-page-title>
  <nfb-work-page-header-watch-button slug="${url.split('/')[4]}" data-cy="watch-film"></nfb-work-page-header-watch-button>`

const fixture = (change: (body: string) => string = body => body) => {
  const direct = vi.fn(async () => Response.json({ claims: { P4606: [
    claim('neighbours_voisins', 'Q1860'), claim('voisins-neighbours', 'Q150'),
  ] } }))
  const relay = vi.fn(async (url: string) => new Response(change(film(url))))
  const api = (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    return new URL(url).hostname === 'www.wikidata.org' ? direct() : relay(url)
  }
  return { api, direct, relay }
}

const releaseIds = async (fetch: ReturnType<typeof fixture>['api'], uri: string, { language = 'en' } = {}) =>
  (await publicMovie('nfb', uri, { language, fetch }))?.episodes?.map(episode => episode.id)
const play = (api: ReturnType<typeof fixture>['api'], id: string) => resolveVideo('nfb', id, en + 'embed/player/', api)

test('the publisher embed follows the viewer language and preserves the edition in the mounted frame', async () => {
  const { api, relay } = fixture()
  expect(await releaseIds(api, 'omdb:tt0044958', { language: 'fr-CA' })).toEqual(['tt0044958.fr.voisins-neighbours'])
  expect(relay).toHaveBeenCalledWith(fr)
  expect(await releaseIds(api, 'tmdb:movie-51406')).toEqual(['tt0044958.en.neighbours_voisins'])
  expect(relay).toHaveBeenCalledWith(en)
  const uri = 'nfb:tt0044958.fr.voisins-neighbours'
  expect(playerUrl('nfb', en + 'embed/player/')).toBe(true)
  expect(playerUrl('nfb', en)).toBe(false)
  expect(await play(api, uri)).toBeUndefined()
  expect(await resolveVideo('nfb', uri, fr + 'embed/player/', api)).toMatchObject({ title: 'Voisins', url: fr + 'embed/player/' })
})

test('without an exact, available full-film embed neither a card nor a player is offered', async () => {
  for (const [from, to] of [
    ['is-unavailable="false"', 'is-unavailable="true"'], ['watch-film', 'watch-trailer'],
    ['embed/player/', 'embed/trailer/'], ['"Movie"', '"TVSeries"'], ['"embedUrl":"https://', '"embedUrl":"https://outside.invalid/'],
  ] as const) {
    const { api } = fixture(body => body.replace(from, to))
    expect(await releaseIds(api, 'imdb:tt0044958')).toBeUndefined()
    expect(await play(api, 'nfb:tt0044958.en.neighbours_voisins')).toBeUndefined()
  }
})

test('malformed provider ids and stale selections cannot navigate to arbitrary addresses', async () => {
  const { api, relay, direct } = fixture()
  direct.mockImplementation(async () => Response.json({ claims: { P4606: [claim('../elsewhere', 'Q1860')] } }))
  expect(await releaseIds(api, 'omdb:tt0044958')).toBeUndefined()
  expect(await play(api, 'nfb:tt0044958.en.neighbours_voisins')).toBeUndefined()
  expect(await play(api, 'nfb:tt0044958.en.neighbours_voisins/other')).toBeUndefined()
  expect(relay).not.toHaveBeenCalled()
})
