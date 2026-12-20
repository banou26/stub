// The AniList tracker's resolvers over whatever session and clock they are handed, so a test serves
// them over recorded answers; ./tracker.ts hands them the worker's.

import type { AutoPauseGuard, ListItem, Medium, Resolvers, TrackerAnswer, TrackerState, Tracking, WriteOutcome } from '../../generated/schema/types.generated'
import type { CatalogLookup, CatalogueTarget } from '../../tracking/identity'
import type { PageApi, SiteSession, SiteSessionResult } from '../../tracking/site-session'
import type { SessionPageApi, SessionRequest, SessionResponse } from './session-page'

import { unchangedForPause } from '../../tracking/auto-pause-guard'
import { forPage, saidOf, type Said } from '../../i18n/said'
import { trackingId } from '../../tracking/aggregate'
import { answerId, changes, errorAnswer, failedReadAnswer, rereads } from '../../tracking/collect'
import { catalogFor, catalogueTargetOf } from '../../tracking/identity'
import { ownList } from '../../tracking/lists'
import {
  ANILIST_TRACKER_ID, DELETE_MUTATION, VIEWER_QUERY,
  anilistTracker, countOf, entryIdQuery, listEntryOf, listItemOf, listQuery, readResponse, saveRequest, trackingQuery,
  type AnilistViewer, type Answered, type DeleteData, type EntryIdData, type ListData, type Read, type SaveData, type TrackingData, type ViewerData,
} from './list-api'
import { anilistTypeOf, type AnilistType } from './kinds'
import { createPacer } from './pacing'

/** What the tracker reads off its request context, beside what every provider gets. */
export type AnilistTrackerContext = {
  catalog: () => Promise<CatalogLookup>
  /** The viewer's session on a site, by stub's name for it (`anilist`), typed by its page's api. */
  session: <Api extends PageApi>(site: string) => SiteSession<Api>
  request: { signal: AbortSignal }
}

/** How long one read of a media answers every later ask for it. */
export const READ_MEMORY_MS = 60_000

/** How long one read of the whole list answers every later ask for it, as MyAnimeList's index does. */
export const LIST_MEMORY_MS = 10 * 60_000

/**
 * A whole list is read 500 entries a chunk, chunks counted from 1, and at most 20 chunks, so an answer that
 * always says there is more cannot read on for ever. Neither the size nor the count from 1 was measured: only
 * a first chunk was (listQuery).
 */
const PER_CHUNK = 500
const MAX_CHUNKS = 20

type Remembered = { read: Promise<Read<TrackingData>>, at?: number }

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

const trackingOf = (uri: string, answer: TrackerAnswer, medium?: Medium | null): { tracking: Tracking } =>
  ({ tracking: { _id: trackingId(uri, medium), answers: [answer], summary: null, disagreements: [] } })

const outcome = (state: WriteOutcome['outcome'], error: Said | null, entry: WriteOutcome['entry'] = null): WriteOutcome[] =>
  [{ tracker: ANILIST_TRACKER_ID, outcome: state, entry, error }]

const waitMessage = (until: number | undefined) =>
  until
    ? forPage.formatMessage({ id: 'AniList asked stub to wait until {time}', defaultMessage: 'AniList asked stub to wait until {time}' }, { time: { time: until } })
    : forPage.formatMessage({ id: 'AniList asked stub to wait a minute', defaultMessage: 'AniList asked stub to wait a minute' })

const SIGN_IN = forPage.formatMessage({ id: 'Sign in to AniList to save to it', defaultMessage: 'Sign in to AniList to save to it' })

/**
 * The viewer's own AniList list, through the anilist.co page the main thread keeps open with their
 * session. Every call goes through one pacer, and every answer names the viewer the last read found.
 * One read of a media answers every ask for it while on its way, and READ_MEMORY_MS after when AniList
 * answered it for a signed in viewer, unless a write of its type, a sign in or out, or a read finding the
 * viewer signed out came since.
 *
 * The media is keyed on the AniList id stub's own tracker keys it on (`catalogueTargetOf`). Wherever
 * that tracker answers AMBIGUOUS so does this one, and nothing is asked or written.
 *
 * A BOOK question reads and writes the viewer's MANGA list and any other question their ANIME list. Each
 * read asks for its type, which an id of the other type answers 404, so each type's reads are remembered,
 * and read again after a write, apart. The id alone decides what a save writes, AniList numbering anime and
 * manga in one space, so a BOOK save goes out only at an id AniList answered as a manga, asked first when no
 * read of it did.
 */
export const anilistTrackerResolvers = ({ now = Date.now, wait = sleep }: { now?: () => number, wait?: (ms: number) => Promise<void> } = {}) => {
  const pacer = createPacer({ now, wait })
  let viewer: AnilistViewer | undefined
  // by type, every open answer and list, read again after a write of that type through this tracker: woken by a
  // write of the other type, one read past its memory would read AniList again for nothing that changed
  const written: Record<AnilistType, Set<() => void>> = { ANIME: new Set(), MANGA: new Set() }
  // by type and AniList id, the read on its way or the last one answered with data: a title's address
  // grows a few times while its modal opens, and each growth subscribes again
  const remembered = new Map<`${AnilistType}:${number}`, Remembered>()
  // each type's whole list, as `remembered` holds one media's read
  const listed = new Map<AnilistType, { read: Promise<Read<ListItem[]>>, at?: number }>()
  // the ids AniList answered as a manga: an id never changes type, so nothing clears it
  const mangas = new Set<number>()
  let watching = false

  const forget = () => {
    remembered.clear()
    listed.clear()
  }

  // a write of one type changes nothing the other type's reads hold
  const forgetType = (type: AnilistType) => {
    for (const key of remembered.keys()) if (key.startsWith(`${type}:`)) remembered.delete(key)
    listed.delete(type)
  }

  const answeredAs = (type: AnilistType, media: { id: number } | null | undefined) => {
    if (type === 'MANGA' && media) mangas.add(media.id)
  }

  const answer = (uri: string, medium: Medium | null | undefined, state: TrackerState, extra: Partial<TrackerAnswer> = {}): TrackerAnswer =>
    ({ _id: answerId(ANILIST_TRACKER_ID, uri, medium), tracker: anilistTracker(viewer), state, entry: null, candidates: [], error: null, ...extra })

  const targetOf = async (uri: string, ctx: AnilistTrackerContext, medium?: Medium | null) =>
    catalogueTargetOf(uri, 'anilist', await catalogFor(uri, ctx.catalog, medium), medium)

  const refusalOf = (target: CatalogueTarget) =>
    target.kind === 'none' ? forPage.formatMessage({ id: 'This media names no AniList id', defaultMessage: 'This media names no AniList id' })
    : target.kind === 'ambiguous' ? forPage.formatMessage({ id: 'This media names {candidates}, and AniList cannot tell which one is meant', defaultMessage: 'This media names {candidates}, and AniList cannot tell which one is meant' }, { candidates: { list: target.candidates, join: 'and' } })
    : undefined

  const send = async <T>(ctx: AnilistTrackerContext, request: SessionRequest, signal?: AbortSignal): Promise<Answered<T>> => {
    const result = await pacer.run<SiteSessionResult<SessionResponse>>(
      () => ctx.session<SessionPageApi>(ANILIST_TRACKER_ID).call('graphql', request),
      result => result.kind === 'response' ? result.response : undefined,
      signal,
    )
    return result.kind === 'not-connected' ? { kind: 'signed-out' } : readResponse<T>(result.response.status, result.response.body as never)
  }

  // the reattaches finished, the one on its way, and how many had finished when the lapse being answered
  // began: a refusal is judged by the page it was sent to, so one sent before a reattach finished is asked again.
  // A lapse ends with an answer the gate let through, or a sign in; a rate limit or a fault says neither.
  let reattached = 0
  let renewal: Promise<void> | undefined
  let lapsedAt: number | undefined

  /**
   * One answer as a `Read`. A session the gate refused (`session-lost`) gets the page attached again,
   * once for every read that finds the same lapse, which on the extension copies in the viewer's
   * anilist.co cookies as they are now, and is asked again on it. A page attached during the lapse that
   * refuses too means the viewer's own session lapsed (AniList keeps one 12 hours): they are signed out to
   * stub, whose sign in opens anilist.co itself, where AniList can renew it.
   */
  const ask = async <T>(ctx: AnilistTrackerContext, request: SessionRequest, signal?: AbortSignal): Promise<Read<T>> => {
    const settle = (read: Read<T>): Read<T> => {
      if (read.kind === 'signed-out') {
        viewer = undefined
        forget()
      }
      return read
    }
    for (;;) {
      const sentAt = reattached
      const answered = await send<T>(ctx, request, signal)
      if (answered.kind !== 'session-lost') {
        if (answered.kind === 'data' || answered.kind === 'signed-out') lapsedAt = undefined
        return settle(answered)
      }
      if (reattached !== sentAt) continue
      if (renewal) {
        await renewal
        continue
      }
      lapsedAt ??= reattached
      if (reattached > lapsedAt) return settle({ kind: 'signed-out' })
      renewal = ctx.session(ANILIST_TRACKER_ID).reattach().catch(() => {}).finally(() => {
        reattached++
        renewal = undefined
      })
      await renewal
    }
  }

  // one watch for the whole tracker, since what it remembers outlives every subscription
  const watchSession = (ctx: AnilistTrackerContext) => {
    if (watching) return
    watching = true
    ctx.session(ANILIST_TRACKER_ID).onChange(() => {
      forget()
      lapsedAt = undefined
    })
  }

  // forgetting before the write is queued is enough, whatever it answers: the pacer sends every read
  // asked after it once it has settled
  const write = <T>(ctx: AnilistTrackerContext, type: AnilistType, request: SessionRequest): Promise<Read<T>> => {
    forgetType(type)
    return ask<T>(ctx, request)
  }

  const trackingRead = async (ctx: AnilistTrackerContext, type: AnilistType, mediaId: number): Promise<Read<TrackingData>> => {
    const key = `${type}:${mediaId}` as const
    for (;;) {
      const held = remembered.get(key)
      if (!held || (held.at !== undefined && now() - held.at >= READ_MEMORY_MS)) break
      try {
        return await held.read
      } catch {
        // failed, or given up in the pacer by the subscription that sent it: the first waiter to get here
        // reads again, and the others wait on that read
      }
    }
    const mine: Remembered = { read: ask<TrackingData>(ctx, { query: trackingQuery(type), variables: { mediaId } }, ctx.request.signal) }
    remembered.set(key, mine)
    const drop = () => { if (remembered.get(key) === mine) remembered.delete(key) }
    mine.read.then(result => {
      if (result.kind === 'data') answeredAs(type, result.data.Media)
      if (result.kind === 'data' && result.data.Viewer) mine.at = now(); else drop()
    }, drop)
    return await mine.read
  }

  const notFound = (type: AnilistType, id: number) =>
    type === 'MANGA'
      ? forPage.formatMessage({ id: 'AniList has no manga {id}', defaultMessage: 'AniList has no manga {id}' }, { id })
      : forPage.formatMessage({ id: 'AniList has no anime {id}', defaultMessage: 'AniList has no anime {id}' }, { id })

  const read = async (ctx: AnilistTrackerContext, uri: string, medium: Medium | null | undefined, mediaId: number): Promise<TrackerAnswer> => {
    const type = anilistTypeOf(medium)
    let result: Read<TrackingData>
    try {
      result = await trackingRead(ctx, type, mediaId)
    } catch (error) {
      return failedReadAnswer(uri, anilistTracker(viewer), error, medium)
    }
    if (result.kind === 'signed-out') return answer(uri, medium, 'SIGNED_OUT')
    if (result.kind === 'rate-limited') return answer(uri, medium, 'PAUSED', { error: waitMessage(pacer.pausedUntil()) })
    if (result.kind === 'error') return errorAnswer(uri, anilistTracker(viewer), result.noMedia ? notFound(type, mediaId) : result.message, medium)
    viewer = result.data.Viewer ?? undefined
    if (!viewer) return answer(uri, medium, 'SIGNED_OUT')
    const media = result.data.Media
    if (!media) return errorAnswer(uri, anilistTracker(viewer), notFound(type, mediaId), medium)
    // AniList's count even with nothing listed, so the row can tell whether progress means the same there
    const episodeCount = countOf(media)
    if (!media.mediaListEntry) return answer(uri, medium, 'NOT_LISTED', { episodeCount })
    return answer(uri, medium, 'LISTED', { episodeCount, entry: listEntryOf(media, media.mediaListEntry) })
  }

  const readWholeList = async (ctx: AnilistTrackerContext, type: AnilistType): Promise<Read<ListItem[]>> => {
    const who = await ask<ViewerData>(ctx, { query: VIEWER_QUERY }, ctx.request.signal)
    if (who.kind !== 'data') return who
    const found = who.data.Viewer
    if (!found) return { kind: 'signed-out' }
    viewer = found
    // by entry id: a custom list holds entries its status list holds too
    const items = new Map<number, ListItem>()
    for (let chunk = 1; chunk <= MAX_CHUNKS; chunk++) {
      const page = await ask<ListData>(ctx, { query: listQuery(type), variables: { userId: found.id, chunk, perChunk: PER_CHUNK } }, ctx.request.signal)
      if (page.kind !== 'data') return page
      const collection = page.data.MediaListCollection
      for (const list of collection?.lists ?? []) {
        for (const entry of list.entries ?? []) {
          if (!entry.media) continue
          answeredAs(type, entry.media)
          items.set(entry.id, listItemOf(entry.media, entry))
        }
      }
      if (!collection?.hasNextChunk) break
    }
    return { kind: 'data', data: [...items.values()] }
  }

  // one read of the whole list at a time, kept as `trackingRead` keeps one media's
  const listRead = async (ctx: AnilistTrackerContext, type: AnilistType): Promise<Read<ListItem[]>> => {
    for (;;) {
      const held = listed.get(type)
      if (!held || (held.at !== undefined && now() - held.at >= LIST_MEMORY_MS)) break
      try {
        return await held.read
      } catch {
        // given up by the subscription that sent it: read again
      }
    }
    const mine: { read: Promise<Read<ListItem[]>>, at?: number } = { read: readWholeList(ctx, type) }
    listed.set(type, mine)
    const drop = () => { if (listed.get(type) === mine) listed.delete(type) }
    mine.read.then(result => { if (result.kind === 'data') mine.at = now(); else drop() }, drop)
    return await mine.read
  }

  const readList = async (ctx: AnilistTrackerContext, medium?: Medium | null) => {
    let result: Read<ListItem[]>
    try {
      result = await listRead(ctx, anilistTypeOf(medium))
    } catch {
      return ownList(anilistTracker(viewer), 'ERROR', [], medium)
    }
    if (result.kind === 'signed-out') return ownList(anilistTracker(undefined), 'SIGNED_OUT', [], medium)
    if (result.kind === 'rate-limited') return ownList(anilistTracker(viewer), 'PAUSED', [], medium)
    if (result.kind === 'error') return ownList(anilistTracker(viewer), 'ERROR', [], medium)
    return ownList(anilistTracker(viewer), 'LISTED', result.data, medium)
  }

  const notWritten = (result: Exclude<Read<unknown>, { kind: 'data' }>): WriteOutcome[] =>
    result.kind === 'signed-out' ? outcome('REFUSED', SIGN_IN)
    : result.kind === 'rate-limited' ? outcome('FAILED', waitMessage(pacer.pausedUntil()))
    : outcome('FAILED', result.message)

  /** The media's entry id, which a delete takes, asked as `type`: the answer also says whether AniList holds that id as `type`. */
  const entryOf = async (ctx: AnilistTrackerContext, type: AnilistType, mediaId: number): Promise<Read<EntryIdData>> => {
    const found = await ask<EntryIdData>(ctx, { query: entryIdQuery(type), variables: { mediaId } })
    if (found.kind === 'data') answeredAs(type, found.data.Media)
    return found
  }

  const holdsNone = (found: Read<EntryIdData>) => (found.kind === 'error' && found.noMedia === true) || (found.kind === 'data' && !found.data.Media)

  const changed = (type: AnilistType) => { for (const listener of written[type]) listener() }

  return {
    Subscription: {
      tracking: {
        subscribe: async function* (_parent: unknown, { input }: { input: { uri: string, medium?: Medium | null } }, ctx: AnilistTrackerContext) {
          const { uri, medium } = input
          let target: CatalogueTarget
          try {
            target = await targetOf(uri, ctx, medium)
          } catch (error) {
            yield trackingOf(uri, errorAnswer(uri, anilistTracker(viewer), saidOf(error), medium), medium)
            return
          }
          if (target.kind === 'none') {
            yield trackingOf(uri, answer(uri, medium, 'NO_ID'), medium)
            return
          }
          if (target.kind === 'ambiguous') {
            yield trackingOf(uri, answer(uri, medium, 'AMBIGUOUS', { candidates: target.candidates }), medium)
            return
          }
          watchSession(ctx)
          const session = ctx.session(ANILIST_TRACKER_ID)
          const type = anilistTypeOf(medium)
          // a sign in, or a write of its type through this tracker, and the answer is read again
          const wakes = changes(listener => {
            const stop = session.onChange(listener)
            written[type].add(listener)
            return () => { stop(); written[type].delete(listener) }
          }, { signal: ctx.request.signal })
          const next = rereads(wakes, wait)
          let last: TrackerAnswer | undefined
          try {
            for (;;) {
              // said before the pacer holds the read back, so a paused tracker is not a silent one
              const until = pacer.pausedUntil()
              if (until && last?.state !== 'PAUSED') {
                last = answer(uri, medium, 'PAUSED', { error: waitMessage(until) })
                yield trackingOf(uri, last, medium)
              }
              last = await read(ctx, uri, medium, target.id)
              // asked again once the pause is over, which the pacer waits out. With no pause set nothing
              // would hold the next read back, so it waits like a failed read.
              const retry = last.state === 'PAUSED' && pacer.pausedUntil() !== undefined
              yield trackingOf(uri, last, medium)
              if (retry) continue
              if (!await next(last.state === 'PAUSED' || last.state === 'ERROR')) return
            }
          } finally {
            await wakes.return?.()
          }
        }
      },
      // read and read again exactly as `tracking` is
      viewerLists: {
        subscribe: async function* (_parent: unknown, { medium }: { medium?: Medium | null }, ctx: AnilistTrackerContext) {
          watchSession(ctx)
          const session = ctx.session(ANILIST_TRACKER_ID)
          const type = anilistTypeOf(medium)
          const wakes = changes(listener => {
            const stop = session.onChange(listener)
            written[type].add(listener)
            return () => { stop(); written[type].delete(listener) }
          }, { signal: ctx.request.signal })
          const next = rereads(wakes, wait)
          let last: TrackerState | undefined
          try {
            for (;;) {
              if (pacer.pausedUntil() && last !== 'PAUSED') {
                last = 'PAUSED'
                yield ownList(anilistTracker(viewer), 'PAUSED', [], medium)
              }
              const list = await readList(ctx, medium)
              last = list.viewerLists.lists[0]!.state
              yield list
              if (last === 'PAUSED' && pacer.pausedUntil() !== undefined) continue
              if (!await next(last === 'PAUSED' || last === 'ERROR')) return
            }
          } finally {
            await wakes.return?.()
          }
        },
      },
    },
    Mutation: {
      saveListEntry: async (
        _parent: unknown,
        { input }: { input: { uri: string, autoPause?: AutoPauseGuard | null, entry: Parameters<typeof saveRequest>[1], medium?: Medium | null } },
        ctx: AnilistTrackerContext,
      ): Promise<WriteOutcome[]> => {
        try {
          const target = await targetOf(input.uri, ctx, input.medium)
          const why = refusalOf(target)
          if (why || target.kind !== 'id') return outcome('REFUSED', why ?? null)
          const type = anilistTypeOf(input.medium)
          // The list subscription can be several minutes old. Use the live entry ID, never
          // an upsert by media ID, so even a deletion during this request cannot recreate it.
          let existing: number | undefined
          if (input.autoPause) {
            if (pacer.pausedUntil()) return outcome('REFUSED', null)
            const fresh = await ask<TrackingData>(ctx, { query: trackingQuery(type), variables: { mediaId: target.id } }, ctx.request.signal)
            if (fresh.kind !== 'data') return notWritten(fresh)
            const media = fresh.data.Media
            const entry = media?.mediaListEntry
            if (!fresh.data.Viewer || media?.id !== target.id || !entry || !Number.isSafeInteger(entry.id)
              || !unchangedForPause(input.autoPause, input.entry, listEntryOf(media, entry)) || pacer.pausedUntil()) return outcome('REFUSED', null)
            existing = entry.id
            answeredAs(type, media)
          }
          const built = saveRequest(target.id, input.entry, type, existing)
          if ('error' in built) return outcome('REFUSED', built.error)
          // the mutation keys on the id alone, so a BOOK save at an anime's id would write the viewer's anime entry
          if (type === 'MANGA' && !mangas.has(target.id)) {
            const found = await entryOf(ctx, type, target.id)
            if (holdsNone(found)) return outcome('REFUSED', notFound(type, target.id))
            if (found.kind !== 'data') return notWritten(found)
          }
          const result = await write<SaveData>(ctx, type, built.request)
          if (result.kind !== 'data') return notWritten(result)
          const saved = result.data.SaveMediaListEntry
          if (!saved) return outcome('FAILED', forPage.formatMessage({ id: 'AniList answered the save with no entry', defaultMessage: 'AniList answered the save with no entry' }))
          changed(type)
          return outcome('SAVED', null, saved.media ? listEntryOf(saved.media, saved) : null)
        } catch (error) {
          return outcome('FAILED', saidOf(error))
        }
      },
      deleteListEntry: async (_parent: unknown, { input }: { input: { uri: string, medium?: Medium | null } }, ctx: AnilistTrackerContext): Promise<WriteOutcome[]> => {
        try {
          const target = await targetOf(input.uri, ctx, input.medium)
          const why = refusalOf(target)
          if (why || target.kind !== 'id') return outcome('REFUSED', why ?? null)
          const type = anilistTypeOf(input.medium)
          const found = await entryOf(ctx, type, target.id)
          if (type === 'MANGA' && holdsNone(found)) return outcome('REFUSED', notFound(type, target.id))
          if (found.kind !== 'data') return notWritten(found)
          const id = found.data.Media?.mediaListEntry?.id
          // nothing listed is what a delete asks for
          if (id == null) return outcome('SAVED', null)
          const deleted = await write<DeleteData>(ctx, type, { query: DELETE_MUTATION, variables: { id } })
          if (deleted.kind !== 'data') return notWritten(deleted)
          if (!deleted.data.DeleteMediaListEntry?.deleted) return outcome('FAILED', forPage.formatMessage({ id: 'AniList did not delete the entry', defaultMessage: 'AniList did not delete the entry' }))
          changed(type)
          return outcome('SAVED', null)
        } catch (error) {
          return outcome('FAILED', saidOf(error))
        }
      },
    },
  } satisfies Resolvers
}
