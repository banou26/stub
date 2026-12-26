import { DAY_MS } from '../../utils/release-date'
import { deviceKey, episodeCandidates, episodeNotice, type Schedule, type Work } from './episode-alerts'

export const EPISODE_ALERTS_KEY = 'stub.episode-alerts'
export const EPISODE_TIMES_KEY = 'stub.episode-times'

export const websiteAlertsOn = () => {
  try { return localStorage.getItem(EPISODE_ALERTS_KEY) === 'on' } catch { return false }
}

export const disableWebsiteAlerts = () => {
  localStorage.removeItem(EPISODE_ALERTS_KEY)
  localStorage.removeItem(EPISODE_TIMES_KEY)
}

type Notice = ReturnType<typeof episodeNotice>

// A narrow scope keeps the notification worker independent of the app and its player.
export const notificationWorker = async (): Promise<ServiceWorker> => {
  const registration = await navigator.serviceWorker.register('/episode-alerts-sw.js', { scope: '/episode-alerts' })
  const worker = registration.active ?? registration.installing ?? registration.waiting
  if (!worker) throw Error('No notification worker')
  if (worker.state !== 'activated') await new Promise<void>((resolve, reject) => {
    const end = (success: boolean) => {
      worker.removeEventListener('statechange', changed)
      clearTimeout(timer)
      if (success) resolve()
      else reject(Error('Notification worker unavailable'))
    }
    const changed = () => {
      if (worker.state === 'activated' || worker.state === 'redundant') end(worker.state === 'activated')
    }
    const timer = setTimeout(() => end(false), 10_000)
    worker.addEventListener('statechange', changed)
  })
  return worker
}

const sendToWorker = (worker: ServiceWorker, notice: Notice) => {
  const { port1, port2 } = new MessageChannel()
  return new Promise<boolean>(resolve => {
    const done = (shown: boolean) => {
      clearTimeout(timer)
      port1.close()
      resolve(shown)
    }
    // A lost reply is ambiguous. Retry only a known refusal.
    const timer = setTimeout(() => done(true), 10_000)
    port1.onmessage = event => done(event.data === true)
    try { worker.postMessage(notice, [port2]) } catch { done(false) }
  })
}

type Times = Record<string, number>
const readTimes = (now: number): Times => {
  try {
    const stored: Times = JSON.parse(localStorage.getItem(EPISODE_TIMES_KEY) ?? '{}')
    return Object.fromEntries(Object.entries(stored).filter(([key, at]) =>
      /^[a-f0-9]{64}$/.test(key) && typeof at === 'number' && Number.isSafeInteger(at) && now - Math.abs(at) < DAY_MS))
  } catch { return {} }
}

/**
 * The open tab and the extension's short-lived page share only episode codes and times.
 * Positive times are scheduled, negative times are delivery receipts. A fresh list must
 * still name the title and confirm that the episode is out and unwatched.
 */
export const websiteAlerts = (
  format: (episode: number) => string,
  allowed: () => Promise<boolean>,
) => {
  let generation = 0
  const update = async (rows: readonly Work[], stored: Schedule, now: number, partial = false) => {
    const current = ++generation
    const valid = () => current === generation && websiteAlertsOn()
    if (!valid()) return
    const candidates = await Promise.all(Array.from(episodeCandidates(rows, stored, now), async entry =>
      ({ ...entry, key: await deviceKey(entry.id) })))
    await navigator.locks.request(EPISODE_TIMES_KEY, async () => {
      if (!valid()) return
      const times = readTimes(now)
      const keep = new Set<string>()
      let worker: ServiceWorker | undefined
      const save = () => {
        const value = JSON.stringify(times)
        if (localStorage.getItem(EPISODE_TIMES_KEY) !== value) localStorage.setItem(EPISODE_TIMES_KEY, value)
      }
      for (const { key, episode, at, uri, title, released } of candidates) {
        const previous = times[key]
        if (previous && previous < 0) continue
        if (at === undefined && (!previous || previous > now)) continue
        keep.add(key)
        if (at !== undefined && at > now) {
          times[key] = at
        } else if (previous && released) {
          worker ??= await notificationWorker()
          if (!valid() || !await allowed() || !valid()) return
          // Reserve before handing off. Closing the sending tab can lose the worker's reply.
          times[key] = -now
          save()
          const shown = await sendToWorker(worker, episodeNotice(key, uri, title, format(episode)))
          if (!websiteAlertsOn()) return
          if (!shown) times[key] = previous
          if (current !== generation) { save(); return }
        }
      }
      if (!partial) for (const [key, at] of Object.entries(times)) if (at > 0 && !keep.has(key)) delete times[key]
      save()
    })
  }
  return {
    clear: () => { generation++ },
    update: (...args: Parameters<typeof update>) => update(...args).catch(() => {}),
  }
}
