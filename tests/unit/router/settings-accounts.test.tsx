// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { button, mount, unmount, withIntl } from '../components/dom'

import { afterEach, describe, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'
import { useState } from 'preact/hooks'

import type { AccountsProps, TrackerSite } from '../../../src/router/settings/accounts'
import type { CompactAnswer } from '../../../src/tracking/compact'
import type { SiteState, StatusSite } from '../../../src/tracking/site-status'
import type { FknBackend } from '../../../src/utils/fkn-backend'

import { createRefresh, createSiteStatuses, FRESH_MS, recordTrackerAnswers } from '../../../src/tracking/site-status'
import { statusSite } from '../../../src/tracking/account-trackers'
import { pickCountry } from '../../../src/sources/country'
import { viewerIn } from '../sources/justwatch/viewer'

// lucide-react is CommonJS and requires react under node; the tracking row draws its icons with it
vi.mock('lucide-react', () => Object.fromEntries(
  ['Check', 'ChevronDown', 'ChevronUp', 'ChevronsLeftRight', 'ChevronsRightLeft', 'Eye', 'EyeOff', 'Frown', 'GripVertical', 'Search', 'X', 'LoaderCircle', 'Meh', 'Minus', 'Plus', 'Smile', 'Star']
    .map(name => [name, name === 'LoaderCircle' ? (props: Record<string, unknown>) => <svg data-icon="LoaderCircle" {...props}/> : () => null]),
))
vi.mock('../../../src/plugins', () => ({ pluginStatuses: () => [], onPluginsChange: () => () => {}, addPlugins: async () => {}, installPlugin: async () => null, disablePlugin: async () => {} }))

const { SourcesSection } = await import('../../../src/router/settings/sources')
const { foundSignedIn, neverSignedIn, offersSignIn } = await import('../../../src/router/settings/accounts')
const { default: TrackingCompact } = await import('../../../src/components/tracking-compact')

// The sign-ins in the cards of the settings page's Sources: every sign-in stub uses, what it is, and the
// way out of it where one exists. On the cloud a site's session sits in FKN's jar, which a sign out
// empties; with the extension it is the browser's own, which stub can only stop using.

const hosts: HTMLElement[] = []
afterEach(() => { while (hosts.length) unmount(hosts.pop()!) })

const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })

const fakeSites = (connected: TrackerSite[] = []) => {
  const on = new Set(connected)
  const listeners = new Map<TrackerSite, Set<() => void>>()
  const tell = (site: TrackerSite) => { for (const listener of listeners.get(site) ?? []) listener() }
  const sites: AccountsProps['sites'] = {
    isConnected: site => on.has(site),
    watch: (site, listener) => {
      const set = listeners.get(site) ?? new Set()
      listeners.set(site, set)
      set.add(listener)
      return () => { set.delete(listener) }
    },
    signIn: vi.fn(async (site: TrackerSite) => { on.add(site); tell(site); return 'authed' as const }),
    signOut: vi.fn(async (site: TrackerSite) => { on.delete(site); tell(site) }),
  }
  return sites
}

const NOW = Date.UTC(2026, 9, 7, 12)
const HOUR = 3_600_000

/** Remembered states over memory, refreshed the way the page refreshes them, by a counted ask answering `answers`. */
const fakeStatus = (answers: Partial<Record<StatusSite, SiteState | Error>> = {}, now = () => NOW) => {
  const values = new Map<string, string>()
  const statuses = createSiteStatuses(() => ({ getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) } }))
  const ask = vi.fn(async (site: StatusSite, _backend: FknBackend) => {
    const answer = answers[site]
    if (answer === undefined || answer instanceof Error) throw answer ?? new Error('no answer')
    return answer
  })
  const status: AccountsProps['status'] = { read: statuses.read, watch: statuses.watch, refresh: createRefresh(statuses, ask, now) }
  return { status, statuses, ask }
}

const render = (overrides: Partial<AccountsProps> = {}) => {
  const props: AccountsProps = {
    backend: 'cloud',
    crunchyroll: { signIn: vi.fn(async () => 'authed' as const), signOut: vi.fn(async () => {}) },
    prime: { signIn: vi.fn(async () => 'authed' as const), signOut: vi.fn(async () => {}) },
    sites: fakeSites(),
    status: fakeStatus().status,
    ...overrides,
  }
  const host = mount(withIntl(<SourcesSection {...props}/>))
  hosts.push(host)
  const row = (id: string) => host.querySelector<HTMLElement>(`[data-account="${id}"]`)!
  return { host, props, row }
}

const chip = (row: HTMLElement) => row.querySelector('.state')?.textContent

/** Stub remembers the viewer signed in to `site`, so its row offers the sign out. */
const signedInTo = (...sites: StatusSite[]) => {
  const remembered = fakeStatus()
  for (const site of sites) remembered.statuses.record(site, 'signed-in', NOW)
  return remembered.status
}

// Tapas joined the list once stub's reader logs in to it (APP-1407), its card gaining a tracker's site's sign in
test('lists the sites stub signs in to, and not the FKN account the header already shows', () => {
  const { host } = render()
  expect([...host.querySelectorAll('[data-account]')].map(row => row.getAttribute('data-account')!).sort((a, b) => a.localeCompare(b))).toEqual(['anilist', 'crunchyroll', 'mal', 'netflix', 'prime', 'simkl', 'tapas', 'trakt'])
})

describe('Crunchyroll on the cloud', () => {
  test('the Crunchyroll sign-in waits for the account choice in Settings', async () => {
    const checked = Promise.withResolvers<void>()
    const sites = { ...fakeSites(), choosing: () => true, checkAccount: () => checked.promise }
    const { row } = render({ sites })
    expect(chip(row('crunchyroll'))).toBe('Signed out')
    expect(button(row('crunchyroll'), 'Sign in')!.disabled).toBe(true)
    const local = render({ sites, status: signedInTo('crunchyroll') })
    expect(chip(local.row('crunchyroll'))).toBe('Signed in')
    expect(button(local.row('crunchyroll'), 'Sign out')).toBeTruthy()
    await act(async () => { checked.resolve() })
  })

  test('a restored tracker uses the same device-only sign-out as other saved trackers', async () => {
    const sites = { ...fakeSites(['cr']), usesAccount: (site: TrackerSite) => site === 'cr', checkAccount: vi.fn() }
    const { row } = render({ sites, status: signedInTo('crunchyroll') })
    expect(sites.checkAccount).toHaveBeenCalledWith('cr')
    await act(async () => { button(row('crunchyroll'), 'Sign out')!.click() })
    expect(row('crunchyroll').textContent).toContain('on this device')
    expect(row('crunchyroll').textContent).not.toContain('every fkn.app app')
    await act(async () => { button(row('crunchyroll'), 'Yes, sign out')!.click() })
    expect(sites.signOut).toHaveBeenCalledWith('cr', 'cloud')
  })

  test('signs in through a window', async () => {
    const { row, props } = render()
    await act(async () => { button(row('crunchyroll'), 'Sign in')!.click() })
    expect(props.crunchyroll.signIn).toHaveBeenCalledTimes(1)
  })

  test('signs out only once asked twice, and the question says every fkn.app app is signed out', async () => {
    const { row, props } = render({ status: signedInTo('crunchyroll') })
    await act(async () => { button(row('crunchyroll'), 'Sign out')!.click() })
    expect(props.crunchyroll.signOut).not.toHaveBeenCalled()
    expect(row('crunchyroll').textContent).toContain('Sign out of Crunchyroll in every fkn.app app?')

    await act(async () => { button(row('crunchyroll'), 'Cancel')!.click() })
    expect(props.crunchyroll.signOut).not.toHaveBeenCalled()
    expect(button(row('crunchyroll'), 'Yes, sign out')).toBeFalsy()

    await act(async () => { button(row('crunchyroll'), 'Sign out')!.click() })
    await act(async () => { button(row('crunchyroll'), 'Yes, sign out')!.click() })
    await flush()
    expect(props.crunchyroll.signOut).toHaveBeenCalledTimes(1)
    expect(row('crunchyroll').textContent).toContain('Signed out')
  })

  test('a sign out FKN refused says why', async () => {
    const { row } = render({ status: signedInTo('crunchyroll'), crunchyroll: { signIn: async () => 'authed', signOut: async () => { throw new Error('the render proxy did not answer') } } })
    await act(async () => { button(row('crunchyroll'), 'Sign out')!.click() })
    await act(async () => { button(row('crunchyroll'), 'Yes, sign out')!.click() })
    await flush()
    expect(row('crunchyroll').textContent).toContain('the render proxy did not answer')
  })
})

// a cloud Prime Video sign-in sits in FKN's jar like Crunchyroll's, and this is the only way to end it
describe('Prime Video', () => {
  test('on the cloud in Japan, signs out of FKN\'s jar once asked twice, and signs in through a window', async () => {
    viewerIn('Asia/Tokyo')
    const { row, props } = render({ status: signedInTo('prime') })
    expect(row('prime').closest('[data-source]')!.querySelector('h4')!.textContent).toBe('Prime Video')
    await act(async () => { button(row('prime'), 'Sign out')!.click() })
    expect(row('prime').textContent).toContain('Sign out of Prime Video in every fkn.app app?')
    await act(async () => { button(row('prime'), 'Yes, sign out')!.click() })
    await flush()
    expect(props.prime.signOut).toHaveBeenCalledTimes(1)
    expect(props.crunchyroll.signOut).not.toHaveBeenCalled()

    const fresh = render()
    await act(async () => { button(fresh.row('prime'), 'Sign in')!.click() })
    expect(fresh.props.prime.signIn).toHaveBeenCalledTimes(1)
    expect(fresh.props.crunchyroll.signIn).not.toHaveBeenCalled()
  })

  test('shows what the player last learned, and is never checked on its own', async () => {
    const { status, statuses, ask } = fakeStatus()
    statuses.record('prime', 'signed-in', NOW - 2 * HOUR)
    const { row } = render({ status })
    await flush()
    expect(chip(row('prime'))).toBe('Signed in')
    expect(ask).not.toHaveBeenCalled()
  })

  test('with the extension, links to the viewer\'s country\'s Prime Video and offers nothing to press', () => {
    viewerIn('Asia/Tokyo')
    const extension = render({ backend: 'extension' }).row('prime')
    expect(extension.querySelector('a')!.getAttribute('href')).toBe('https://www.amazon.co.jp')
    expect(extension.querySelector('a')!.textContent).toBe('Open amazon.co.jp')
    expect(extension.querySelectorAll('button')).toHaveLength(0)
  })

  // MUTATED: drop the row's `signsInOnCloud` condition and both offer a Sign in that lands on a relay's region
  test('on the cloud outside Japan, links to the viewer\'s country\'s Prime Video and offers nothing to press', () => {
    for (const [zone, host] of [['America/New_York', 'amazon.com'], ['America/Toronto', 'primevideo.com']] as const) {
      viewerIn(zone)
      const cloud = render().row('prime')
      expect(cloud.querySelector('a')?.getAttribute('href'), zone).toBe(`https://www.${host}`)
      expect(cloud.querySelector('a')!.textContent).toBe(`Open ${host}`)
      expect(cloud.querySelectorAll('button'), zone).toHaveLength(0)
    }
  })

  test('the Prime Video row follows the country, picked or guessed', async () => {
    viewerIn('America/Toronto')
    const stored = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => { stored.set(key, value) },
      removeItem: (key: string) => { stored.delete(key) },
    })
    const { row } = render({ backend: 'extension' })
    expect(row('prime').querySelector('a')!.getAttribute('href')).toBe('https://www.primevideo.com')
    await act(async () => { pickCountry('GB') })
    expect(row('prime').querySelector('a')!.getAttribute('href')).toBe('https://www.amazon.co.uk')
    expect(row('crunchyroll').querySelector('a')!.getAttribute('href'), 'Crunchyroll is one site everywhere').toBe('https://www.crunchyroll.com')
    vi.unstubAllGlobals()
  })
})

// the watch page asks for the sign in a streaming card offers (HOR-1014), so the two must agree
test('offersSignIn says whether a streaming card offers Sign in, on each backend, country and remembered state', () => {
  const offered: string[] = []
  for (const zone of ['Asia/Tokyo', 'America/Toronto']) {
    viewerIn(zone)
    for (const backend of ['cloud', 'extension', undefined] as const) {
      for (const state of [undefined, 'signed-out', 'signed-in'] as const) {
        const { status, statuses } = fakeStatus()
        if (state) for (const site of ['crunchyroll', 'prime'] as const) statuses.record(site, state, NOW)
        const { row } = render({ backend, status })
        for (const [origin, site] of [['cr', 'crunchyroll'], ['amazon', 'prime']] as const) {
          const named = `${origin} ${zone} ${backend} ${state}`
          expect(offersSignIn(origin, backend, status), named).toBe(Boolean(button(row(site), 'Sign in')))
          if (offersSignIn(origin, backend, status)) offered.push(named)
        }
      }
    }
  }
  expect(offered, 'only on the cloud, Prime Video in Japan alone, while not known signed in').toEqual([
    'cr Asia/Tokyo cloud undefined', 'amazon Asia/Tokyo cloud undefined', 'cr Asia/Tokyo cloud signed-out', 'amazon Asia/Tokyo cloud signed-out',
    'cr America/Toronto cloud undefined', 'cr America/Toronto cloud signed-out',
  ])
  for (const origin of ['nf', 'anilist', 'mal']) expect(offersSignIn(origin, 'cloud', fakeStatus().status), origin).toBe(false)
})

// the watch page's Play gives way to a source that plays with nothing to fix while this holds (HOR-1033)
test('neverSignedIn holds until stub finds the viewer signed in to a streaming source\'s own site, and a sign out after keeps it false', () => {
  const { status, statuses } = fakeStatus()
  expect(neverSignedIn('cr', status), 'nothing remembered').toBe(true)
  statuses.record('crunchyroll', 'signed-out', NOW)
  expect(neverSignedIn('cr', status), 'signed out, never in').toBe(true)
  statuses.record('crunchyroll', 'signed-in', NOW + HOUR)
  expect(neverSignedIn('cr', status)).toBe(false)
  statuses.record('crunchyroll', 'signed-out', NOW + 2 * HOUR)
  expect(neverSignedIn('cr', status), 'signed out since').toBe(false)
  statuses.record('crunchyroll', 'signed-out', NOW + 3 * HOUR)
  expect(neverSignedIn('cr', status), 'and again').toBe(false)
  expect(neverSignedIn('amazon', status), 'another site').toBe(true)
  statuses.record('prime', 'signed-in', NOW)
  expect(neverSignedIn('amazon', status)).toBe(false)
  for (const origin of ['nf', 'extsrc', 'anilist']) expect(neverSignedIn(origin, status), origin).toBe(false)
})

// Play counts one of stub's own paid players as free only while this holds (HOR-1033)
test('foundSignedIn says whether stub last found the viewer signed in to a streaming source\'s own site', () => {
  const { status, statuses } = fakeStatus()
  expect(foundSignedIn('cr', status), 'nothing remembered').toBe(false)
  statuses.record('crunchyroll', 'signed-in', NOW)
  expect(foundSignedIn('cr', status)).toBe(true)
  expect(foundSignedIn('amazon', status), 'another site').toBe(false)
  statuses.record('prime', 'signed-in', NOW)
  expect(foundSignedIn('amazon', status)).toBe(true)
  statuses.record('crunchyroll', 'signed-out', NOW + HOUR)
  expect(foundSignedIn('cr', status), 'signed out since').toBe(false)
  statuses.record('anilist', 'signed-in', NOW)
  for (const origin of ['nf', 'extsrc', 'anilist']) expect(foundSignedIn(origin, status), origin).toBe(false)
})

describe('AniList and MyAnimeList', () => {
  test('an old connection flag without a confirmed cloud login still offers Sign in', () => {
    const { row } = render({ sites: fakeSites(['anilist']) })
    expect(button(row('anilist'), 'Sign in')).toBeTruthy()
    expect(button(row('anilist'), 'Sign out')).toBeFalsy()
  })

  test('a site connected here offers Sign out, which disconnects it after asking', async () => {
    const sites = fakeSites(['anilist'])
    const { row } = render({ sites, status: signedInTo('anilist') })
    expect(chip(row('anilist'))).toBe('Signed in')
    expect(chip(row('mal'))).toBe('Not connected')

    await act(async () => { button(row('anilist'), 'Sign out')!.click() })
    expect(sites.signOut).not.toHaveBeenCalled()
    await act(async () => { button(row('anilist'), 'Yes, sign out')!.click() })
    await flush()
    expect(sites.signOut).toHaveBeenCalledWith('anilist', 'cloud')
    expect(row('anilist').textContent).toContain('Not connected')
    expect(button(row('anilist'), 'Sign in')).toBeTruthy()
  })

  test('a site not connected offers Sign in, opened inside the click', async () => {
    const sites = fakeSites()
    const { status, statuses } = fakeStatus()
    const { row } = render({ sites, status })
    await act(async () => { button(row('mal'), 'Sign in')!.click() })
    expect(sites.signIn).toHaveBeenCalledWith('mal')
    await flush()
    expect(button(row('mal'), 'Sign out')).toBeFalsy()
    await act(async () => statuses.record('mal', 'signed-in', NOW))
    expect(chip(row('mal'))).toBe('Signed in')
    expect(button(row('mal'), 'Sign out')).toBeTruthy()
  })

  test('a window the browser blocked says how to let it open', async () => {
    const sites = { ...fakeSites(), signIn: vi.fn(async () => 'blocked' as const) }
    const { row } = render({ sites })
    await act(async () => { button(row('anilist'), 'Sign in')!.click() })
    await flush()
    expect(row('anilist').textContent).toContain('blocked')
  })
})

// the log in stub's reader opens for a chapter Tapas did not open, on Tapas's card as a tracker's site's is on its own
describe('Tapas', () => {
  test('on the cloud, not connected, offers Sign in inside the click; connected, Sign out once asked twice, which every fkn.app app follows', async () => {
    const sites = fakeSites()
    const { status, statuses } = fakeStatus()
    const { row } = render({ sites, status })
    expect(chip(row('tapas'))).toBe('Not connected')
    await act(async () => { button(row('tapas'), 'Sign in')!.click() })
    expect(sites.signIn).toHaveBeenCalledWith('tapas')
    await act(async () => statuses.record('tapas', 'signed-in', NOW))
    await flush()

    await act(async () => { button(row('tapas'), 'Sign out')!.click() })
    expect(row('tapas').querySelector('.confirm p')!.textContent).toBe('Sign out of Tapas in every fkn.app app?')
    expect(sites.signOut).not.toHaveBeenCalled()
    await act(async () => { button(row('tapas'), 'Yes, sign out')!.click() })
    await flush()
    expect(sites.signOut).toHaveBeenCalledWith('tapas', 'cloud')
    expect(chip(row('tapas'))).toBe('Not connected')
    expect(button(row('tapas'), 'Sign in')).toBeTruthy()
  })

  test('with the extension, Connect, then Disconnect, and Open tapas.io once stub found the browser logged out there', async () => {
    const sites = fakeSites()
    const { status, statuses } = fakeStatus()
    const { row } = render({ backend: 'extension', sites, status })
    await act(async () => { button(row('tapas'), 'Connect')!.click() })
    expect(sites.signIn).toHaveBeenCalledWith('tapas')
    await flush()
    expect(button(row('tapas'), 'Sign out'), 'the session is the browser\'s own').toBeFalsy()
    expect(button(row('tapas'), 'Disconnect')).toBeTruthy()

    await act(async () => { statuses.record('tapas', 'signed-out', NOW) })
    expect(chip(row('tapas'))).toBe('Signed out')
    expect(row('tapas').querySelectorAll('.actions button')).toHaveLength(0)
    expect(row('tapas').querySelector('.actions a')?.getAttribute('href')).toBe('https://tapas.io')
    expect(row('tapas').querySelector('.actions a')?.textContent).toBe('Open tapas.io')
  })

  test('shows what the reader\'s session read last learned', () => {
    const { row } = render({ sites: fakeSites(['tapas']), status: signedInTo('tapas') })
    expect(chip(row('tapas'))).toBe('Signed in')
    expect(button(row('tapas'), 'Sign out')!.getAttribute('aria-label')).toBe('Sign out of Tapas')
  })
})

describe('with the FKN extension', () => {
  afterEach(() => {
    delete document.documentElement.dataset.fknExtension
    delete document.documentElement.dataset.fknExtensionOps
  })

  test.each(['attachWindow', 'openWindow'])('%s shows only the synced sign-in on every available Calendar tracker, including after cancel', async operation => {
    Object.assign(document.documentElement.dataset, { fknExtension: 'true', fknExtensionOps: operation })
    const trackers = ['anilist', 'mal', 'simkl', 'trakt'] as const
    const login = Promise.withResolvers<'closed'>()
    const open = vi.fn(() => login.promise)
    const sites = { ...fakeSites(), syncSignIn: (site: TrackerSite) => site === 'tapas' ? undefined : open }
    const { row } = render({ sites, backend: 'extension' })
    const actions = (site: TrackerSite) => [...row(site).querySelectorAll('.actions > *')].map(item => item.textContent)
    for (const site of trackers) expect(actions(site), site).toEqual(['Sign in'])
    expect(actions('tapas')).toEqual(['Sign in'])
    act(() => {
      button(row('simkl'), 'Sign in')!.click()
      expect(open).toHaveBeenCalledOnce()
    })
    expect(actions('simkl')).toEqual(['Signing in...'])
    expect(button(row('simkl'), 'Signing in...')!.disabled).toBe(true)
    login.resolve('closed')
    await flush()
    expect(chip(row('simkl'))).toBe('Not connected')
    expect(row('simkl').querySelector('[role="status"]')?.textContent).toBe('The sign-in window closed.')
    expect(actions('simkl')).toEqual(['Sign in'])
    expect(sites.signIn).not.toHaveBeenCalled()
  })

  test.each(['attachWindow', 'openWindow'])('%s offers both streaming sign-ins without a cloud sign-out', async operation => {
    Object.assign(document.documentElement.dataset, { fknExtension: 'true', fknExtensionOps: operation })
    viewerIn('America/Toronto')
    const { status, statuses } = fakeStatus()
    const { row, props } = render({ backend: 'extension', status })
    for (const [origin, site] of [['cr', 'crunchyroll'], ['amazon', 'prime']] as const) {
      expect(offersSignIn(origin, 'extension', status)).toBe(true)
      const login = button(row(site), 'Sign in')!
      act(() => { login.click() })
      expect(props[site].signIn).toHaveBeenCalledOnce()
      await flush()
      await act(async () => { statuses.record(site, 'signed-in', NOW) })
      await flush()
      expect(offersSignIn(origin, 'extension', status)).toBe(false)
      expect(button(row(site), 'Sign in')).toBeFalsy()
      expect(button(row(site), 'Sign out')).toBeFalsy()
      expect(row(site).querySelector('a')?.textContent).toBe(site === 'prime' ? 'Open primevideo.com' : 'Open crunchyroll.com')
      expect(props[site].signOut).not.toHaveBeenCalled()
    }
  })

  test('a native sign-in that cannot open never claims a connection', async () => {
    Object.assign(document.documentElement.dataset, { fknExtension: 'true', fknExtensionOps: 'openWindow' })
    const { row } = render({ backend: 'extension', prime: { signIn: async () => 'unsupported', signOut: vi.fn() } })
    await act(async () => { button(row('prime'), 'Sign in')!.click() })
    await flush()
    expect(row('prime').textContent).toContain('The sign-in window failed')
    expect(button(row('prime'), 'Sign in')?.disabled).toBe(false)
  })

  test.each(['attachWindow', 'openWindow'])('%s keeps Sign in available after canceling, and disconnects a confirmed browser session locally', async operation => {
    Object.assign(document.documentElement.dataset, { fknExtension: 'true', fknExtensionOps: operation })
    const sites = fakeSites()
    const confirm = sites.signIn
    sites.signIn = vi.fn(async () => 'closed' as const)
    const { row } = render({ backend: 'extension', sites })
    await act(async () => { button(row('anilist'), 'Sign in')!.click() })
    await flush()
    expect(chip(row('anilist'))).toBe('Not connected')
    expect(button(row('anilist'), 'Sign in')).toBeTruthy()
    expect(button(row('anilist'), 'Disconnect')).toBeFalsy()
    sites.signIn = confirm
    await act(async () => { button(row('anilist'), 'Sign in')!.click() })
    await flush()
    expect(button(row('anilist'), 'Disconnect')).toBeTruthy()
    expect(button(row('anilist'), 'Sign out')).toBeFalsy()
  })

  test("Crunchyroll runs on the browser's own session: no stub sign out, and where to end it", () => {
    const { row } = render({ backend: 'extension' })
    expect(button(row('crunchyroll'), 'Sign out')).toBeFalsy()
    expect(button(row('crunchyroll'), 'Sign in')).toBeFalsy()
    expect(row('crunchyroll').querySelector('a')?.getAttribute('href')).toBe('https://www.crunchyroll.com')
  })

  test.each(['anilist', 'mal', 'trakt'] as const)('%s never claims a sign-in after a refused window', async site => {
    const sites = fakeSites()
    const connect = sites.signIn
    sites.signIn = async name => {
      await connect(name)
      return 'unsupported'
    }
    const { status, statuses } = fakeStatus()
    const { row } = render({ backend: 'extension', sites, status })
    await act(async () => { button(row(site), 'Connect')!.click() })
    await flush()
    expect(row(site).querySelector('[role="status"]')!.textContent).not.toContain('Connected to')
    await act(async () => { statuses.record(site, 'signed-out', NOW) })
    await flush()
    expect(chip(row(site))).toBe('Signed out')
    expect(row(site).querySelector('.actions a')?.textContent).toMatch(/^Open /)
    expect(row(site).querySelector('[role="status"]')!.textContent).not.toContain('Connected to')
  })

  test("a connected tracking site offers Disconnect, which leaves the browser's session alone", async () => {
    const sites = fakeSites(['anilist'])
    const { row } = render({ backend: 'extension', sites })
    expect(button(row('anilist'), 'Sign out')).toBeFalsy()
    await act(async () => { button(row('anilist'), 'Disconnect')!.click() })
    await act(async () => { button(row('anilist'), 'Yes, disconnect')!.click() })
    await flush()
    expect(sites.signOut).toHaveBeenCalledWith('anilist', 'extension')
    expect(row('anilist').textContent).toContain('Disconnected.')
    expect(button(row('mal'), 'Connect')).toBeTruthy()
  })
})

describe('Netflix', () => {
  test('plays only through the extension, on the browser\'s own session, so there is nothing for stub to sign out', () => {
    const cloud = render().row('netflix')
    expect(cloud.textContent).toContain('Needs the FKN browser extension')
    expect(cloud.querySelectorAll('button')).toHaveLength(0)

    const extension = render({ backend: 'extension' }).row('netflix')
    expect(extension.textContent).toContain('netflix.com')
    expect(extension.querySelectorAll('button')).toHaveLength(0)
  })
})

test('while it is not known yet whether the extension runs, no site offers an action', () => {
  const { row } = render({ backend: undefined, sites: fakeSites(['anilist']) })
  for (const id of ['crunchyroll', 'prime', 'anilist', 'mal', 'simkl', 'trakt', 'tapas', 'netflix']) expect(row(id).querySelectorAll('button'), id).toHaveLength(0)
})

describe('for a screen reader', () => {
  test('each sign out is named for its site', () => {
    const { row } = render({ sites: fakeSites(['anilist']), status: signedInTo('crunchyroll', 'anilist') })
    expect(button(row('crunchyroll'), 'Sign out')!.getAttribute('aria-label')).toBe('Sign out of Crunchyroll')
    expect(button(row('anilist'), 'Sign out')!.getAttribute('aria-label')).toBe('Sign out of AniList')

    const extension = render({ backend: 'extension', sites: fakeSites(['mal']) })
    expect(button(extension.row('mal'), 'Disconnect')!.getAttribute('aria-label')).toBe('Disconnect MyAnimeList')
  })

  test('every row holds its status region from the start, so the note it later gets is announced', () => {
    const { row } = render()
    for (const id of ['crunchyroll', 'anilist', 'mal']) {
      const status = row(id).querySelector('[role="status"]')
      expect(status, id).toBeTruthy()
      expect(status!.textContent, id).toBe('')
    }
  })
})

describe('the sign-in states', () => {
  const labels = (row: HTMLElement) => [...row.querySelectorAll('.actions button')].map(item => item.textContent)

  // the owner, 2026-10-12: "instead of having things like 'Signed in, checked 6 hours ago', and 'Check
  // now', can we just make it automatically recheck and hide this from the user?"
  test('a row shows what stub last learned, with no age and nothing to press to check it', () => {
    const { status, statuses } = fakeStatus()
    statuses.record('crunchyroll', 'signed-in', NOW - 2 * HOUR)
    statuses.record('anilist', 'signed-out', NOW - 26 * HOUR)
    const { host, row } = render({ status, sites: fakeSites(['anilist']) })

    expect(chip(row('crunchyroll'))).toBe('Signed in')
    expect(chip(row('anilist'))).toBe('Signed out')
    expect(row('anilist').querySelector('.state')!.classList.contains('on'), 'signed out is not shown as on').toBe(false)
    expect(host.textContent).not.toMatch(/checked|Check/)
    expect([...host.querySelectorAll('button')].map(item => item.textContent).filter(text => /check/i.test(text ?? ''))).toEqual([])
  })

  // the owner, 2026-10-10: "it shows Sign in on crunchyroll when it already says signed in"; and 2026-10-17 (HOR-755):
  // stub cannot check a session it has never seen without a permission, so it reads signed out and Sign in asks for it
  test('Crunchyroll and Prime Video offer the one action their last known state calls for, Sign in before stub knows', () => {
    const signedIn = fakeStatus()
    signedIn.statuses.record('crunchyroll', 'signed-in', NOW)
    expect(labels(render({ status: signedIn.status }).row('crunchyroll'))).toEqual(['Sign out'])

    const signedOut = fakeStatus()
    signedOut.statuses.record('crunchyroll', 'signed-out', NOW)
    expect(labels(render({ status: signedOut.status }).row('crunchyroll'))).toEqual(['Sign in'])

    viewerIn('Asia/Tokyo')
    const fresh = render()
    for (const id of ['crunchyroll', 'prime']) {
      expect(labels(fresh.row(id)), id).toEqual(['Sign in'])
      expect(chip(fresh.row(id)), id).toBe('Signed out')
    }
    expect(labels(render({ status: signedInTo('prime') }).row('prime'))).toEqual(['Sign out'])
  })

  test('a Crunchyroll sign out that lands offers Sign in in its place, and says it signed out', async () => {
    const { status, statuses } = fakeStatus()
    statuses.record('crunchyroll', 'signed-in', NOW)
    const signOut = vi.fn(async () => { statuses.record('crunchyroll', 'signed-out', NOW) })
    const { row } = render({ status, crunchyroll: { signIn: vi.fn(async () => 'authed' as const), signOut } })
    await act(async () => { button(row('crunchyroll'), 'Sign out')!.click() })
    await act(async () => { button(row('crunchyroll'), 'Yes, sign out')!.click() })
    await flush()

    expect(signOut).toHaveBeenCalledTimes(1)
    expect(labels(row('crunchyroll'))).toEqual(['Sign in'])
    expect(row('crunchyroll').querySelector('[role="status"]')!.textContent).toBe('Signed out.')
  })

  test('with nothing remembered, Crunchyroll reads signed out, a connected site shows no state, and one not connected says so', () => {
    const { row } = render({ sites: fakeSites(['mal']) })

    expect(chip(row('crunchyroll'))).toBe('Signed out')
    expect(chip(row('mal'))).toBeUndefined()
    expect(chip(row('anilist'))).toBe('Not connected')
  })

  test('once the backend is known to be the cloud, opening the section asks a Crunchyroll stub knows of, and no tracker site', async () => {
    const { status, statuses, ask } = fakeStatus()
    statuses.record('crunchyroll', 'signed-in', NOW - 2 * HOUR)
    statuses.record('anilist', 'signed-in', NOW - 2 * HOUR)
    let known!: (backend: FknBackend) => void
    const Harness = () => {
      const [backend, setBackend] = useState<FknBackend>()
      known = setBackend
      return <SourcesSection backend={backend} crunchyroll={{ signIn: async () => 'authed', signOut: async () => {} }} prime={{ signIn: async () => 'authed', signOut: async () => {} }} sites={fakeSites(['anilist', 'mal'])} status={status}/>
    }
    hosts.push(mount(withIntl(<Harness/>)))
    await flush()
    expect(ask, 'what a check does depends on the backend').not.toHaveBeenCalled()

    await act(async () => { known('cloud') })
    expect(ask.mock.calls, "the trackers' own paced reads keep their sites' states").toEqual([['crunchyroll', 'cloud']])

    const unknown = fakeStatus()
    render({ status: unknown.status, sites: fakeSites(['mal', 'anilist']) })
    expect(unknown.ask, 'nothing learned of Crunchyroll yet').not.toHaveBeenCalled()

    const extension = fakeStatus()
    extension.statuses.record('crunchyroll', 'signed-in', NOW - 2 * HOUR)
    render({ status: extension.status, backend: 'extension' })
    expect(extension.ask, "with the extension each check would be a new Crunchyroll device").not.toHaveBeenCalled()
  })

  test('an answer the automatic check gets shows at once', async () => {
    const { status, statuses, ask } = fakeStatus({ crunchyroll: 'signed-out' })
    statuses.record('crunchyroll', 'signed-in', NOW - 2 * HOUR)
    const { row } = render({ status })
    await flush()

    expect(ask.mock.calls).toEqual([['crunchyroll', 'cloud']])
    expect(chip(row('crunchyroll'))).toBe('Signed out')
  })

  test('a state under FRESH_MS old is not asked', async () => {
    const fresh = fakeStatus()
    fresh.statuses.record('crunchyroll', 'signed-in', NOW - FRESH_MS + 1_000)
    render({ status: fresh.status })
    const stale = fakeStatus()
    stale.statuses.record('crunchyroll', 'signed-in', NOW - FRESH_MS)
    render({ status: stale.status })
    await flush()

    expect(fresh.ask).not.toHaveBeenCalled()
    expect(stale.ask.mock.calls).toEqual([['crunchyroll', 'cloud']])
  })

  test('an automatic check that gets no answer shows nothing and keeps the state stub had', async () => {
    const { status, statuses, ask } = fakeStatus({ crunchyroll: new Error('Crunchyroll answered 503') })
    statuses.record('crunchyroll', 'signed-in', NOW - 2 * HOUR)
    const { row } = render({ status })
    await flush()

    expect(ask).toHaveBeenCalledTimes(1)
    expect(chip(row('crunchyroll'))).toBe('Signed in')
    expect(statuses.read('crunchyroll')).toEqual({ state: 'signed-in', checkedAt: NOW - 2 * HOUR })
    expect(row('crunchyroll').querySelector('[role="status"]')!.textContent).toBe('')
  })

  test('the page coming back into view asks again once what stub learned is stale, and a hidden page asks nothing', async () => {
    let clock = NOW
    const { status, statuses, ask } = fakeStatus({ crunchyroll: 'signed-in' }, () => clock)
    statuses.record('crunchyroll', 'signed-out', NOW - 2 * HOUR)
    const { row } = render({ status })
    await flush()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(chip(row('crunchyroll'))).toBe('Signed in')

    const visible = async () => { await act(async () => { document.dispatchEvent(new Event('visibilitychange')) }); await flush() }
    await visible()
    expect(ask, 'just learned').toHaveBeenCalledTimes(1)

    clock += FRESH_MS
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    try {
      await visible()
      expect(ask, 'a hidden page').toHaveBeenCalledTimes(1)
    } finally {
      delete (document as { visibilityState?: string }).visibilityState
    }
    await visible()
    expect(ask).toHaveBeenCalledTimes(2)
  })

  test('a state stub learns elsewhere on the page shows at once', async () => {
    const { status, statuses } = fakeStatus()
    const { row } = render({ status })
    await act(async () => { statuses.record('crunchyroll', 'signed-in', NOW) })

    expect(chip(row('crunchyroll'))).toBe('Signed in')
  })
})

describe('a connected tracking site whose session stub learned is signed out', () => {
  const labels = (row: HTMLElement) => [...row.querySelectorAll('.actions button')].map(item => item.textContent)
  const TRACKERS = [['anilist', 'AniList', 'anilist.co'], ['mal', 'MyAnimeList', 'myanimelist.net'], ['simkl', 'Simkl', 'simkl.com']] as const

  const signedOut = (site: TrackerSite, backend: FknBackend = 'cloud') => {
    const { status, statuses } = fakeStatus()
    statuses.record(statusSite(site), 'signed-out', NOW)
    const sites = fakeSites([site])
    return { ...render({ backend, status, sites }), sites, statuses }
  }

  test('a restored tracker can retry a declined permission without another sign-in', async () => {
    const { status, statuses } = fakeStatus()
    let blocked = true
    const retry = vi.fn(async () => {
      blocked = false
      statuses.record('anilist', 'signed-in', NOW)
    })
    const sites = {
      ...fakeSites(['anilist']),
      usesAccount: (site: TrackerSite) => site === 'anilist',
      retryPermission: (site: TrackerSite) => site === 'anilist' && blocked ? retry : undefined,
    }
    const { row } = render({ status, sites })
    expect(labels(row('anilist'))).toEqual(['Retry'])
    await act(async () => { button(row('anilist'), 'Retry')!.click() })
    expect(retry).toHaveBeenCalledOnce()
    expect(sites.signIn).not.toHaveBeenCalled()
    expect(labels(row('anilist'))).toEqual(['Sign out'])
  })

  test('a restored tracker name alone never offers Sign out before AniList confirms the viewer', async () => {
    const { status, statuses } = fakeStatus()
    const checkAccount = vi.fn()
    const sites = {
      ...fakeSites(['anilist', 'mal']),
      usesAccount: (site: TrackerSite) => site === 'anilist',
      checkAccount: (site: TrackerSite) => site === 'anilist' ? checkAccount(site) : undefined,
    }
    const { row } = render({ status, sites, backend: 'extension' })
    expect(chip(row('anilist'))).toBeUndefined()
    expect(labels(row('anilist'))).toEqual(['Sign in'])
    await act(async () => { statuses.record('anilist', 'signed-in', NOW) })
    expect(labels(row('anilist'))).toEqual(['Sign out'])
    expect(chip(row('anilist'))).toBe('Signed in')
    expect(checkAccount).toHaveBeenCalledExactlyOnceWith('anilist')
  })

  test.each(['extension', 'cloud'] as const)('a local AniList viewer can opt in without signing out first on %s', async backend => {
    const login = Promise.withResolvers<'closed'>()
    const open = vi.fn(() => login.promise)
    const sites = { ...fakeSites(['anilist', 'mal']), syncSignIn: (site: TrackerSite) => site === 'anilist' ? open : undefined }
    const { row } = render({ sites, backend, status: signedInTo('anilist', 'mal') })
    const localAction = backend === 'extension' ? 'Disconnect' : 'Sign out'
    expect(labels(row('mal'))).toEqual([localAction])
    expect(labels(row('anilist'))).toEqual([localAction, 'Sign in'])
    expect(open).not.toHaveBeenCalled()
    act(() => {
      button(row('anilist'), 'Sign in')!.click()
      expect(open).toHaveBeenCalledOnce()
    })
    expect(labels(row('anilist'))).toEqual(['Signing in...'])
    login.resolve('closed')
    await flush()
    expect(chip(row('anilist'))).toBe('Signed in')
    expect(labels(row('anilist'))).toEqual([localAction, 'Sign in'])
    expect(sites.signIn).not.toHaveBeenCalled()
    expect(sites.signOut).not.toHaveBeenCalled()
  })

  test.each(['extension', 'cloud'] as const)('the %s offers one synced action when available and a local fallback otherwise', async backend => {
    const open = vi.fn(async () => 'closed' as const)
    const sites = { ...fakeSites(), syncSignIn: (site: TrackerSite) => site === 'anilist' ? open : undefined }
    const { row } = render({ sites, backend })
    expect(labels(row('anilist'))).toEqual(['Sign in'])
    expect(labels(row('mal'))).toEqual([backend === 'extension' ? 'Connect' : 'Sign in'])
    expect(open).not.toHaveBeenCalled()
    await act(async () => { button(row('anilist'), 'Sign in')!.click() })
    expect(open).toHaveBeenCalledOnce()
    expect(sites.signIn).not.toHaveBeenCalled()
  })

  test('an expired local session offers the FKN window instead of a second link to the tracker', async () => {
    const { status, statuses } = fakeStatus()
    statuses.record('simkl', 'signed-out', NOW)
    const open = vi.fn(async () => 'unsupported' as const)
    const sites = { ...fakeSites(['simkl']), syncSignIn: (site: TrackerSite) => site === 'simkl' ? open : undefined }
    const { row } = render({ sites, backend: 'extension', status })
    expect(row('simkl').querySelector('.actions a')).toBeNull()
    await act(async () => { button(row('simkl'), 'Sign in')!.click() })
    await flush()
    expect(open).toHaveBeenCalledOnce()
    expect(row('simkl').textContent).toContain('The sign-in window failed')
    expect(labels(row('simkl'))).toEqual(['Sign in'])
  })

  test('a local AniList card picks up the sync action when FKN finishes checking the account', () => {
    const listeners = new Set<() => void>()
    let ready = false
    const sites: AccountsProps['sites'] = {
      ...fakeSites(['anilist']),
      syncSignIn: site => site === 'anilist' && ready ? async () => 'closed' : undefined,
      watchSignInChoice: (site, listener) => {
        if (site !== 'anilist') return
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    }
    const { row } = render({ sites, status: signedInTo('anilist') })
    expect(labels(row('anilist'))).toEqual(['Sign out'])
    act(() => {
      ready = true
      for (const update of listeners) update()
    })
    expect(labels(row('anilist'))).toEqual(['Sign out', 'Sign in'])
    unmount(hosts.pop()!)
    expect(listeners.size).toBe(0)
  })

  test('Settings waits for the saved tracker check before offering a device-only sign-in', async () => {
    const checking = Promise.withResolvers<void>()
    const sites = {
      ...fakeSites(),
      checkAccount: (site: TrackerSite) => site === 'anilist' ? checking.promise : undefined,
    }
    const { row } = render({ sites })
    await flush()
    const login = () => button(row('anilist'), 'Sign in')!
    expect(login().disabled).toBe(true)
    expect(button(row('mal'), 'Sign in')!.disabled).toBe(false)
    expect(sites.signIn).not.toHaveBeenCalled()
    await act(async () => { checking.resolve() })
    expect(login().disabled).toBe(false)
    await act(async () => { login().click() })
    expect(sites.signIn).toHaveBeenCalledExactlyOnceWith('anilist')
  })

  test('a tracker that becomes syncable while Settings is open replaces the local sign-in', async () => {
    let ready = false
    let refresh!: () => void
    const open = vi.fn(async () => 'blocked' as const)
    const sites: AccountsProps['sites'] = {
      ...fakeSites(),
      syncSignIn: site => site === 'simkl' && ready ? open : undefined,
      watchSignInChoice: (site, listener) => {
        if (site === 'simkl') refresh = listener
        return undefined
      },
    }
    const { row } = render({ sites })
    expect(labels(row('simkl'))).toEqual(['Sign in'])
    ready = true
    act(refresh)
    expect(labels(row('simkl'))).toEqual(['Sign in'])
    await act(async () => { button(row('simkl'), 'Sign in')!.click() })
    await flush()
    expect(open).toHaveBeenCalledOnce()
    expect(labels(row('simkl'))).toEqual(['Sign in'])
    expect(row('simkl').textContent).toContain('The browser blocked the sign-in window.')
    ready = false
    act(refresh)
    expect(labels(row('simkl'))).toEqual(['Sign in'])
    expect(sites.signIn).not.toHaveBeenCalled()
    await act(async () => { button(row('simkl'), 'Sign in')!.click() })
    expect(sites.signIn).toHaveBeenCalledExactlyOnceWith('simkl')
    expect(open).toHaveBeenCalledOnce()
  })

  test('an expired FKN sign-in opens the tracker window even on a browser with the extension', async () => {
    const { status, statuses } = fakeStatus()
    statuses.record('anilist', 'signed-out', NOW)
    const sites = { ...fakeSites(['anilist']), usesAccount: (site: TrackerSite) => site === 'anilist' }
    const { row } = render({ status, sites, backend: 'extension' })
    expect(labels(row('anilist'))).toEqual(['Sign in'])
    await act(async () => { button(row('anilist'), 'Sign in')!.click() })
    expect(sites.signIn).toHaveBeenCalledWith('anilist')
  })

  test.each(['extension', 'cloud'] as const)('a saved sign-in on %s signs out on this device only', async backend => {
    const sites = { ...fakeSites(['anilist']), usesAccount: (site: TrackerSite) => site === 'anilist' }
    const { row } = render({ sites, backend, status: signedInTo('anilist') })
    expect(labels(row('anilist'))).toEqual(['Sign out'])
    await act(async () => { button(row('anilist'), 'Sign out')!.click() })
    expect(row('anilist').querySelector('.confirm p')!.textContent).toBe('Sign out of AniList on this device?')
    await act(async () => { button(row('anilist'), 'Yes, sign out')!.click() })
    expect(sites.signOut).toHaveBeenCalledWith('anilist', backend)
  })

  test.each(TRACKERS)('%s offers Sign in and no Sign out', async (site, title) => {
    const { row, sites } = signedOut(site)
    expect(chip(row(site))).toBe('Signed out')
    expect(labels(row(site))).toEqual(['Sign in'])
    expect(button(row(site), `Sign out of ${title}`)).toBeFalsy()

    await act(async () => { button(row(site), 'Sign in')!.click() })
    expect(sites.signIn).toHaveBeenCalledWith(site)
  })

  test.each(TRACKERS)('%s with the extension links to the site to sign in there, and offers nothing to press', (site, _title, host) => {
    const { row } = signedOut(site, 'extension')
    expect(chip(row(site))).toBe('Signed out')
    expect(labels(row(site))).toEqual([])
    expect(row(site).querySelector('.actions a')?.getAttribute('href')).toBe(`https://${host}`)
    expect(row(site).querySelector('.actions a')?.textContent).toBe(`Open ${host}`)
  })

  // the row's Log in and Settings' Sign in come from the same answer: the tracker's SIGNED_OUT, which
  // the row draws and recordTrackerAnswers keeps for Settings
  test.each(TRACKERS)('%s: the tracking row offers Log in where Settings offers Sign in, from one answer', (site, title) => {
    const answers: CompactAnswer[] = [
      { state: 'SIGNED_OUT', candidates: [], tracker: { id: site, name: title, canWrite: false, scoreScale: 'POINT_10' }, entry: null },
      { state: 'NOT_LISTED', candidates: [], tracker: { id: 'stub', name: 'Stub', canWrite: true, scoreScale: 'POINT_100' }, entry: null },
    ]
    const { status, statuses } = fakeStatus()
    statuses.record(site, 'signed-in', NOW - HOUR)
    recordTrackerAnswers(answers, statuses, connected => connected === site)

    const tracking = mount(withIntl(
      <TrackingCompact
        tracking={{ summary: null, disagreements: [], answers }}
        episodeCount={12}
        onSaveFields={async () => []}
        onRemove={async () => []}
        signIns={{ [site]: async () => 'closed' }}
        prefs={{ targets: {}, expanded: true }}
        onPrefs={() => {}}
      />,
    ))
    hosts.push(tracking)
    const { row } = render({ status, sites: fakeSites([site]) })

    expect(tracking.querySelector(`[aria-label="Log in to ${title}"]`)?.textContent).toBe('Log in')
    expect(chip(row(site))).toBe('Signed out')
    expect(labels(row(site))).toEqual(['Sign in'])
  })

  // the real sign in remembers `authed` as signed in (rememberSignIn), the real sign out disconnects and
  // remembers signed out (signOutOfSite)
  test.each(TRACKERS)('%s: a sign in that lands offers Sign out again, and that sign out leaves it not connected', async (site, title) => {
    const { status, statuses } = fakeStatus()
    statuses.record(site, 'signed-out', NOW)
    const base = fakeSites([site])
    const sites: AccountsProps['sites'] = {
      ...base,
      signIn: vi.fn(async (signingIn: TrackerSite) => {
        const outcome = await base.signIn(signingIn)
        statuses.record(statusSite(signingIn), 'signed-in', NOW)
        return outcome
      }),
      signOut: vi.fn(async (signingOut: TrackerSite, backend: FknBackend) => {
        await base.signOut(signingOut, backend)
        statuses.record(statusSite(signingOut), 'signed-out', NOW)
      }),
    }
    const { row } = render({ status, sites })

    await act(async () => { button(row(site), 'Sign in')!.click() })
    await flush()
    expect(chip(row(site))).toBe('Signed in')
    expect(labels(row(site))).toEqual(['Sign out'])

    await act(async () => { button(row(site), 'Sign out')!.click() })
    await act(async () => { button(row(site), 'Yes, sign out')!.click() })
    await flush()
    expect(sites.signOut).toHaveBeenCalledWith(site, 'cloud')
    expect(sites.isConnected(site)).toBe(false)
    expect(statuses.read(site)?.state).toBe('signed-out')
    expect(chip(row(site))).toBe('Not connected')
    expect(labels(row(site))).toEqual(['Sign in'])
    expect(button(row(site), `Sign out of ${title}`)).toBeFalsy()
  })
})

// HOR-1026 (stub in the viewer's language): each line a card writes, pinned before it moved into messages
describe('in English, word for word', () => {
  const note = (row: HTMLElement) => row.querySelector('[role="status"]')!.textContent
  const action = (row: HTMLElement) => row.querySelector('.actions button')!.textContent

  test.each([
    ['authed', 'Signed in to Crunchyroll.'],
    ['closed', 'The sign-in window closed.'],
    ['blocked', 'The browser blocked the sign-in window. Allow pop-ups for this page and try again.'],
    ['unsupported', 'The sign-in window failed'],
  ] as const)('a sign in ending %s says so', async (outcome, said) => {
    const { row } = render({ crunchyroll: { signIn: async () => outcome, signOut: async () => {} } })
    await act(async () => { button(row('crunchyroll'), 'Sign in')!.click() })
    await flush()
    expect(note(row('crunchyroll'))).toBe(said)
  })

  test('a sign in, a sign out and a disconnect each name what they wait on', async () => {
    viewerIn('Asia/Tokyo')
    const pending = () => new Promise<never>(() => {})
    const cloud = render({ status: signedInTo('crunchyroll'), crunchyroll: { signIn: pending, signOut: pending }, prime: { signIn: pending, signOut: pending }, sites: { ...fakeSites([]), signIn: pending } })
    await act(async () => { button(cloud.row('prime'), 'Sign in')!.click() })
    const primeButton = cloud.row('prime').querySelector<HTMLButtonElement>('.actions button')!
    expect(primeButton.textContent).toBe('Signing in...')
    expect(primeButton.disabled).toBe(true)
    expect(primeButton.getAttribute('aria-busy')).toBe('true')
    expect(primeButton.querySelector('svg.spin')).toBeTruthy()
    await act(async () => { button(cloud.row('mal'), 'Sign in')!.click() })
    const malButton = cloud.row('mal').querySelector<HTMLButtonElement>('.actions button')!
    expect(malButton.textContent).toBe('Signing in...')
    expect(malButton.disabled).toBe(true)
    expect(malButton.getAttribute('aria-busy')).toBe('true')
    expect(malButton.querySelector('svg.spin')).toBeTruthy()
    await act(async () => { button(cloud.row('crunchyroll'), 'Sign out')!.click() })
    await act(async () => { button(cloud.row('crunchyroll'), 'Yes, sign out')!.click() })
    expect(action(cloud.row('crunchyroll'))).toBe('Signing out...')

    const extension = render({ backend: 'extension', sites: { ...fakeSites(['mal']), signOut: pending } })
    await act(async () => { button(extension.row('mal'), 'Disconnect')!.click() })
    expect(extension.row('mal').querySelector('.confirm p')!.textContent).toBe('Disconnect MyAnimeList on this device?')
    await act(async () => { button(extension.row('mal'), 'Yes, disconnect')!.click() })
    expect(action(extension.row('mal'))).toBe('Disconnecting...')
  })

  test('a sign out that failed says what went wrong and what to do', async () => {
    const failing = async () => { throw new Error('FKN did not answer') }
    const { row } = render({ status: signedInTo('crunchyroll', 'anilist'), crunchyroll: { signIn: async () => 'authed', signOut: failing }, sites: { ...fakeSites(['anilist']), signOut: failing } })
    for (const site of ['crunchyroll', 'anilist']) {
      await act(async () => { button(row(site), 'Sign out')!.click() })
      await act(async () => { button(row(site), 'Yes, sign out')!.click() })
      await flush()
    }
    expect(note(row('crunchyroll'))).toBe('Could not sign out of Crunchyroll: FKN did not answer. Try again.')
    expect(note(row('anilist'))).toBe('Could not finish signing out of AniList: FKN did not answer. Sign in and out again to retry.')
  })

  test('Netflix, and a site while the extension is not known yet', () => {
    expect(render().row('netflix').textContent).toBe('Needs the FKN browser extension.')
    expect(render({ backend: 'extension' }).row('netflix').textContent).toBe('Open netflix.com')
    expect(render({ backend: undefined }).row('crunchyroll').textContent).toBe('Loading...')
  })
})
