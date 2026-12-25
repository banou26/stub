import type { NotificationState } from '@fkn/lib/contract'
import type { ComponentChildren } from 'preact'

import { css } from '@emotion/react'
import { notifications } from '@fkn/lib'
import { onChange } from '@fkn/lib/account'
import { Bell } from 'lucide-react'
import { createContext } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { episodeAlerts, EPISODE_CATEGORY, followsSeries } from './episode-alerts'
import { useListedStore } from './listed-store'
import RowTitle from './row-title'

type Offer = { request: () => void, busy: boolean }
export const EpisodeOffer = createContext<Offer | undefined>(undefined)

// The same subscriptions are shared with Home. Keep them alive across route changes
// only after permission, including while this document is in the background.
const Schedule = ({ alerts }: { alerts: ReturnType<typeof episodeAlerts> }) => {
  const { rows, stored, listsReady, asks, error, now } = useListedStore(false, followsSeries)
  useEffect(() => {
    if (!error && listsReady) void alerts.update(rows, stored, now)
  }, [alerts, rows, stored, listsReady, error, now])
  return <>{asks}</>
}

export const EpisodeNotifications = ({ children }: { children: ComponentChildren }) => {
  const intl = useIntl()
  const [offer, setOffer] = useState<Offer>()
  const [active, setActive] = useState(false)
  const alerts = useMemo(() => episodeAlerts(
    notice => notifications.notify(notice),
    number => intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number }),
    () => setActive(false),
  ), [intl])

  useEffect(() => {
    // Only an app tab inside FKN has a broker for notifications.
    if (window.parent === window) return
    let generation = 0
    let closed = false
    let asking = false
    const apply = (state: NotificationState) => {
      if (state !== 'on') alerts.clear()
      setActive(state === 'on')
      setOffer(state === 'ask' ? { request, busy: false } : undefined)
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
      generation++
      setOffer({ request, busy: true })
      // The broker must still see the original button press.
      const done = () => { asking = false; refresh() }
      void notifications.request().then(done, done)
    }
    const changed = onChange(({ switched }) => {
      if (closed) return
      if (switched) apply('unsupported')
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
  }, [alerts])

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
    padding: 0.6rem 1.4rem;
    font: inherit;
    font-weight: 600;
    font-size: 1.5rem;
    color: #fff;
    background: #222;
    border: 1px solid #777;
    border-radius: 0.8rem;
    cursor: pointer;
  }
  button:enabled:hover { background: #333; }
  button:disabled { cursor: wait; }
  button:focus-visible { outline: 2px solid #fff; outline-offset: 3px; }
`

/** A viewer caught up on every show can still opt in before the next episode airs. */
export const EpisodeHeading = ({ offer, children }: { offer?: Offer, children?: ComponentChildren }) => {
  const intl = useIntl()
  if (!offer) return <>{children}</>
  return (
    <div css={heading}>
      {children ?? <RowTitle title={intl.formatMessage({ id: 'New episodes', defaultMessage: 'New episodes' })}/>}
      <button type="button" disabled={offer.busy} onClick={offer.request}>
        <Bell size={18} aria-hidden="true"/>
        {intl.formatMessage({ id: 'Notify me', defaultMessage: 'Notify me' })}
      </button>
    </div>
  )
}
