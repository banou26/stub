import type { PublishingState } from '@banou/social'

// What tests/settings.spec.ts builds @banou/social with in place of @fkn/lib/packages. FKN never answers there, so a
// real connection would wait forever: here Social's package is installed for stub once SPEC_SOCIAL_KEY in this
// browser's storage holds a publishing state, and answers with it; an ask is allowed at once and a stop turns it off.

export const SPEC_SOCIAL_KEY = 'spec.social'

const kept = (): PublishingState | null => JSON.parse(localStorage.getItem(SPEC_SOCIAL_KEY) ?? 'null')
const keep = (state: PublishingState) => {
  localStorage.setItem(SPEC_SOCIAL_KEY, JSON.stringify(state))
  return state
}

export const install = async (uri: string) => {
  if (!kept()) keep({ state: 'off' })
  return { uri }
}

export const connect = async () => {
  if (!kept()) throw Object.assign(new Error('not installed'), { code: 'not-installed' })
  return {
    remote: {
      hello: async () => ({ protocol: 2, min: 1 }),
      publishing: async () => kept(),
      allowPublishing: async ({ kinds }: { kinds: string[] }) => keep({ state: 'allowed', kinds }),
      stopPublishing: async () => keep({ state: 'off' }),
      publish: async () => ({ ok: true, id: 'spec' }),
    },
    closed: new Promise<void>(() => {}),
  }
}
