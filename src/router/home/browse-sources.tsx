import type { DetailsMedia } from './media-details'

import { isExtensionExposed } from '@fkn/lib'
import { useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { pluginAccounts } from '../../plugin-accounts'
import { addPlugins } from '../../plugins'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { canPlay, PLAYABLE_ORIGINS, sourceAccess } from '../../sources/playable'
import { siteStatuses } from '../../tracking/site-status'
import { useNow } from '../../utils/use-now'
import { usePluginStatuses } from '../../utils/use-plugin-statuses'
import { useSetting } from '../../utils/use-setting'
import { foundSignedIn, missingPlan } from '../settings/accounts'
import { unreleasedOf } from './episodes'
import { isUpcoming } from './movie'

const signedIn = () => [...PLAYABLE_ORIGINS].filter(origin =>
  sourceAccess(origin, 'none') === 'none' || (foundSignedIn(origin, siteStatuses) && !missingPlan(origin, siteStatuses)))
const watchSignIns = (changed: () => void) => {
  const stops = (['crunchyroll', 'prime'] as const).map(site => siteStatuses.watch(site, changed))
  return () => { for (const stop of stops) stop() }
}

/** Offer the watch page's source picker in a settled video preview without a known playable release.
 * Opening a preview reads remembered sign-ins and the worker's player registry, never a site's account. */
export const BrowseSources = ({ media }: { media: DetailsMedia }) => {
  const intl = useIntl()
  const now = new Date(useNow())
  const plugins = usePluginStatuses()
  const accounts = useSetting(signedIn, watchSignIns)
  const disabled = useSetting(readDisabledSources, watchDisabledSources)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const upcoming = unreleasedOf(media, now)
  const released = media.episodes.filter((_, index) => !upcoming[index])
  const handles = released.flatMap(episode => episode.handles.filter(handle => handle.relation === 'SAME_AS'))
  const backend = isExtensionExposed() ? 'extension' : 'cloud'
  const plays = handles.some(({ node }) => accounts.includes(node.origin) && canPlay(node.origin, node.url, backend))
  const pluginPlays = plugins.flatMap(plugin => plugin.state === 'connected' ? plugin.sources ?? [] : [])
    .some(({ origin, access, hasPlayer }) => hasPlayer && !disabled.includes(origin)
      && pluginAccounts.free(origin, access ?? 'none') && handles.some(({ node }) => node.origin === origin))

  if (media.status === 'NOT_YET_RELEASED' || (media.episodes.length ? !released.length : isUpcoming(media.startDate, now))) return null
  if (plays || pluginPlays) return null

  const browse = async () => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try { await addPlugins() }
    catch { setFailed(true) }
    finally { setBusy(false) }
  }

  return (
    <>
      <button type="button" className="browse" onClick={() => void browse()} disabled={busy} aria-busy={busy}>
        {intl.formatMessage({ id: 'Browse sources', defaultMessage: 'Browse sources' })}
      </button>
      {failed && <span role="status">{intl.formatMessage({ id: 'Could not complete action.', defaultMessage: 'Could not complete action.' })}</span>}
    </>
  )
}
