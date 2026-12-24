import type { Access, ActivitySession, LiveActivity, Social } from '@banou/social'

import { NO_SOCIAL_ACCESS } from '../../social-access'

/** Social answering that live activity is allowed. */
export const ALLOWED = { ...NO_SOCIAL_ACCESS, activity: true }

/**
 * Social's live activity as `@banou/social` hands it to a page, for a test to read: each set that reaches Social in
 * order, an activity or nothing as null, where a session showing nothing sends no null, as the library's does; the
 * sessions made and ended; and the access, told to each listener in a microtask as the library reads it, then at each
 * `tell`, and read with `access` (counted in `reads`) as it stands, which `answer` changes without telling anyone, as
 * Social coming back does in a hidden page or over a package with no watch (@banou/social 0.1.2). `reset` starts it
 * over with `first` as the access.
 */
export const fakeLive = (first: Access = ALLOWED) => {
  const listeners = new Set<(access: Access) => void>()
  const state = { access: first, sets: [] as (LiveActivity | null)[], sessions: 0, ended: 0, listens: 0, reads: 0 }
  const calls: Pick<Social, 'activity' | 'onAccess' | 'access'> = {
    activity: (): ActivitySession => {
      state.sessions++
      let shows = false
      let over = false
      const set = (activity: LiveActivity | null) => {
        if (over || (activity === null && !shows)) return
        shows = activity !== null
        state.sets.push(activity)
      }
      return {
        set,
        end: () => {
          if (over) return
          set(null)
          over = true
          state.ended++
        },
      }
    },
    onAccess: listener => {
      state.listens++
      listeners.add(listener)
      queueMicrotask(() => { if (listeners.has(listener)) listener(state.access) })
      return () => { listeners.delete(listener) }
    },
    access: async () => {
      state.reads++
      return state.access
    },
  }
  return Object.assign(state, {
    calls,
    listening: () => listeners.size,
    answer: (access: Access) => {
      state.access = access
    },
    tell: (access: Access) => {
      state.access = access
      for (const listener of listeners) listener(access)
    },
    reset: (access: Access = ALLOWED) => {
      listeners.clear()
      Object.assign(state, { access, sets: [], sessions: 0, ended: 0, listens: 0, reads: 0 })
    },
  })
}

/** The one a test file mocks `src/social`'s `social` with. */
export const live = fakeLive()
