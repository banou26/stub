// Tapas's episode pages as a logged in account gets them, MADE from the pages recorded signed out
// (tests/fixtures/tapas/pages/README.md): no logged in page was ever recorded. What a made page changes is what the
// owner's own look at a logged in Tapas found (2026-12-12): `isSignedIn: true` in the settings block and no header Log
// in, an episode the account has not unlocked still filtered and naming itself, and one it unlocked listing its pictures
// with `data-is-rental="true"`. The email, the user id and the name are made here, so a test can look for each of them
// in what leaves the page.
import { readFileSync } from 'node:fs'

export const fixture = (name: string) => readFileSync(new URL(`../../../fixtures/tapas/pages/${name}`, import.meta.url), 'utf-8')

export const EPISODE_0_PAGE = fixture('solo-leveling-2095753.html')
export const EPISODE_4_PAGE = fixture('solo-leveling-2099909.html')

export const EMAIL = 'reader@example.org'
export const USER_ID = '4242'
export const NAME = 'Madeup Reader'

// the header's two Log in controls, as recorded on both pages, through the phone link's closing tag
const LOG_IN = /<div class="top-nav-button-wrapper hidden-mobile">[\s\S]*?class="sp-ico-nav-login"><\/i><\/a>\s*<\/div>/

const swapped = (page: string, from: string | RegExp, to: string) => {
  const made = page.replace(from, to)
  if (made === page) throw new Error(`the recorded page has no ${from}`)
  return made
}

/** `page` as the account gets it logged in; `rental` marks the episode one the account unlocked. */
export const loggedIn = (page: string, { rental = false } = {}) => {
  const swaps: [string | RegExp, string][] = [
    ['uname   : \'__anonymous__\',', `uname   : '${NAME}',`],
    ['email : \'\',', `email : '${EMAIL}',`],
    ['isSignedIn: false,', 'isSignedIn: true,'],
    ['userId: -1,', `userId: ${USER_ID},`],
    [LOG_IN, `<div class="top-nav-profile"><a href="/${NAME.replace(' ', '')}" class="top-nav-profile-name">${NAME}</a></div>`],
    ...rental ? [['data-is-rental="false"', 'data-is-rental="true"'] as [string, string]] : [],
  ]
  return swaps.reduce((made, [from, to]) => swapped(made, from, to), page)
}

/** `page` with its settings block saying nothing of a log in. */
export const silent = (page: string) => swapped(page, /\n\s*isSignedIn: \w+,/, '')
