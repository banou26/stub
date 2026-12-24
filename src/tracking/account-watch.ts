// The page's half of the stub tracker's account link: the worker hears of an account change itself, but
// cannot see the page start, go back online or come into view, so the page tells it. Import free, so a
// test hands it a fake page.

type Target = { addEventListener: (type: string, listener: () => void) => void }

/** How often other devices' account files should be checked while the page is visible. */
export const REFRESH_MS = 3 * 60_000

/**
 * Tells the worker to check the account at once and on every return online, and to refresh when the
 * page comes back into view and every `intervalMs` while it stays in view. Use `periodic` when
 * the timer should do less than an actual return to the page.
 */
export const watchTrackerAccount = ({
  check,
  focused,
  periodic = focused,
  page = globalThis as unknown as Target,
  document: doc = globalThis.document,
  intervalMs = 60_000,
}: {
  check: () => Promise<unknown>
  focused: () => Promise<unknown>
  periodic?: () => Promise<unknown>
  page?: Target
  document?: Target & { visibilityState: string }
  intervalMs?: number
}) => {
  const run = (step: () => Promise<unknown>) => () => { step().catch(error => console.warn('tracking: account link', error)) }
  const visible = () => doc?.visibilityState !== 'hidden'
  const checked = run(check)
  const back = run(focused)
  const tick = run(periodic)

  checked()
  page.addEventListener('online', checked)
  page.addEventListener('focus', back)
  doc?.addEventListener('visibilitychange', () => { if (visible()) back() })
  const timer = setInterval(() => { if (visible()) tick() }, intervalMs)
  return () => clearInterval(timer)
}
