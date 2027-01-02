import type { NotificationState } from '@fkn/lib/contract'
import type { ComponentChildren } from 'preact'

import { css } from '@emotion/react'
import { notifications } from '@fkn/lib'
import { onChange } from '@fkn/lib/account'
import { Bell } from 'lucide-react'
import { createContext } from 'preact'
import { useContext, useEffect, useMemo, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { isSiteHost, siteOf } from '../../site'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { joinedPath } from '../../tracking/account-link'
import { trackerCloud } from '../../tracking/fkn-cloud-live'
import { episodeAlerts, EPISODE_CATEGORY, followsSeries } from './episode-alerts'
import { listedIn } from './continue-watching'
import { watchWebsiteOffer, type Offer } from './episode-permissions'
import { phoneAlerts, phoneSeries } from './phone-alerts'
import { listsComplete } from './sequels'
import { websiteAlerts } from './website-alerts'
import { useListedStore } from './listed-store'
import RowTitle from './row-title'

export const EpisodeOffer = createContext<Offer | undefined>(undefined)

// A replayed list and the worker may still agree on the previous account after the page switches.
const phoneDevice = async (signal: AbortSignal) => {
  const { trackingDevice } = await import('../../worker')
  const state = await trackerCloud.availability()
  if (signal.aborted) return
  if (state === 'disconnected') {
    const device = await trackingDevice({ deviceOnly: true })
    return !signal.aborted && await trackerCloud.availability() === 'disconnected' ? device : undefined
  }
  if (state !== 'connected') return
  const device = await trackingDevice({ accountOnly: true })
  if (signal.aborted || !await trackerCloud.unlocked() || signal.aborted) return
  const files = await trackerCloud.list()
  if ('ok' in files && files.ok.some(file => file.path === joinedPath(device))) return device
}

// The same subscriptions are shared with Home. Keep them alive across route changes
// only after permission, including while this document is in the background.
const Schedule = ({ alerts }: { alerts: ReturnType<typeof episodeAlerts | typeof websiteAlerts | typeof phoneAlerts> }) => {
  const { rows, stored, listsReady, asks, error, now, asking, lists } = useListedStore(false, 'cancel' in alerts ? phoneSeries : followsSeries)
  useEffect(() => {
    if (error || !listsReady) return
    const matching = window.parent === window ? rows.filter(row => listedIn(row, stored[row.uri], null)) : rows
    const partial = asking || lists?.some(list => list.state === 'ERROR' || list.state === 'PAUSED')
    if ('cancel' in alerts) {
      if (partial || !lists) return
      const device = lists.find(list => list.tracker.id === 'stub')?.stubDevice
      if (!device) return
      const update = () => {
        const disabled = readDisabledSources()
        if (!listsComplete(lists, disabled)) return alerts.cancel()
        void alerts.update(matching, stored, device, disabled)
      }
      update()
      const unsubscribe = watchDisabledSources(update)
      return () => { alerts.cancel(); unsubscribe() }
    }
    void alerts.update(matching, stored, now, partial)
  }, [alerts, rows, stored, listsReady, error, now, asking, lists])
  return <>{asks}</>
}

export const EpisodeNotifications = ({ children }: { children: ComponentChildren }) => {
  const intl = useIntl()
  const [offer, setOffer] = useState<Offer>()
  const [active, setActive] = useState(false)
  const phone = window.parent === window && typeof Notification === 'undefined'
    && globalThis.location?.protocol === 'https:' && !location.port && location.hostname.endsWith('.fkn.app')
    && isSiteHost(location.hostname) && siteOf(location.hostname) !== 'movie'
  const alerts = useMemo(() => {
    const format = (number: number) => intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number })
    if (phone) return phoneAlerts({
      schedule: notifications.schedule, format, stop: () => setActive(false),
      currentDevice: phoneDevice,
    })
    return window.parent === window
      ? websiteAlerts(format, async () => Notification.permission === 'granted')
      : episodeAlerts(notice => notifications.notify(notice), format, () => setActive(false))
  }, [intl, phone])

  useEffect(() => {
    if (window.parent === window && !phone) {
      const stop = watchWebsiteOffer(next => {
        if (!next?.stop) alerts.clear()
        setActive(!!next?.stop)
        setOffer(next)
      }, intl.formatMessage({ id: 'New episodes', defaultMessage: 'New episodes' }))
      return () => { alerts.clear(); stop() }
    }
    let generation = 0
    let closed = false
    let asking = false
    const apply = (state: NotificationState) => {
      if (state !== 'on') alerts.clear()
      setActive(state === 'on')
      setOffer(state === 'ask' ? { request, busy: false, website: phone } : undefined)
    }
    const refresh = () => {
      if (closed || asking) return
      const mine = ++generation
      void notifications.allowed(EPISODE_CATEGORY).then(state => {
        if (generation === mine) apply(state)
      }, () => { if (generation === mine) apply('unsupported') })
    }
    const request = () => {
      if (asking || closed) return
      asking = true
      const mine = ++generation
      setOffer({ request, busy: true, website: phone })
      // The broker must still see the original button press.
      const done = () => {
        if (mine !== generation) return
        asking = false
        refresh()
      }
      void notifications.request().then(done, done)
    }
    const changed = onChange(({ switched }) => {
      if (closed) return
      if (switched) {
        asking = false
        apply('unsupported')
      }
      refresh()
    }).catch(() => undefined)
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      closed = true
      generation++
      alerts.clear()
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
      void changed.then(stop => stop?.())
    }
  }, [alerts, intl, phone])

  return (
    <EpisodeOffer.Provider value={offer}>
      {children}
      {active && <Schedule alerts={alerts}/>}
    </EpisodeOffer.Provider>
  )
}

const heading = css`
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem 1.6rem;
  margin-inline: var(--card-gutter);
  h2.title { margin-inline-start: 0; min-width: 0; overflow-wrap: anywhere; }
  button {
    display: inline-flex;
    align-items: center;
    gap: 0.8rem;
    min-height: 4.4rem;
    max-width: 100%;
    overflow-wrap: anywhere;
    svg { flex-shrink: 0; }
    padding: 0.6rem 1.4rem;
    font: inherit;
    font-weight: 600;
    font-size: 1.5rem;
    color: var(--stub-text, #fff);
    background: var(--stub-control, #222);
    border: 1px solid var(--stub-edge, #777);
    border-radius: 0.8rem;
    cursor: pointer;
  }
  [role="alert"] { font-size: 1.4rem; color: var(--stub-accent, #ffbc85); }
  button:enabled:hover { background: var(--stub-hover, #333); }
  button:disabled { cursor: wait; }
  button:focus-visible { outline: 2px solid var(--stub-text, #fff); outline-offset: 3px; }
`

/** A viewer caught up on every show can still opt in before the next episode airs. */
export const EpisodeHeading = ({ offer, children }: { offer?: Offer, children?: ComponentChildren }) => {
  const intl = useIntl()
  if (!offer) return <>{children}</>
  return (
    <div css={heading}>
      {children ?? <RowTitle title={intl.formatMessage({ id: 'New episodes', defaultMessage: 'New episodes' })}/>}
      <Actions offer={offer}/>
    </div>
  )
}

const Actions = ({ offer }: { offer: Offer }) => {
  const intl = useIntl()
  return (
    <>
      {!offer.background && (
        <button type="button" disabled={offer.busy} onClick={offer.request}>
          <Bell size={18} aria-hidden="true"/>
          {offer.stop
            ? intl.formatMessage({ id: 'Notify when Stub is closed', defaultMessage: 'Notify when Stub is closed' })
            : intl.formatMessage({ id: 'Notify me', defaultMessage: 'Notify me' })}
        </button>
      )}
      {offer.stop && (
        <button type="button" disabled={offer.busy} onClick={offer.stop}>
          {intl.formatMessage({ id: 'Stop notifications', defaultMessage: 'Stop notifications' })}
        </button>
      )}
      {offer.failed && <span role="alert">{intl.formatMessage({ id: 'Could not change notifications. Try again.', defaultMessage: 'Could not change notifications. Try again.' })}</span>}
    </>
  )
}

/** Keep Stop available even after the last show leaves Continue watching. */
export const EpisodeSettings = () => {
  const offer = useContext(EpisodeOffer)
  const intl = useIntl()
  return offer?.website ? (
    <div className="row" data-setting="notifications">
      <h3>{intl.formatMessage({ id: 'New episodes', defaultMessage: 'New episodes' })}</h3>
      <div className="actions"><Actions offer={offer}/></div>
    </div>
  ) : null
}
