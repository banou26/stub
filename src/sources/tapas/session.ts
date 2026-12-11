// Where stub reads the Tapas chapters the viewer's own account opens, and how its two windows tell that the viewer
// logged in there or unlocked a chapter. Import free apart from types and ./address.ts, which imports nothing, so the
// wiring takes these as they are and a test pins them.

import type { AuthAdapter } from '@banou/fkn-3p-auth'
import type { AttachCookies, Frame } from '@fkn/lib'

import { chapterOf, originUrl } from './address'

export const TAPAS_ORIGIN = originUrl

/** `attachFrame`'s domains for the session frame, which runs stub's page script (./session-page.ts) on tapas.io alone. */
export const TAPAS_DOMAINS = ['tapas.io']

/**
 * `attachFrame`'s domains for both windows, the log in and the unlock: tapas.io, and the two other ways Tapas's log in
 * page offers, Facebook and Google, through tapas.io's own `/social/` paths (measured signed out, 2026-12-12). No code
 * of stub's runs in either window, so neither asks a card, Google's log in included.
 */
export const TAPAS_WINDOW_DOMAINS = ['tapas.io', 'www.facebook.com', 'accounts.google.com']

/** What a sign out clears: tapas.io's cookies, where Tapas keeps its log in; Facebook's and Google's are left. */
export const TAPAS_SIGN_OUT_DOMAINS = ['tapas.io']

/** The page the session frame holds: on the cloud an empty page FKN presents at tapas.io, nothing loaded from the site. */
export const TAPAS_SESSION_URL = `${originUrl}/`

/** Stub's words on FKN's card when the session frame asks to run on tapas.io. @fkn/lib refuses a reason over 100 characters. */
export const TAPAS_REASON = 'Read the Tapas chapters your account can open, with your own tapas.io session'

/**
 * The header's Log in, the computer's button and the phone's link alike, on every page signed out, the log in page's
 * own included, and on no page logged in (2026-12-12).
 */
export const GUEST_MARKER = '[data-tiara-action-name="login_click"]'

/** A picture of the episode, which a page lists only where Tapas opened the episode (2026-12-12). */
export const PICTURE_MARKER = 'img.content__img'

/** The page's own episode, named on its element, `<div id="episode-<id>" ... data-ep-id="<id>">`. */
export const episodeMarker = (episode: string) => `[data-ep-id="${episode}"]`

/**
 * Whether the log in window's page is logged in on the asked episode: no header Log in, and the episode named. Two
 * free reads, so the poll never prompts. Logged in, a page Tapas filters names its episode too, so the window ends on
 * the log in whether or not the account unlocked the episode.
 */
export const tapasLoggedIn = async (login: Frame, episode: string): Promise<boolean> =>
  !(await login.locator(GUEST_MARKER).exists()) && await login.locator(episodeMarker(episode)).exists()

/**
 * Whether the unlock window's page is the asked episode with its pictures, as Tapas loads it again after its own
 * "Unlock episode" and "Yes" (2026-12-12). Two free reads; nothing is pressed for the viewer.
 */
export const tapasUnlocked = async (page: Frame, episode: string): Promise<boolean> =>
  await page.locator(episodeMarker(episode)).exists() && await page.locator(PICTURE_MARKER).exists()

export type TapasWindowOptions = { cookies?: AttachCookies, pollMs?: number, readTimeoutMs?: number }

const episodeOf = (id: string) => {
  const chapter = chapterOf(id)
  if (!chapter) throw new Error(`Tapas has no episode ${id}`)
  return chapter
}

// as Trakt's window: no jar unless asked, so login-window.ts picks the browser's own under the extension
const tapasWindow = (
  id: string,
  entryUrl: string,
  isSignedIn: (frame: Frame) => Promise<boolean>,
  { cookies, pollMs, readTimeoutMs }: TapasWindowOptions,
): AuthAdapter => ({
  id,
  entryUrl,
  domains: [...TAPAS_WINDOW_DOMAINS],
  // above the extension's 5 s bridge timeout, as Trakt's window
  readTimeoutMs: readTimeoutMs ?? 8_000,
  ...cookies === undefined ? {} : { cookies },
  ...pollMs === undefined ? {} : { pollMs },
  isSignedIn: frame => isSignedIn(frame),
})

/**
 * The `AuthAdapter` `signInWithAdapter` opens for a chapter Tapas did not open, by its id
 * (`en.solo_leveling_comic-2099909`): Tapas's log in page, `https://tapas.io/account/signin?from=<the episode's page>`,
 * where the page's own Log in leads, ending once `tapasLoggedIn`. It asks no permission and runs no code in the window.
 * Throws for an id naming no episode.
 */
export const createTapasLoginAdapter = (id: string, options: TapasWindowOptions = {}): AuthAdapter => {
  const { episode, address } = episodeOf(id)
  return tapasWindow('tapas-login', `${originUrl}/account/signin?from=${address}`, frame => tapasLoggedIn(frame, episode), options)
}

/**
 * The `AuthAdapter` `signInWithAdapter` opens for a chapter Tapas still did not open logged in, by its id: the
 * episode's own page, where Tapas offers its own "Unlock episode", ending once `tapasUnlocked`. It asks no permission,
 * runs no code in the window and presses nothing there. Throws for an id naming no episode.
 */
export const createTapasUnlockAdapter = (id: string, options: TapasWindowOptions = {}): AuthAdapter => {
  const { episode, address } = episodeOf(id)
  return tapasWindow('tapas-unlock', address, frame => tapasUnlocked(frame, episode), options)
}
