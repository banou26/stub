import type { AccountsProps } from './accounts'

import { attachFrame, fetch } from '@fkn/lib'

import { checkSettings } from '../../settings-account'
import { isAccountTracker } from '../../tracking/account-trackers'
import { firstPermissions } from '../../tracking/permission-batch'
import { clearCloudCookies } from '../../sources/cloud-sign-out'
import { PRIME_DOMAINS, primeSignedIn, primeSignInUrl, primeSiteFor } from '../../sources/amazon/session'
import { viewerCountry } from '../../sources/country'
import { checkCrunchyroll } from '../../sources/crunchyroll/sign-in-check'
import { signInThroughWindow } from '../../sources/login-window'
import { checkAccountSession, isSiteConnected, readSiteStatus, requestTrackerLists, retryTrackerPermission, signInToCrunchyroll, signInToTapas, signOutOfCrunchyroll, signOutOfSite, trackerSignInChoices, trackerSignIns, usesAccountSession, watchSite } from '../../tracking/site-sessions'
import { createRefresh, rememberSignIn, siteStatuses } from '../../tracking/site-status'
import { mountHiddenFrame } from '../../utils/hidden-frame'

/** What Crunchyroll's card in Settings reaches: the Log in of its tracker's chip, which turns its tracking on, and its sign out. */
export const crunchyroll: AccountsProps['crunchyroll'] = {
  signIn: signInToCrunchyroll,
  signOut: signOutOfCrunchyroll,
}

/** What Prime Video's card in Settings reaches: the viewer's country's sign-in window, and the cookies a sign out removes. */
export const prime: AccountsProps['prime'] = {
  signIn: () => signInThroughWindow({ url: primeSignInUrl(primeSiteFor(viewerCountry())), domains: PRIME_DOMAINS, isSignedIn: primeSignedIn })
    .then(rememberSignIn(siteStatuses, 'prime')),
  signOut: () => clearCloudCookies(PRIME_DOMAINS).then(() => siteStatuses.recordSignOut('prime')),
}

/** Shared sign-in actions for trackers and Tapas in Settings. */
export const sites: AccountsProps['sites'] = {
  choosing: trackerSignInChoices.choosing,
  isConnected: isSiteConnected,
  requestLists: requestTrackerLists,
  usesAccount: usesAccountSession,
  checkAccount: checkAccountSession,
  syncSignIn: trackerSignInChoices.sync,
  watchSignInChoice: (site, listener) => isAccountTracker(site) ? trackerSignInChoices.watch(listener) : undefined,
  retryPermission: site => firstPermissions.deferred(site) ? () => retryTrackerPermission(site) : undefined,
  watchPermission: firstPermissions.watch,
  watch: watchSite,
  signIn: site => site === 'tapas' ? signInToTapas() : trackerSignIns[site]!(),
  signOut: signOutOfSite,
}

/** The remembered sign-in states, and Crunchyroll's check of its own. */
export const status: AccountsProps['status'] = {
  read: readSiteStatus,
  watch: siteStatuses.watch,
  refresh: createRefresh(siteStatuses, async (_site, backend) => {
    if (firstPermissions.unasked('cr') || await firstPermissions.before('cr') === false) throw Error('Website permission deferred')
    return checkCrunchyroll(backend, { attach: attachFrame, mount: () => mountHiddenFrame('Sign-in check'), fetch })
  }),
}

/** Settles once the FKN account's settings step has run, with the edits this page made. */
export const settingsSaved = checkSettings
