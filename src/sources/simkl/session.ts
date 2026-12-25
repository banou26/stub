import type { Frame } from '@fkn/lib'

export const SIMKL_ORIGIN = 'https://simkl.com'
export const SIMKL_DOMAINS = ['simkl.com']
export const SIMKL_SIGN_OUT_DOMAINS = [...SIMKL_DOMAINS, 'passport.simkl.com']
export const SIMKL_LOGIN_URL = SIMKL_ORIGIN + '/my/'
// A public HTML document on the same site, with no list or viewer data in its address.
export const SIMKL_SESSION_URL = SIMKL_ORIGIN + '/anime/1990194/sousou-no-frieren?noHead=1&noTableHead=probe'

/** The sign-in window comes back from Passport to the viewer's profile. */
export const simklSignedIn = async (login: Frame): Promise<boolean> => {
  // url() stays at /my/. Wait for the profile before asking for the live
  // address so we never request the address of an intermediate sign-in page.
  if (!await login.locator('.simklprofileheadcontentnametext').exists()) return false
  const shown = await login.currentUrl()
  if (!shown) return false
  const url = new URL(shown)
  return url.origin === SIMKL_ORIGIN && /^\/[1-9]\d*\/?$/.test(url.pathname)
}
