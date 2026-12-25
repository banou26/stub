import type { ListEntry, ListEntryInput, ListItem, Medium, Resolvers, Tracker, TrackerAnswer, TrackerState, Tracking, WriteOutcome } from '../../generated/schema/types.generated'
import type { PageApi, SiteSession, SiteSessionResult } from '../../tracking/site-session'
import type { SimklTitle } from './identity'
import type { SimklLookupContext } from './lookup'
import type { SimklPageApi, SimklReply } from './session-page'

import { forPage, type Said } from '../../i18n/said'
import { trackingId } from '../../tracking/aggregate'
import { answerId, changes, rereads } from '../../tracking/collect'
import { ownList } from '../../tracking/lists'
import { observeList } from '../../tracking/observe-list'
import { simklCapabilities } from './capabilities'
import { planSimklChange, simklMatches } from './changes'
import { simklKeys } from './identity'
import { listEntryOf } from './list-api'
import { lookupSimklTitle } from './lookup'

export type SimklTrackerContext = SimklLookupContext & { session: <Api extends PageApi>(site: string) => SiteSession<Api> }
type Session = SiteSession<SimklPageApi>
type Input = { uri: string, medium?: Medium | null }
type Failure = Exclude<SimklReply<unknown>, { kind: 'data' }>
const SIGN_IN = forPage.formatMessage({ id: 'Sign in to {name}', defaultMessage: 'Sign in to {name}' }, { name: 'Simkl' })
const UNREADABLE = forPage.formatMessage({ id: 'Could not read the list on {name}', defaultMessage: 'Could not read the list on {name}' }, { name: 'Simkl' })
const PAUSED = forPage.formatMessage({ id: 'Too many attempts. Try again in a moment.', defaultMessage: 'Too many attempts. Try again in a moment.' })
const UNSUPPORTED = forPage.formatMessage({ id: 'Unsupported or missing parameters', defaultMessage: 'Unsupported or missing parameters' })
const NOT_SAVED = forPage.formatMessage({ id: 'Did not save', defaultMessage: 'Did not save' })
const CHANGE_ON_SIMKL = forPage.formatMessage({ id: 'Change this episode count on Simkl.', defaultMessage: 'Change this episode count on Simkl.' })
const CHECK_LIST = forPage.formatMessage({ id: 'Check your list on Simkl before trying again.', defaultMessage: 'Check your list on Simkl before trying again.' })
const ACCOUNT_CHANGED = forPage.formatMessage({
  id: 'Your Simkl account changed. Check your list and try again.',
  defaultMessage: 'Your Simkl account changed. Check your list and try again.',
})

const tracker = (viewer?: string, title?: SimklTitle): Tracker => ({
  id: 'simkl', name: 'Simkl', icon: 'https://simkl.com/favicon.ico', color: null,
  signedIn: !!viewer, account: viewer ?? null, canWrite: !!viewer, scoreScale: 'POINT_10',
  ...simklCapabilities(title?.type === 'movies' || !!title?.film, title?.type === 'tv'),
})
const stateOf = (failure: Failure): TrackerState =>
  failure.kind === 'disabled' ? 'NO_ID' : failure.kind === 'signed-out' ? 'SIGNED_OUT' : failure.kind === 'blocked' ? 'PAUSED' : 'ERROR'
const messageOf = (failure: Failure) =>
  failure.kind === 'signed-out' ? SIGN_IN : failure.kind === 'blocked' ? PAUSED : failure.kind === 'changed' ? ACCOUNT_CHANGED : UNREADABLE
const outcome = (state: WriteOutcome['outcome'], error: Said | null, entry: ListEntry | null = null): WriteOutcome[] =>
  [{ tracker: 'simkl', outcome: state, error, entry }]
const refused = (failure: Failure) =>
  outcome(failure.kind === 'signed-out' || failure.kind === 'disabled' ? 'REFUSED' : 'FAILED', messageOf(failure))
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/** Each read is scoped to the connected viewer. Saves are serialized and confirmed by a fresh read. */
export const simklTrackerResolvers = ({
  lookup = lookupSimklTitle, now = Date.now, wait = sleep,
}: { lookup?: typeof lookupSimklTitle, now?: () => number, wait?: (ms: number) => Promise<void> } = {}) => {
  // A sign-in can change on Simkl without a corresponding change in Stub. Keep the viewer
  // for each open subscription only until its next response or until it closes.
  const listeners = new Map<() => void, { viewer?: string }>()
  const refreshAll = () => { for (const refresh of listeners.keys()) refresh() }
  let pausedUntil = 0
  let nextEdit = 0
  let tail: Promise<unknown> = Promise.resolve()

  const ask = async <T>(call: () => Promise<SiteSessionResult<SimklReply<T>>>): Promise<SimklReply<T>> => {
    if (now() < pausedUntil) return { kind: 'blocked', retryAfter: (pausedUntil - now()) / 1000 }
    const result = await call()
    if (result.kind === 'not-connected') return { kind: 'signed-out' }
    const reply = result.response
    if (reply.kind === 'blocked') pausedUntil = now() + (reply.retryAfter ?? 60) * 1000
    return reply
  }

  const readTitle = async (ctx: SimklTrackerContext, session: Session, { uri, medium }: Input): Promise<TrackerAnswer> => {
    const answer = (state: TrackerState, extra: Partial<TrackerAnswer> = {}): TrackerAnswer => ({
      _id: answerId('simkl', uri, medium), tracker: tracker(), state, entry: null, candidates: [], error: null, ...extra,
    })
    const fail = (result: Failure) =>
      answer(stateOf(result), { error: result.kind === 'signed-out' || result.kind === 'disabled' ? null : messageOf(result) })
    try {
      const keys = simklKeys(uri, undefined, medium)
      if (keys.kind === 'ambiguous') return answer('AMBIGUOUS', { candidates: keys.candidates })
      if (keys.kind === 'none' || !(keys.run || keys.direct || keys.show || keys.movie || keys.imdb)) return answer('NO_ID')
      const user = await ask(() => session.call('whoami', null))
      if (user.kind !== 'data') return fail(user)
      const target = await lookup(uri, ctx, medium)
      if (target.kind === 'none') return answer('NO_ID', { tracker: tracker(user.data) })
      if (target.kind === 'ambiguous') return answer('AMBIGUOUS', { tracker: tracker(user.data), candidates: target.candidates })
      const { title } = target
      const result = await ask(() => session.call('item', { viewer: user.data, title }))
      if (result.kind !== 'data') return fail(result)
      const entry = result.data && listEntryOf(user.data, result.data)
      return answer(entry ? 'LISTED' : 'NOT_LISTED', {
        tracker: tracker(user.data, result.data ?? title), entry,
        episodeCount: entry?.episodeCount ?? (title.film || title.type === 'movies' ? 1 : null),
      })
    } catch { return fail({ kind: 'error' }) }
  }

  const readLists = async (session: Session) => {
    try {
      const user = await ask(() => session.call('whoami', null))
      if (user.kind !== 'data') return ownList(tracker(), stateOf(user))
      const items: ListItem[] = []
      for (const type of ['anime', 'movies', 'tv'] as const) {
        const page = await ask(() => session.call('list', { type, viewer: user.data }))
        if (page.kind !== 'data') return ownList(tracker(), stateOf(page))
        items.push(...page.data)
      }
      return ownList(tracker(user.data), 'LISTED', items)
    } catch { return ownList(tracker(), 'ERROR') }
  }

  async function* observe<T>(
    ctx: SimklTrackerContext, read: (session: Session) => Promise<T>, answerOf: (value: T) => { tracker: Tracker, state: TrackerState },
  ) {
    const session = ctx.session<SimklPageApi>('simkl')
    let generation = 0
    const open: { viewer?: string } = {}
    const wakes = changes(wake => {
      const refresh = () => { generation++; wake() }
      const stop = session.onChange(() => { pausedUntil = 0; refresh() })
      listeners.set(refresh, open)
      return () => { stop(); listeners.delete(refresh) }
    }, { signal: ctx.request.signal })
    const next = rereads(wakes, wait)
    try {
      while (!ctx.request.signal.aborted) {
        const version = generation
        const result = await read(session)
        if (ctx.request.signal.aborted) return
        // A disconnect or completed edit can overtake an in-flight response.
        if (version !== generation) {
          if (!await next(false)) return
          continue
        }
        const { state, tracker: { account } } = answerOf(result)
        open.viewer = typeof account === 'string' ? account : undefined
        yield result
        if (!await next(state === 'PAUSED' || state === 'ERROR')) return
      }
    } finally { await wakes.return?.() }
  }

  const write = async (ctx: SimklTrackerContext, { uri, medium }: Input, input: ListEntryInput | 'remove') => {
    if (medium === 'BOOK') return outcome('REFUSED', UNSUPPORTED)
    const session = ctx.session<SimklPageApi>('simkl')
    const displayed = [...listeners.values()].map(open => open.viewer)
    let changed = false
    const stop = session.onChange(() => { changed = true })
    const stale = () => changed || ctx.request.signal.aborted
    const work = tail.then(async () => {
      if (stale()) return outcome('REFUSED', NOT_SAVED)
      const user = await ask(() => session.call('whoami', null))
      if (user.kind !== 'data') return refused(user)
      if (displayed.some(viewer => viewer != null && viewer !== user.data)) {
        refreshAll()
        return outcome('REFUSED', ACCOUNT_CHANGED)
      }
      const target = await lookup(uri, ctx, medium)
      if (target.kind !== 'title' || stale()) return outcome('REFUSED', UNSUPPORTED)
      const args = { title: target.title, viewer: user.data }
      const read = () => ask(() => session.call('item', args))
      const before = await read()
      if (before.kind !== 'data') return refused(before)
      const plan = planSimklChange(target.title, before.data, input)
      if (plan.kind === 'refused') {
        const onSite = plan.reason === 'history' || plan.reason === 'lower' || plan.reason === 'tv-progress'
        return outcome('REFUSED', onSite ? CHANGE_ON_SIMKL : UNSUPPORTED)
      }
      let attempted = false
      try {
        for (const change of plan.changes) {
          const delay = nextEdit - now()
          if (delay > 0) await wait(delay)
          if (stale()) return outcome(attempted ? 'FAILED' : 'REFUSED', NOT_SAVED)
          attempted = true
          try {
            const reply = await ask(() => session.call('write', { ...args, change }, { once: true }))
            if (reply.kind !== 'data') break
          } catch {
            // An interrupted request may already have changed the list. Never send it twice.
            break
          } finally { nextEdit = now() + 1000 }
        }
        if (stale()) return outcome('FAILED', NOT_SAVED)
        const after = attempted ? await read() : before
        if (stale() || after.kind !== 'data' || !simklMatches(plan, after.data)) return outcome('FAILED', CHECK_LIST)
        return outcome('SAVED', null, after.data && listEntryOf(user.data, after.data))
      } finally {
        if (attempted) refreshAll()
      }
    }).catch(() => outcome('FAILED', NOT_SAVED)).finally(stop)
    tail = work
    return work
  }

  return {
    Subscription: {
      tracking: {
        subscribe: async function* (_: unknown, { input }: { input: Input }, ctx: SimklTrackerContext) {
          for await (const value of observe(ctx, session => readTitle(ctx, session, input), row => row)) {
            const tracking: Tracking = { _id: trackingId(input.uri, input.medium), answers: [value], summary: null, disagreements: [] }
            yield { tracking }
          }
        },
      },
      viewerLists: {
        subscribe: async function* (_: unknown, { medium }: Pick<Input, 'medium'>, ctx: SimklTrackerContext) {
          if (medium === 'BOOK') { yield ownList(tracker(), 'NO_ID', [], medium); return }
          const session = ctx.session<SimklPageApi>('simkl')
          yield* observeList({
            session, signal: ctx.request.signal, now, wait, tracker,
            read: () => readLists(session),
            onWrite: (refresh, shown) => {
              listeners.set(refresh, shown)
              return () => { listeners.delete(refresh) }
            },
          })
        },
      },
    },
    Mutation: {
      saveListEntry: (_: unknown, { input }: { input: Input & { entry: ListEntryInput } }, ctx: SimklTrackerContext) =>
        write(ctx, input, input.entry),
      deleteListEntry: (_: unknown, { input }: { input: Input }, ctx: SimklTrackerContext) =>
        write(ctx, input, 'remove'),
    },
  } satisfies Resolvers
}
