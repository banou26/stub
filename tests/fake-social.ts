import type { LiveActivity, LiveActivityState, PublishingState } from '@banou/social'

// What tests/settings.spec.ts and tests/read-page.spec.ts build @banou/social with in place of @fkn/lib/packages. FKN
// never answers there, so a real connection would wait forever: here Social's package is installed for stub once
// SPEC_SOCIAL_KEY or SPEC_SOCIAL_LIVE_KEY in this browser's storage holds a state, and answers with it. An ask for posts
// is allowed at once; one for live activity is asked, as Social answers until the viewer allows it there, which a spec
// does by writing SPEC_SOCIAL_LIVE_KEY. A stop turns either off. Each live activity set, and each clear as null, is kept
// in the page's `specActivities`, in order.

export const SPEC_SOCIAL_KEY = 'spec.social'
export const SPEC_SOCIAL_LIVE_KEY = 'spec.social.live'

const read = <T>(key: string): T | null => JSON.parse(localStorage.getItem(key) ?? 'null')
const write = <T>(key: string, state: T): T => {
  localStorage.setItem(key, JSON.stringify(state))
  return state
}
const installed = () => Boolean(read(SPEC_SOCIAL_KEY) || read(SPEC_SOCIAL_LIVE_KEY))
const sent = (activity: LiveActivity | null) => {
  ((globalThis as { specActivities?: (LiveActivity | null)[] }).specActivities ??= []).push(activity)
  return { ok: true }
}

export const install = async (uri: string) => {
  if (!read(SPEC_SOCIAL_KEY)) write<PublishingState>(SPEC_SOCIAL_KEY, { state: 'off' })
  if (!read(SPEC_SOCIAL_LIVE_KEY)) write<LiveActivityState>(SPEC_SOCIAL_LIVE_KEY, { state: 'off' })
  return { uri }
}

export const connect = async () => {
  if (!installed()) throw Object.assign(new Error('not installed'), { code: 'not-installed' })
  return {
    remote: {
      hello: async () => ({ protocol: 3, min: 1 }),
      publishing: async () => read<PublishingState>(SPEC_SOCIAL_KEY) ?? { state: 'off' },
      allowPublishing: async ({ kinds }: { kinds: string[] }) => write<PublishingState>(SPEC_SOCIAL_KEY, { state: 'allowed', kinds }),
      stopPublishing: async () => write<PublishingState>(SPEC_SOCIAL_KEY, { state: 'off' }),
      publish: async () => ({ ok: true, id: 'spec' }),
      liveActivity: async () => read<LiveActivityState>(SPEC_SOCIAL_LIVE_KEY) ?? { state: 'off' },
      allowLiveActivity: async () => read<LiveActivityState>(SPEC_SOCIAL_LIVE_KEY)?.state === 'allowed' ? { state: 'allowed' } : write<LiveActivityState>(SPEC_SOCIAL_LIVE_KEY, { state: 'asked' }),
      stopLiveActivity: async () => write<LiveActivityState>(SPEC_SOCIAL_LIVE_KEY, { state: 'off' }),
      setActivity: async (activity: LiveActivity) => sent(activity),
      clearActivity: async () => sent(null),
    },
    closed: new Promise<void>(() => {}),
  }
}
