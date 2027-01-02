import type { Access, Capability, LiveActivity, Want } from '@banou/social'

import { NO_SOCIAL_ACCESS as NOTHING } from './social-access'

// What tests/settings.spec.ts and tests/read-page.spec.ts build @banou/social with in place of @fkn/lib/packages. FKN
// never answers there, so a real connection would wait forever: here Social's package is installed for stub once
// SPEC_SOCIAL_KEY in this browser's storage holds an access, and answers with it. An ask for posts is allowed at once;
// one for live activity is asked, as Social answers until the viewer allows it there, which a spec does by writing
// SPEC_SOCIAL_KEY. A stop takes either away. A watch is told the access at once, then each change of SPEC_SOCIAL_KEY
// within WATCH_MS, the spec's own writes included, as Social tells an answer given in this browser at once.
// Social's popup never opens: its address is kept in the page's `specPopups`, and it closes at once, as a viewer
// closing it unanswered. Each change of what a live activity session shows, an activity or nothing as null, is kept
// in the page's `specActivities`, in order: as Social, a set equal to what shows changes nothing, and none shows while
// live activity is not allowed.

export const SPEC_SOCIAL_KEY = 'spec.social'

// a write in the page itself fires no storage event there, so a watch reads the storage again this often
const WATCH_MS = 100

const read = (): Access | null => JSON.parse(localStorage.getItem(SPEC_SOCIAL_KEY) ?? 'null')
const write = (access: Access) => {
  localStorage.setItem(SPEC_SOCIAL_KEY, JSON.stringify(access))
  return access
}
const kept = <T>(name: 'specActivities' | 'specPopups', value: T) => {
  ((globalThis as unknown as Record<string, T[] | undefined>)[name] ??= []).push(value)
}

const open = window.open.bind(window)
window.open = (url, ...rest) => {
  if (!String(url).startsWith('https://social.fkn.app/')) return open(url, ...rest)
  kept('specPopups', new URL(String(url)).pathname)
  return { closed: true, close: () => {} } as unknown as Window
}

// what each session shows, by its id
const shown = new Map<string, string>()
const show = (session: string, activity: LiveActivity | null) => {
  const access = read()
  const next = activity && access?.ready && access.activity ? JSON.stringify(activity) : undefined
  if (next === shown.get(session)) return
  if (next === undefined) shown.delete(session)
  else shown.set(session, next)
  kept('specActivities', next === undefined ? null : activity)
}

const changed = (change: (access: Extract<Access, { ready: true }>) => Access) => {
  const access = read() ?? NOTHING
  return access.ready ? write(change(access)) : access
}

// what serveWidget, which stub never calls, imports
export const onConnect = () => () => {}

export const install = async (uri: string) => {
  if (!read()) write(NOTHING)
  return { uri }
}

export const connect = async () => {
  if (!read()) throw Object.assign(new Error('not installed'), { code: 'not-installed' })
  return {
    remote: {
      access: async () => read() ?? NOTHING,
      watch: async (told: (access: Access) => void) => {
        let last = ''
        const look = () => {
          const now = read() ?? NOTHING
          const said = JSON.stringify(now)
          if (said === last) return
          last = said
          told(now)
        }
        queueMicrotask(look)
        const every = setInterval(look, WATCH_MS)
        return async () => clearInterval(every)
      },
      friendLinks: async () => {
        const access = read()
        if (!access?.ready || !access.friendLinks?.includes('anilist.co')) return { ok: false, reason: 'not-allowed' }
        const names = (window as { specFriendNames?: string[] }).specFriendNames ?? ['Lex']
        return { ok: true, friends: names.map(displayName => ({
          name: displayName.toLowerCase(), displayName, links: ['https://anilist.co/user/lex/animelist'],
        })) }
      },
      ask: async ({ posts, activity, friendLinks }: Want) => changed(access => {
        const asked = new Set(access.asked)
        if (posts) asked.delete('posts')
        if (activity && !access.activity) asked.add('activity')
        if (friendLinks?.length) asked.add('friendLinks')
        return { ...access, ...posts ? { posts } : {}, asked: [...asked] }
      }),
      stop: async (what: Capability[]) => changed(access => ({
        ...access,
        ...what.includes('posts') ? { posts: [] } : {},
        ...what.includes('activity') ? { activity: false } : {},
        ...what.includes('friendLinks') ? { friendLinks: [] } : {},
        asked: access.asked.filter(one => !what.includes(one)),
      })),
      post: async () => ({ ok: true, id: 'spec' }),
      activity: async (session: string, activity: LiveActivity | null) => show(session, activity),
      presence: async () => ({ people: [], pictures: {}, hear: async () => {}, joined: async () => {}, left: async () => {}, end: async () => {} }),
    },
    closed: new Promise<void>(() => {}),
  }
}
