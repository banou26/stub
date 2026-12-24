import type { InstalledPackage } from '@fkn/lib/packages'

export const CANDIDATE_KEY = 'stub.interface.candidate'
export const INTERFACE_KEY = 'stub.interface'
export const PAPER = { uri: 'builtin:paper', name: 'Paper', version: '1', installedAt: 0 } as const
export const STUB_ID = 'fkn:app:173elff365hgaijng4mufbd4zo6lypfskb3zdd5jkpgd4hj4ovjjq'
export type Choice = InstalledPackage

/** A stored preference is only a pin. All details, including the name, come from FKN on each mount. */
export const samePin = (a: Choice, b: Choice) =>
  a.uri === b.uri && a.version === b.version && a.installedAt === b.installedAt && a.temporary === b.temporary
  && (!a.appId || a.appId === b.appId)

export const permitted = (item: Choice) => item.appId !== STUB_ID
  && /^(npm|https):\S+$/.test(item.uri)
  && !/^(npm:@banou\/stub|https:(stub|anime|movies|series)\.fkn\.app)(@|$)/i.test(item.uri)

const sandbox = (page: URL) => page.protocol === 'https:' && !page.port && !page.username && !page.password
  && /^[a-z0-9]{2,63}\.sdbx\.app$/.test(page.hostname)

// FKN can load a newly installed package through its mount page on the caller's
// tenant. Check the enclosed package before navigation and again after mounting.
export function separateTenant(address: string, here: string) {
  let target = URL.parse(address)
  if (!target || !sandbox(target)) return false
  if (target.origin === here) {
    if (target.pathname !== '/__sdbx__/mount.html') return false
    const destinations = target.searchParams.getAll('address')
    if (destinations.length !== 1) return false
    target = URL.parse(destinations[0]!)
    if (!target || !sandbox(target) || target.origin === here) return false
  }
  // A signed app can have sibling policy origins for the same app.
  return target.hostname.split('.')[0]!.slice(1) !== '0a' + STUB_ID.slice('fkn:app:'.length)
}

export const canKeep = (item: Choice) => !item.temporary && !!item.version && (item === PAPER || permitted(item))

export function savedChoice(device: string): Choice | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(INTERFACE_KEY) ?? 'null')
    if (!device || saved?.device !== device) return
    const item = saved.pin as Choice
    if (samePin(PAPER, item)) return PAPER
    if (canKeep(item)) return item
  } catch { /* unavailable storage or obsolete preference */ }
}

export function setChoice(device: string, pin?: Choice) {
  if (!pin) {
    if (savedChoice(device)) localStorage.removeItem(INTERFACE_KEY)
  } else if (device && canKeep(pin)) {
    localStorage.setItem(INTERFACE_KEY, JSON.stringify({ device, pin }))
  }
}
