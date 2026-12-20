/**
 * Which origins and urls stub can play itself, answered without loading a player.
 *
 * THIS FILE EXISTS TO BE CHEAP TO IMPORT. The question "can this origin be played" is asked on the
 * home page, in the media modal and on the watch page, all of which only ever want a boolean: a play
 * button is drawn or it is not. Asking it through `./players` answered the same boolean and dragged
 * in the two player components, and behind them `@banou/media-player`, videojs, mux and libav.
 *
 * Measured 2026-09-14: that was **353 kB of JavaScript parsed on every page load**, including a
 * listing page that cannot play anything, because `router/home/media-modal.tsx` imported `getPlayer`
 * to write `Boolean(getPlayer(origin.id) && handle?.url)`. The only place that RENDERS a player is
 * `src/embed.tsx`, which is its own vite entry loaded in an iframe, so none of that weight belongs in
 * the main bundle at all.
 *
 * So it imports only small modules that import no player themselves: the sources turned off, and
 * Prime Video's site rules with the country and its zone table (3.5 kB gzipped).
 *
 * KEEP IT IN STEP WITH `./players`. The two lists are separate on purpose, since the whole point is
 * that this one imports no player, and separate lists drift. `tests/unit/sources/playable.test.ts`
 * compares them and fails if a player is added to one and not the other.
 */
import type { SourceAccess } from '../plugin-api'
import type { FknBackend } from '../utils/fkn-backend'

import { isViewersPrime, PRIME_DOMAINS, primePlaysOnCloud, primeSiteOf } from './amazon/session'
import { regionalServices, STREAMING_ORIGINS, streamingUrl } from './streaming/services'
import { readDisabledSources } from './disabled-sources'

export const PLAYABLE_ORIGINS: ReadonlySet<string> = new Set(['cr', 'nf', 'amazon', ...STREAMING_ORIGINS])

/**
 * What each streaming site stub knows by itself asks of its viewer. Playable and availability-only
 * services use the same labels: a card that reads nothing beside one that reads Premium says "free". The four
 * that play with no account read nothing, and hoopla wants its library card.
 */
const SITE_ACCESS: Readonly<Record<string, SourceAccess>> = {
  cr: 'paid', nf: 'paid', amazon: 'paid', disney: 'paid', appletv: 'paid', hulu: 'paid', hbo: 'paid', peacock: 'paid',
  paramount: 'paid', fubo: 'paid', hidive: 'paid', starz: 'paid', amcplus: 'paid', philo: 'paid',
  hoopla: 'account',
  tubi: 'none', roku: 'none', pluto: 'none', plex: 'none',
}

/** What playing an origin's entries needs: what stub knows of its site, else what its added source declared. */
export const sourceAccess = (origin: string, declared: SourceAccess): SourceAccess =>
  STREAMING_ORIGINS.has(origin) ? regionalServices.get(origin)?.account ? 'account' : 'none' : SITE_ACCESS[origin] ?? declared

/** Origins whose player works only with the FKN browser extension: on the cloud the watch page asks for it instead of framing the player. */
export const EXTENSION_ONLY_ORIGINS: ReadonlySet<string> = new Set(['nf'])

// Only services that played a title on Desktop belong here. Login alone is insufficient.
const DESKTOP_PLAYBACK: ReadonlySet<string> = new Set()

/** What a playable offer requires, independent of the backend the viewer currently has. */
export const playbackRequirement = (origin: string, url?: string | null): 'extension' | 'either' | undefined => {
  if (!canPlay(origin, url, 'extension')) return undefined
  if (!EXTENSION_ONLY_ORIGINS.has(origin) && canPlay(origin, url, 'cloud')) return undefined
  return DESKTOP_PLAYBACK.has(origin) ? 'either' : 'extension'
}

/**
 * Only an episode or title on the named player's service can be handed to it. Both
 * a catalogue handle and the standalone player page can supply an address.
 */
export const playerUrl = (origin: string, url?: string | null): boolean => {
  const address = url && URL.parse(url)
  if (!address || address.protocol !== 'https:' || address.username || address.password || address.port) return false
  const { hostname, pathname, searchParams } = address
  switch (origin) {
    case 'cr':
      return /^(www\.)?crunchyroll\.com$/.test(hostname) && /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?watch\/[a-z\d_-]+(?:\/|$)/i.test(pathname)
    case 'nf':
      return /^(www\.)?netflix\.com$/.test(hostname) && /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?watch\/\d+\/?$/i.test(pathname)
    case 'amazon':
      return PRIME_DOMAINS.includes(hostname) && /^(amazon\.|primevideo\.)/.test(primeSiteOf(address.href) ?? '')
        && ((/^\/(watch|detail)\/?$/.test(pathname) && Boolean(searchParams.get('gti')))
          || /^\/(?:gp\/video\/)?detail\/[^/]+/.test(pathname))
    default:
      return streamingUrl(origin, address)
  }
}

/**
 * Whether stub's own player for this origin plays `url` on `backend`, and the viewer has not turned the
 * source off. A `backend` not known yet counts as the cloud. The cheap half of `getPlayer`. Read on every
 * call, so a source turned off in Settings loses its play button at once, even on data it answered before.
 */
export const canPlay = (origin: string, url: string | null | undefined, backend: FknBackend | undefined): boolean =>
  !!url && playerUrl(origin, url) && !readDisabledSources().includes(origin)
    && (origin !== 'amazon' || (isViewersPrime(url) && (backend === 'extension' || primePlaysOnCloud(primeSiteOf(url)))))
