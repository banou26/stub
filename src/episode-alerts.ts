import { onChange } from '@fkn/lib/account'
import { getBackgroundRun } from '@fkn/lib/extension'

import { supportsEpisodeChecks } from './router/home/episode-permissions'
import { EPISODE_ALERTS_KEY, websiteAlerts, websiteAlertsOn } from './router/home/website-alerts'

const run = async () => {
  if (location.hash !== '#fkn-background=1h' || !websiteAlertsOn() || !supportsEpisodeChecks() || !await getBackgroundRun()) return
  const controller = new AbortController()
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(105_000)])
  const changed = (event: StorageEvent) => {
    if (!event.key || event.key === EPISODE_ALERTS_KEY) controller.abort()
  }
  const unsubscribe = await onChange(change => { if (change.switched) controller.abort() })
  window.addEventListener('storage', changed)
  try {
    if (!websiteAlertsOn()) return
    const [{ default: client }, { prepareEpisodeCheck }, { trackerCheck }, { startLanguage }, { checkEpisodes }] = await Promise.all([
      import('./urql'), import('./tracking/site-sessions'), import('./worker'), import('./i18n'), import('./router/home/background-episodes'),
    ])
    const [intl] = await Promise.all([startLanguage(), prepareEpisodeCheck(), trackerCheck()])
    signal.throwIfAborted()
    const alerts = websiteAlerts(
      number => intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number }),
      async () => await getBackgroundRun() && !signal.aborted,
    )
    signal.addEventListener('abort', alerts.clear, { once: true })
    await checkEpisodes(client, alerts, signal)
  } finally {
    unsubscribe()
    window.removeEventListener('storage', changed)
  }
}

// The next scheduled run retries an unavailable account, catalogue or connection.
void run().catch(() => {})
