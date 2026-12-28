import type { ComponentChildren, RefObject } from 'preact'
import type { IntlShape } from 'react-intl'
import type { WindowSignIn } from '../../sources/login-window'
import type { TrackerSite } from '../../tracking/site-sessions'
import type { SiteState, SiteStatus, StatusSite } from '../../tracking/site-status'

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { LoaderCircle } from 'lucide-react'
import { defineMessages, useIntl } from 'react-intl'

import { siteAsks } from '../../site'
import { statusSite } from '../../tracking/account-trackers'
import { ConfirmAction } from './confirm'
import { primePlaysOnCloud, primeSiteFor } from '../../sources/amazon/session'
import { viewerCountry } from '../../sources/country'
import { hasNativeWindow, type FknBackend } from '../../utils/fkn-backend'
import { useViewerCountry } from './country'

export type { TrackerSite }

/** A streaming site stub plays: its sign-in window, and its cookies in FKN's jar. */
export type StreamingAccount = {
  /** Opens the sign-in window, so it is called first thing in the click. */
  signIn: () => Promise<WindowSignIn>
  /** Removes the site's cookies from FKN's jar. Cloud only. */
  signOut: () => Promise<void>
}

/**
 * What the sources' accounts reach, handed in so the cards render and act the same over fakes.
 * `backend` is undefined until it is known whether the extension runs here, and no site offers an
 * action until then: what a sign out does depends on it.
 */
export type AccountsProps = {
  backend: FknBackend | undefined
  crunchyroll: StreamingAccount
  prime: StreamingAccount
  sites: {
    choosing?: () => boolean
    isConnected: (site: TrackerSite) => boolean
    requestLists?: (ids: readonly string[]) => void
    /** Whether Sign in uses an account window and Sign out affects this device alone. */
    usesAccount?: (site: TrackerSite) => boolean
    /** Settle the sign-in choice and check a restored viewer, if needed. */
    checkAccount?: (site: TrackerSite) => Promise<void> | undefined
    /** The account sign-in to offer in place of a local login, including for an existing local viewer. */
    syncSignIn?: (site: TrackerSite) => (() => Promise<WindowSignIn>) | undefined
    /** Keep an existing connection when only its website permission is missing. */
    retryPermission?: (site: TrackerSite) => (() => Promise<void>) | undefined
    watchPermission?: (site: TrackerSite, listener: () => void) => () => void
    /** A change of available actions alone must not invalidate a review or an import. */
    watchSignInChoice?: (site: TrackerSite, listener: () => void) => (() => void) | undefined
    watch: (site: TrackerSite, listener: () => void) => () => void
    /** Opens the sign-in window, so it is called first thing in the click. */
    signIn: (site: TrackerSite) => Promise<WindowSignIn>
    signOut: (site: TrackerSite, backend: FknBackend) => Promise<void>
  }
  /** Whether the viewer was signed in to each site when stub last learned it. */
  status: {
    read: (site: StatusSite) => SiteStatus | undefined
    watch: (site: StatusSite, listener: () => void) => () => void
    /**
     * Asks Crunchyroll again when what stub remembers of it is stale, and remembers the answer. Never
     * rejects. The trackers' sites are not asked here: their own paced reads keep what stub remembers.
     */
    refresh: (site: 'crunchyroll', backend: FknBackend) => void
  }
}

type Note = { text: string, error?: boolean }

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error)

const signInNote = (intl: IntlShape, name: string, outcome: WindowSignIn): Note => {
  switch (outcome) {
    case 'authed': return { text: intl.formatMessage({ id: 'Signed in to {name}.', defaultMessage: 'Signed in to {name}.' }, { name }) }
    case 'closed': return { text: intl.formatMessage({ id: 'The sign-in window closed.', defaultMessage: 'The sign-in window closed.' }) }
    case 'blocked': return { text: intl.formatMessage({ id: 'The browser blocked the sign-in window. Allow pop-ups for this page and try again.', defaultMessage: 'The browser blocked the sign-in window. Allow pop-ups for this page and try again.' }), error: true }
    case 'unsupported': return { text: intl.formatMessage({ id: 'The sign-in window failed', defaultMessage: 'The sign-in window failed' }), error: true }
  }
}

const STATE_LABEL = defineMessages<SiteState>({
  'signed-in': { id: 'Signed in', defaultMessage: 'Signed in' },
  'signed-out': { id: 'Signed out', defaultMessage: 'Signed out' },
})

const signOutLabels = (intl: IntlShape, name: string, deviceOnly = false) => ({
  label: intl.formatMessage({ id: 'Sign out', defaultMessage: 'Sign out' }),
  name: intl.formatMessage({ id: 'Sign out of {name}', defaultMessage: 'Sign out of {name}' }, { name }),
  confirmLabel: intl.formatMessage({ id: 'Yes, sign out', defaultMessage: 'Yes, sign out' }),
  busyLabel: intl.formatMessage({ id: 'Signing out...', defaultMessage: 'Signing out...' }),
  question: deviceOnly
    ? intl.formatMessage({ id: 'Sign out of {name} on this device?', defaultMessage: 'Sign out of {name} on this device?' }, { name })
    : intl.formatMessage({ id: 'Sign out of {name} in every fkn.app app?', defaultMessage: 'Sign out of {name} in every fkn.app app?' }, { name }),
})

const disconnectLabels = (intl: IntlShape, name: string) => ({
  label: intl.formatMessage({ id: 'Disconnect', defaultMessage: 'Disconnect' }),
  name: intl.formatMessage({ id: 'Disconnect {name}', defaultMessage: 'Disconnect {name}' }, { name }),
  confirmLabel: intl.formatMessage({ id: 'Yes, disconnect', defaultMessage: 'Yes, disconnect' }),
  busyLabel: intl.formatMessage({ id: 'Disconnecting...', defaultMessage: 'Disconnecting...' }),
  question: intl.formatMessage({ id: 'Disconnect {name} on this device?', defaultMessage: 'Disconnect {name} on this device?' }, { name }),
})

const openLabel = (intl: IntlShape, host: string) => intl.formatMessage({ id: 'Open {host}', defaultMessage: 'Open {host}' }, { host })
const signInLabel = (intl: IntlShape, busy: boolean) => busy
  ? intl.formatMessage({ id: 'Signing in...', defaultMessage: 'Signing in...' })
  : intl.formatMessage({ id: 'Sign in', defaultMessage: 'Sign in' })
const signedOutNote = (intl: IntlShape) => intl.formatMessage({ id: 'Signed out.', defaultMessage: 'Signed out.' })

/** The site's remembered state, read again whenever stub records a new one. */
const useSiteStatus = (status: AccountsProps['status'], site: StatusSite) => {
  const [, setRevision] = useState(0)
  useEffect(() => status.watch(site, () => setRevision(revision => revision + 1)), [status, site])
  return status.read(site)
}

/** Asks Crunchyroll again when its card shows and each time the page comes back into view, while `enabled`. */
const useRefresh = (status: AccountsProps['status'], backend: FknBackend | undefined, enabled: boolean) => {
  useEffect(() => {
    if (!backend || !enabled) return
    const refresh = () => { if (document.visibilityState !== 'hidden') status.refresh('crunchyroll', backend) }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [status, backend, enabled])
}

/** The card's heading, which a confirmed sign out gives the focus to, since it can take its button away. */
type Heading = RefObject<HTMLHeadingElement | null>

const Account = ({ id, state, on, children }: { id: string, state?: string, on?: boolean, children: ComponentChildren }) => (
  <div className="account" data-account={id}>
    {state ? <span className={`state${on ? ' on' : ''}`}>{state}</span> : undefined}
    {children}
  </div>
)

// always mounted, empty until there is a note: a status region inserted with its text is not announced by every screen reader
const NoteLine = ({ note }: { note: Note | undefined }) =>
  <p className={`note${note?.error ? ' error' : ''}`} role="status">{note?.text}</p>

/** Keeps a note from landing on a row that is gone. */
const useMounted = () => {
  const mounted = useRef(true)
  useEffect(() => () => { mounted.current = false }, [])
  return mounted
}

const STREAMING_SITES = ([
  { site: 'crunchyroll', origin: 'cr', name: 'Crunchyroll', hostFor: () => 'crunchyroll.com', signsInOnCloud: () => true, checked: true },
  { site: 'prime', origin: 'amazon', name: 'Prime Video', hostFor: primeSiteFor, signsInOnCloud: primePlaysOnCloud, checked: false },
] satisfies {
  site: 'crunchyroll' | 'prime', origin: string, name: string, hostFor: (country: string) => string, signsInOnCloud: (host: string) => boolean, checked: boolean,
}[]).filter(entry => siteAsks(entry.origin))

const canSignIn = (backend: FknBackend | undefined, onCloud: boolean) =>
  backend === 'extension' ? hasNativeWindow() : backend === 'cloud' && onCloud

/** Whether the source's card offers Sign in on this host and in this region. */
export const offersSignIn = (origin: string, backend: FknBackend | undefined, status: Pick<AccountsProps['status'], 'read'>): boolean => {
  const entry = STREAMING_SITES.find(each => each.origin === origin)
  return Boolean(entry && canSignIn(backend, entry.signsInOnCloud(entry.hostFor(viewerCountry()))) && status.read(entry.site)?.state !== 'signed-in')
}

/** Whether stub last found the viewer signed in to the source's site, on either backend. Never for a site stub does not check, such as Netflix. */
export const foundSignedIn = (origin: string, status: Pick<AccountsProps['status'], 'read'>): boolean => {
  const entry = STREAMING_SITES.find(each => each.origin === origin)
  return Boolean(entry && status.read(entry.site)?.state === 'signed-in')
}

/** A signed-in viewer may still need a plan. Unknown plans do not demote a source. */
export const missingPlan = (origin: string, status: Pick<AccountsProps['status'], 'read'>): boolean => {
  const entry = STREAMING_SITES.find(each => each.origin === origin)
  return Boolean(entry && status.read(entry.site)?.noPlan)
}

/** Whether the source's site is one whose sign-in stub learns, and stub has not found the viewer signed in to it on this browser since their last sign out in stub. */
export const neverSignedIn = (origin: string, status: Pick<AccountsProps['status'], 'read'>): boolean => {
  const entry = STREAMING_SITES.find(each => each.origin === origin)
  const remembered = entry && status.read(entry.site)
  return Boolean(entry) && remembered?.state !== 'signed-in' && !remembered?.signedInBefore
}

type StreamingProps = (typeof STREAMING_SITES)[number] & { account: StreamingAccount, heading: Heading, choosing?: boolean } & Pick<AccountsProps, 'backend' | 'status'>

const Streaming = ({ site, name, hostFor, signsInOnCloud, checked, account, heading, backend, status, choosing }: StreamingProps) => {
  const intl = useIntl()
  const host = hostFor(useViewerCountry())
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<Note>()
  const mounted = useMounted()
  const remembered = useSiteStatus(status, site)
  // the cloud only, where the check reuses the site's device id (with the extension each check is a new
  // device), and only once stub knows of the site, since the check asks FKN for a permission
  useRefresh(status, backend, checked && backend === 'cloud' && remembered !== undefined)

  const signIn = () => {
    const signingIn = account.signIn()
    setBusy(true)
    setNote(undefined)
    signingIn
      .then(outcome => { if (mounted.current) setNote(signInNote(intl, name, outcome)) })
      .catch(error => { if (mounted.current) setNote({ text: messageOf(error), error: true }) })
      .finally(() => { if (mounted.current) setBusy(false) })
  }

  const signOut = () => account.signOut().then(
    () => { if (mounted.current) setNote({ text: signedOutNote(intl) }) },
    error => {
      const text = intl.formatMessage({ id: 'Could not sign out of {name}: {error}. Try again.', defaultMessage: 'Could not sign out of {name}: {error}. Try again.' }, { name, error: messageOf(error) })
      if (mounted.current) setNote({ text, error: true })
    },
  )

  const opensWindow = canSignIn(backend, signsInOnCloud(host))
  const cloud = backend === 'cloud' && opensWindow
  // with nothing remembered it reads signed out: checking needs a permission, which Sign in asks for as it signs in
  const state = remembered?.state ?? (cloud ? 'signed-out' : undefined)

  return (
    <Account
      id={site}
      state={state && intl.formatMessage(STATE_LABEL[state])}
      on={state === 'signed-in'}
    >
      {cloud || (opensWindow && state !== 'signed-in')
        ? (
          <div className="actions">
            {state === 'signed-in'
              ? <ConfirmAction {...signOutLabels(intl, name)} home={heading} onConfirm={signOut}/>
              : (
                <button type="button" disabled={busy || choosing} aria-busy={busy || choosing ? 'true' : undefined} onClick={signIn}>
                  {busy ? <LoaderCircle size={14} className="spin" aria-hidden="true"/> : undefined}{signInLabel(intl, busy)}
                </button>
              )}
          </div>
        )
        : backend
          ? (
            <div className="actions">
              <a className="link" href={`https://www.${host}`} target="_blank" rel="noreferrer">{openLabel(intl, host)}</a>
            </div>
          )
          : <p>{intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })}</p>}
      <NoteLine note={note}/>
    </Account>
  )
}

const TRACKER_SITES = ([
  { site: 'anilist', name: 'AniList', host: 'anilist.co' },
  { site: 'mal', name: 'MyAnimeList', host: 'myanimelist.net' },
  { site: 'simkl', name: 'Simkl', host: 'simkl.com' },
  { site: 'trakt', name: 'Trakt', host: 'app.trakt.tv' },
  // the log in stub's reader opens for a chapter Tapas did not open
  { site: 'tapas', name: 'Tapas', host: 'tapas.io' },
] satisfies { site: TrackerSite, name: string, host: string }[]).filter(entry => siteAsks(entry.site))

const Tracker = ({ site, name, host, heading, backend, sites, status, canConnect }: { site: TrackerSite, name: string, host: string, heading: Heading, canConnect: boolean } & Pick<AccountsProps, 'backend' | 'sites' | 'status'>) => {
  const intl = useIntl()
  const connection = () => ({ connected: sites.isConnected(site), managed: sites.usesAccount?.(site) ?? false })
  const [{ connected, managed }, setConnection] = useState(connection)
  const cloudSession = managed || backend === 'cloud'
  const sync = canConnect && !managed ? sites.syncSignIn?.(site) : undefined
  const retry = canConnect && connected && !sync ? sites.retryPermission?.(site) : undefined
  const opensWindow = !!sync || cloudSession || (backend === 'extension' && hasNativeWindow())
  const [checking, setChecking] = useState<Promise<void>>()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<Note>()
  const mounted = useMounted()
  const remembered = useSiteStatus(status, statusSite(site))
  // Older versions also stored a connection when a cloud login was canceled.
  const signedIn = connected && (cloudSession ? remembered?.state === 'signed-in' : remembered?.state !== 'signed-out')
  const showSignOut = !busy && (signedIn || (connected && !canConnect))

  useLayoutEffect(() => {
    const refresh = () => {
      setConnection(connection())
      const pending = canConnect ? sites.checkAccount?.(site) : undefined
      setChecking(pending)
      const settled = () => {
        if (mounted.current) setChecking(current => current === pending ? undefined : current)
      }
      void pending?.then(settled, settled)
    }
    refresh()
    const update = () => { if (mounted.current) refresh() }
    const stop = sites.watch(site, update)
    const stopChoice = sites.watchSignInChoice?.(site, update)
    const stopPermission = sites.watchPermission?.(site, () => setConnection(connection()))
    return () => { stopPermission?.(); stopChoice?.(); stop() }
  }, [sites, site, canConnect])

  const settle = () => {
    if (mounted.current) setConnection(connection())
  }

  const signIn = () => {
    const signingIn = sync ? sync() : sites.signIn(site)
    setBusy(true)
    setNote(undefined)
    signingIn
      .then(outcome => { if (mounted.current) setNote(outcome === 'unsupported' && !opensWindow ? undefined : signInNote(intl, name, outcome)) })
      .catch(error => { if (mounted.current) setNote({ text: messageOf(error), error: true }) })
      .finally(() => {
        if (mounted.current) setBusy(false)
        settle()
      })
  }

  const signOut = (current: FknBackend) => sites.signOut(site, current).then(
    () => {
      if (mounted.current) setNote({ text: cloudSession ? signedOutNote(intl) : intl.formatMessage({ id: 'Disconnected.', defaultMessage: 'Disconnected.' }) })
      settle()
    },
    error => {
      const text = intl.formatMessage(
        { id: 'Could not finish signing out of {name}: {error}. Sign in and out again to retry.', defaultMessage: 'Could not finish signing out of {name}: {error}. Sign in and out again to retry.' },
        { name, error: messageOf(error) },
      )
      if (mounted.current) setNote({ text, error: true })
      settle()
    },
  )

  return (
    <Account
      id={statusSite(site)}
      state={!connected ? intl.formatMessage({ id: 'Not connected', defaultMessage: 'Not connected' }) : remembered && intl.formatMessage(STATE_LABEL[remembered.state])}
      on={signedIn}
    >
      {backend
        ? (
          <div className="actions">
            {showSignOut && (
              <ConfirmAction {...cloudSession ? signOutLabels(intl, name, managed) : disconnectLabels(intl, name)} home={heading} onConfirm={() => signOut(backend)}/>
            )}
            {retry ? (
              <button type="button" disabled={busy || !!checking} onClick={() => {
                setBusy(true)
                void retry().finally(() => { if (mounted.current) setBusy(false) })
              }}>
                {intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}
              </button>
            ) : (!showSignOut || sync) && (
              !busy && !opensWindow && connected
                ? <a className="link" href={`https://${host}`} target="_blank" rel="noreferrer">{openLabel(intl, host)}</a>
                : (
                  <button type="button" className={sync ? 'sync' : undefined} disabled={busy || !!checking || !canConnect} aria-busy={busy || checking ? 'true' : undefined} onClick={signIn}>
                    {busy || checking ? <LoaderCircle size={14} className="spin" aria-hidden="true"/> : undefined}
                    {busy || opensWindow ? signInLabel(intl, busy) : intl.formatMessage({ id: 'Connect', defaultMessage: 'Connect' })}
                  </button>
                )
            )}
          </div>
        )
        : undefined}
      <NoteLine note={note}/>
    </Account>
  )
}

const Netflix = ({ backend }: Pick<AccountsProps, 'backend'>) => {
  const intl = useIntl()
  return (
    <Account id="netflix">
      {backend === 'extension'
        ? <div className="actions"><a className="link" href="https://www.netflix.com" target="_blank" rel="noreferrer">{openLabel(intl, 'netflix.com')}</a></div>
        : <p>{intl.formatMessage({ id: 'Needs the FKN browser extension.', defaultMessage: 'Needs the FKN browser extension.' })}</p>}
    </Account>
  )
}

/**
 * The sign-in a source's card holds, with its state and the way out of it where there is one, for the
 * sources stub signs in to on this site; nothing for the others. `heading` is the card's.
 */
export const SourceAccount = ({ origin, heading, backend, sites, status, enabled = true, ...streaming }: AccountsProps & { origin: string, heading: Heading, enabled?: boolean }) => {
  // Crunchyroll's local playback login stays available when the tracker has no FKN account.
  const [, setRevision] = useState(0)
  useLayoutEffect(() => {
    if (origin !== 'cr') return
    return sites.watchSignInChoice?.('cr', () => setRevision(current => current + 1))
  }, [origin, sites])
  const playing = STREAMING_SITES.find(entry => entry.origin === origin)
  if (playing?.origin === 'cr' && (sites.usesAccount?.('cr') || sites.syncSignIn?.('cr'))) {
    return <Tracker site="cr" name={playing.name} host="crunchyroll.com" heading={heading} backend={backend} sites={sites} status={status} canConnect={enabled}/>
  }
  if (playing) return <Streaming {...playing} account={streaming[playing.site]} choosing={origin === 'cr' && sites.choosing?.()} heading={heading} backend={backend} status={status}/>
  const tracking = TRACKER_SITES.find(entry => entry.site === origin)
  if (tracking) return <Tracker {...tracking} heading={heading} backend={backend} sites={sites} status={status} canConnect={origin !== 'simkl' || enabled}/>
  return origin === 'nf' ? <Netflix backend={backend}/> : null
}
