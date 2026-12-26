import { onChange } from '@fkn/lib/account'
import { getBackgroundRun, readExtensionHandshake, requestBackgroundRun, stopBackgroundRun } from '@fkn/lib/extension'

import { isSiteHost, site } from '../../site'
import { disableWebsiteAlerts, EPISODE_ALERTS_KEY, notificationWorker, websiteAlertsOn } from './website-alerts'

export type Offer = {
  request: () => void
  busy: boolean
  website?: boolean
  stop?: () => void
  background?: boolean
  failed?: boolean
}

export const supportsEpisodeChecks = () => {
  if (globalThis.location?.protocol !== 'https:' || location.port || !isSiteHost(location.hostname) || site === 'movie'
    || !navigator.locks || !navigator.serviceWorker || typeof Notification === 'undefined') return false
  const handshake = readExtensionHandshake()
  return handshake.status === 'ok' && !!handshake.operations?.includes('backgroundRun')
}

/** Notification permission belongs to the site. The background grant belongs to the extension.
 * Neither one alone means that the person chose episode alerts. */
export const watchWebsiteOffer = (setOffer: (offer?: Offer) => void, reason: string) => {
  let closed = false
  let busy = false
  let generation = 0
  let offer: Offer | undefined
  let subscription: Promise<(() => void) | undefined> | undefined

  const display = (next?: Offer) => {
    offer = next
    setOffer(next)
  }
  const refresh = async (failed = false) => {
    if (closed || busy) return
    const mine = ++generation
    if (!supportsEpisodeChecks()) return display()
    const enabled = websiteAlertsOn()
    if (enabled && Notification.permission !== 'granted') {
      disableWebsiteAlerts()
      void stopBackgroundRun().catch(() => {})
    }
    const active = enabled && Notification.permission === 'granted'
    if (active) subscription ??= onChange(({ switched }) => {
      if (switched && websiteAlertsOn()) stop()
    }).catch(() => undefined)
    if (Notification.permission === 'denied') return display()
    // A yes in Firefox can still be waiting for Allow in Firefox. The status, also
    // on return from the extension's Stop button, is the source of truth.
    const background = active && await getBackgroundRun().catch(() => false)
    if (!closed && mine === generation) display({
      website: true, busy: false, failed, background, request: active ? schedule : enable,
      stop: active ? stop : undefined,
    })
  }
  const press = (run: () => Promise<void>) => {
    if (closed || busy || !offer) return
    busy = true
    generation++
    display({ ...offer, busy: true, failed: false })
    const done = (failed: boolean) => { busy = false; void refresh(failed) }
    void run().then(() => done(false), () => done(true))
  }
  const enable = () => press(async () => {
    if (Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') return
    await notificationWorker()
    if (!closed) localStorage.setItem(EPISODE_ALERTS_KEY, 'on')
  })
  const schedule = () => press(async () => {
    if (!websiteAlertsOn() || Notification.permission !== 'granted') return
    const answer = await requestBackgroundRun({ reason })
    if (!websiteAlertsOn() && answer === 'granted') await stopBackgroundRun()
    if (answer !== 'granted' && answer !== 'denied') throw Error('Background check unavailable')
  })
  const stop = () => {
    if (closed) return
    disableWebsiteAlerts()
    void stopBackgroundRun().then(recheck, recheck)
    recheck()
  }
  const recheck = () => { void refresh() }
  const changed = (event: StorageEvent) => {
    if (!event.key || event.key === EPISODE_ALERTS_KEY) recheck()
  }
  recheck()
  window.addEventListener('load', recheck)
  window.addEventListener('focus', recheck)
  window.addEventListener('storage', changed)
  document.addEventListener('visibilitychange', recheck)
  return () => {
    closed = true
    window.removeEventListener('load', recheck)
    window.removeEventListener('focus', recheck)
    window.removeEventListener('storage', changed)
    document.removeEventListener('visibilitychange', recheck)
    void subscription?.then(unsubscribe => unsubscribe?.())
  }
}
