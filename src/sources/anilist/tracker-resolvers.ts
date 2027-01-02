// The AniList tracker's resolvers over whatever session and clock they are handed, so a test serves
// them over recorded answers; ./tracker.ts hands them the worker's.

import type { ListItem, Medium, Resolvers, SaveListEntryInput, TrackerAnswer, TrackerState, Tracking, TrackingInput, WriteOutcome } from '../../generated/schema/types.generated'
import type { CatalogLookup, CatalogueTarget } from '../../tracking/identity'
import type { CopyList, PageApi, SiteSession, SiteSessionResult } from '../../tracking/site-session'
import type { SessionPageApi, SessionRequest, SessionResponse } from './session-page'

import { unchangedForPause } from '../../tracking/auto-pause-guard'
import { forPage, saidOf, type Said } from '../../i18n/said'
import { mediumOrVideo, trackingId } from '../../tracking/aggregate'
import { answerId, changes, errorAnswer, failedReadAnswer, rereads } from '../../tracking/collect'
import { catalogFor, catalogueTargetOf } from '../../tracking/identity'
import { ownList } from '../../tracking/lists'
import {
  ANILIST_TRACKER_ID, DELETE_MUTATION, NOT_SAVED, VIEWER_QUERY,
  anilistTracker, countOf, editQuery, editorFields, entryIdQuery, favoriteOf, listEntryOf, listItemOf, listQuery,
  membershipOf, readResponse, saveRequest, toggleRequest, trackingQuery,
  type AnilistViewer, type Answered, type DeleteData, type EditData, type EntryIdData, type ListData, type Read, type SaveData, type TrackingData, type ViewerData,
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

const onlyAniList = (input: Pick<TrackingInput, 'trackers'>) =>
  input.trackers?.length === 1 && input.trackers[0] === ANILIST_TRACKER_ID

const editorTarget = (type: AnilistType, mediaId: number, { Viewer: owner, Media: media }: EditData) => {
  const listed = media?.mediaListEntry
  if (!owner || !Number.isSafeInteger(owner.id) || owner.id <= 0 || media?.type !== type || media.id !== mediaId
    || !listed || listed.userId !== owner.id || listed.mediaId !== mediaId || !Number.isSafeInteger(listed.id) || listed.id <= 0) return
  return { owner, media, listed }
}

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
  let generation = 0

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

  // Snapshot the session before any lookup or queue wait. The worker and its rate
  // limit outlive the viewer, but their pending calls and cached answers cannot.
  const begin = (ctx: AnilistTrackerContext) => {
    const page = ctx.session<SessionPageApi>(ANILIST_TRACKER_ID)
    if (!watching) {
      watching = true
      page.onChange(() => {
        generation++
        viewer = undefined
        forget()
        lapsedAt = undefined
      })
    }
    const started = generation
    return { page, signal: ctx.request.signal, current: () => started === generation }
  }
  type Session = ReturnType<typeof begin>

  const send = async <T>(ctx: Session, request: SessionRequest, once: boolean): Promise<Answered<T>> => {
    const attached = reattached
    const result = await pacer.run<SiteSessionResult<SessionResponse>>(
      async () => {
        if (!ctx.current() || (request.noRetry && (attached !== reattached || renewal || ctx.signal.aborted))) return { kind: 'not-connected' }
        return ctx.page.call('graphql', request, once ? { once } : undefined)
      },
      result => result.kind === 'response' ? result.response : undefined,
      once ? undefined : ctx.signal,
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
  const ask = async <T>(ctx: Session, request: SessionRequest, { once = false } = {}): Promise<Read<T>> => {
    const settle = (read: Read<T>): Read<T> => {
      if (read.kind === 'signed-out') {
        viewer = undefined
        forget()
      }
      return read
    }
    for (;;) {
      if (!ctx.current()) return { kind: 'signed-out' }
      const sentAt = reattached
      const answered = await send<T>(ctx, request, once)
      if (!ctx.current()) return { kind: 'signed-out' }
      if (answered.kind !== 'session-lost') {
        if (answered.kind === 'data' || answered.kind === 'signed-out') lapsedAt = undefined
        return settle(answered)
      }
      if (request.noRetry) return settle({ kind: 'signed-out' })
      if (reattached !== sentAt) continue
      if (renewal) {
        await renewal
        continue
      }
      lapsedAt ??= reattached
      if (reattached > lapsedAt) return settle({ kind: 'signed-out' })
      renewal = ctx.page.reattach().catch(() => {}).finally(() => {
        reattached++
        renewal = undefined
      })
      await renewal
    }
  }

  // forgetting before the write is queued is enough, whatever it answers: the pacer sends every read
  // asked after it once it has settled
  const write = <T>(ctx: Session, type: AnilistType, request: SessionRequest): Promise<Read<T>> => {
    forgetType(type)
    return ask<T>(ctx, request, { once: true })
  }

  const trackingRead = async (ctx: Session, type: AnilistType, mediaId: number): Promise<Read<TrackingData>> => {
    const key = `${type}:${mediaId}` as const
    for (;;) {
      if (!ctx.current()) return { kind: 'signed-out' }
      const held = remembered.get(key)
      if (!held || (held.at !== undefined && now() - held.at >= READ_MEMORY_MS)) break
      try {
        return await held.read
      } catch {
        // failed, or given up in the pacer by the subscription that sent it: the first waiter to get here
        // reads again, and the others wait on that read
      }
    }
    const mine: Remembered = { read: ask<TrackingData>(ctx, { query: trackingQuery(type), variables: { mediaId } }) }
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

  const read = async (ctx: Session, input: TrackingInput, mediaId: number): Promise<TrackerAnswer> => {
    const { uri, medium } = input
    const details = input.details === true && onlyAniList(input)
    const type = anilistTypeOf(medium)
    let result: Read<TrackingData>
    try {
      result = details
        ? await ask<TrackingData>(ctx, { query: trackingQuery(type, true), variables: { mediaId } })
        : await trackingRead(ctx, type, mediaId)
    } catch (error) {
      return failedReadAnswer(uri, anilistTracker(viewer), error, medium)
    }
    if (!ctx.current() || result.kind === 'signed-out') return answer(uri, medium, 'SIGNED_OUT')
    if (result.kind === 'rate-limited') return answer(uri, medium, 'PAUSED', { error: waitMessage(pacer.pausedUntil()) })
    if (result.kind === 'error') return errorAnswer(uri, anilistTracker(viewer), result.noMedia ? notFound(type, mediaId) : result.message, medium)
    const found = result.data.Viewer
    viewer = found ? { id: found.id, name: found.name, mediaListOptions: { scoreFormat: found.mediaListOptions?.scoreFormat ?? null } } : undefined
    if (!found) return answer(uri, medium, 'SIGNED_OUT')
    const media = result.data.Media
    if (!media) return errorAnswer(uri, anilistTracker(viewer), notFound(type, mediaId), medium)
    // AniList's count even with nothing listed, so the row can tell whether progress means the same there
    const episodeCount = countOf(media)
    if (!media.mediaListEntry) return answer(uri, medium, 'NOT_LISTED', { episodeCount })
    const entry = media.mediaListEntry
    if (details && !editorTarget(type, mediaId, result.data)) return answer(uri, medium, 'ERROR')
    return answer(uri, medium, 'LISTED', {
      episodeCount,
      entry: { ...listEntryOf(media, entry), ...details && editorFields(type, found, media, entry) },
    })
  }

  const readWholeList = async (ctx: Session, type: AnilistType): Promise<Read<ListItem[]>> => {
    const who = await ask<ViewerData>(ctx, { query: VIEWER_QUERY })
    if (!ctx.current()) return { kind: 'signed-out' }
    if (who.kind !== 'data') return who
    const found = who.data.Viewer
    if (!found) return { kind: 'signed-out' }
    viewer = found
    // by entry id: a custom list holds entries its status list holds too
    const items = new Map<number, ListItem>()
    for (let chunk = 1; chunk <= MAX_CHUNKS; chunk++) {
      const page = await ask<ListData>(ctx, { query: listQuery(type), variables: { userId: found.id, chunk, perChunk: PER_CHUNK } })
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
  const listRead = async (ctx: Session, type: AnilistType): Promise<Read<ListItem[]>> => {
    for (;;) {
      if (!ctx.current()) return { kind: 'signed-out' }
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

  const readList = async (session: Session, type: AnilistType) => {
    const empty = (state: TrackerState) => ({
      tracker: anilistTracker(state === 'SIGNED_OUT' ? undefined : viewer),
      state, items: [] as ListItem[],
    })
    try {
      const result = await listRead(session, type)
      if (result.kind === 'signed-out') return empty('SIGNED_OUT')
      if (result.kind === 'rate-limited') return empty('PAUSED')
      if (result.kind === 'error') return empty('ERROR')
      return { tracker: anilistTracker(viewer), state: 'LISTED' as const, items: result.data }
    } catch {
      return empty('ERROR')
    }
  }

  // An open title and the whole list follow the same session. Clear what was visible
  // before waiting for the next viewer, even when the site has asked us to pause.
  async function* observe<T extends Pick<TrackerAnswer, 'state' | 'tracker'>>(
    ctx: AnilistTrackerContext, type: AnilistType,
    load: (session: Session) => Promise<T>,
    pending: (state: 'LOADING' | 'PAUSED', until?: number) => T,
    stale?: () => boolean,
  ) {
    let session = begin(ctx)
    let retire: (() => void) | undefined
    const wakes = changes(listener => {
      const stop = session.page.onChange(
        () => { retire?.(); listener() },
        () => { if (stale?.()) listener() },
      )
      written[type].add(listener)
      return () => { stop(); written[type].delete(listener) }
    }, { signal: ctx.request.signal })
    const next = rereads(wakes, wait)
    let last: T | undefined
    try {
      while (!ctx.request.signal.aborted) {
        if (!session.current()) {
          session = begin(ctx)
          if (last?.tracker.signedIn) yield pending('LOADING')
          last = undefined
        }
        const until = pacer.pausedUntil()
        if (until && last?.state !== 'PAUSED') yield pending('PAUSED', until)
        const switched = new Promise<void>(resolve => { retire = resolve })
        const result = await Promise.race([load(session), switched])
        retire = undefined
        if (!result || !session.current()) {
          if (!await next(false)) return
          continue
        }
        last = result
        // The queue waits for a known rate limit. Otherwise use the ordinary retry delay.
        const retry = last.state === 'PAUSED' && pacer.pausedUntil() !== undefined
        yield result
        if (!retry && !await next(last.state === 'PAUSED' || last.state === 'ERROR')) return
      }
    } finally {
      await wakes.return?.()
    }
  }

  const notWritten = (result: Exclude<Read<unknown>, { kind: 'data' }>): WriteOutcome[] =>
    result.kind === 'signed-out' ? outcome('REFUSED', SIGN_IN)
    : result.kind === 'rate-limited' ? outcome('FAILED', waitMessage(pacer.pausedUntil()))
    : outcome('FAILED', result.message)

  /** The media's entry id, which a delete takes, asked as `type`: the answer also says whether AniList holds that id as `type`. */
  const entryOf = async (ctx: Session, type: AnilistType, mediaId: number): Promise<Read<EntryIdData>> => {
    const found = await ask<EntryIdData>(ctx, { query: entryIdQuery(type), variables: { mediaId } })
    if (found.kind === 'data') answeredAs(type, found.data.Media)
    return found
  }

  const holdsNone = (found: Read<EntryIdData>) => (found.kind === 'error' && found.noMedia === true) || (found.kind === 'data' && !found.data.Media)

  const changed = (type: AnilistType) => { for (const listener of written[type]) listener() }

  const submit = async (session: Session, type: AnilistType, request: SessionRequest, expected?: { id: number, mediaId: number, userId: number }) => {
    const result = await write<SaveData>(session, type, expected ? { ...request, noRetry: true } : request)
    if (result.kind !== 'data') return notWritten(result)
    const saved = result.data.SaveMediaListEntry
    if (!saved) return outcome('FAILED', forPage.formatMessage({ id: 'AniList answered the save with no entry', defaultMessage: 'AniList answered the save with no entry' }))
    if (expected && (saved.id !== expected.id || saved.userId !== expected.userId
      || saved.mediaId !== expected.mediaId || saved.media?.id !== expected.mediaId)) return outcome('FAILED', NOT_SAVED)
    changed(type)
    return outcome('SAVED', null, saved.media ? listEntryOf(saved.media, saved) : null)
  }

  // Serializing individual requests would still allow two reads to precede two toggles.
  const editing = new Set<string>()
  const edit = async (session: Session, type: AnilistType, mediaId: number, input: SaveListEntryInput, account?: number) => {
    const { editId, entry } = input
    const key = `${generation}:${mediaId}`
    if (!onlyAniList(input) || !editId || input.autoPause || input.stubDevice != null || editing.has(key)) return outcome('REFUSED', NOT_SAVED)
    if (entry.favorite !== undefined && (typeof entry.favorite !== 'boolean' || Object.keys(entry).length !== 1)) return outcome('REFUSED', NOT_SAVED)
    const check = () => ask<EditData>(session, { query: editQuery(type, entry), variables: { mediaId } })
    const checked = (data: EditData) => {
      const target = editorTarget(type, mediaId, data)
      if (!target || (account != null && account !== target.owner.id) || (viewer && viewer.id !== target.owner.id)
        || editId !== `${ANILIST_TRACKER_ID}:${target.listed.id}`) return
      return target
    }
    editing.add(key)
    try {
      const before = await check()
      if (before.kind !== 'data') return notWritten(before)
      const found = checked(before.data)
      if (!found || !session.current() || pacer.pausedUntil()) return outcome('REFUSED', NOT_SAVED)
      const { owner, media, listed } = found
      if (entry.favorite !== undefined) {
        const current = favoriteOf(media)
        if (current == null) return outcome('REFUSED', NOT_SAVED)
        if (current !== entry.favorite) {
          const toggled = await ask<{ ToggleFavourite: { __typename: string } | null }>(session, toggleRequest(type, mediaId), { once: true })
          if (toggled.kind !== 'data') return notWritten(toggled)
          if (toggled.data.ToggleFavourite?.__typename !== 'Favourites') return outcome('FAILED', NOT_SAVED)
          const after = await check()
          if (after.kind !== 'data') return notWritten(after)
          const confirmed = checked(after.data)
          if (confirmed?.owner.id !== owner.id || favoriteOf(confirmed.media) !== entry.favorite) return outcome('FAILED', NOT_SAVED)
        }
        changed(type)
        return outcome('SAVED', null)
      }
      let fields = entry
      if (entry.customLists || input.previousLists) {
        const { availableLists, customLists } = membershipOf(type, owner, listed)
        const before = input.previousLists
        const after = entry.customLists
        if (!customLists || !availableLists || !before || !after || new Set(after).size !== after.length
          || ![...before, ...after].every(name => availableLists.includes(name))) return outcome('REFUSED', NOT_SAVED)
        // Apply only checkbox changes to the fresh list, preserving other tabs' choices.
        const selected = new Set(customLists)
        for (const name of before) if (!after.includes(name)) selected.delete(name)
        for (const name of after) if (!before.includes(name)) selected.add(name)
        fields = { ...entry, customLists: [...selected] }
      }
      const built = saveRequest(mediaId, fields, type, listed.id)
      if ('error' in built) return outcome('REFUSED', built.error)
      return await submit(session, type, built.request, { id: listed.id, mediaId, userId: owner.id })
    } finally {
      editing.delete(key)
    }
  }

  return {
    Subscription: {
      tracking: {
        subscribe: async function* (_parent: unknown, { input }: { input: TrackingInput }, ctx: AnilistTrackerContext) {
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
          const answers = observe(
            ctx, anilistTypeOf(medium),
            session => read(session, input, target.id),
            (state, until) => answer(uri, medium, state, state === 'PAUSED' ? { error: waitMessage(until) } : {}),
          )
          for await (const found of answers) yield trackingOf(uri, found, medium)
        },
      },
      viewerLists: {
        subscribe: async function* (_parent: unknown, { medium }: { medium?: Medium | null }, ctx: AnilistTrackerContext) {
          const type = anilistTypeOf(medium)
          // Another reader can renew the shared cache while this view still
          // shows an older list. Check the age of the answer this view received.
          let displayedAt: number | undefined
          let copy: CopyList | undefined
          const lists = observe(
            ctx, type,
            session => {
              copy = session.page.beginListCopy?.(mediumOrVideo(medium))
              return readList(session, type)
            },
            state => ({ tracker: anilistTracker(viewer), state, items: [] }),
            () => displayedAt !== undefined && now() - displayedAt >= LIST_MEMORY_MS,
          )
          for await (const list of lists) {
            displayedAt = list.state === 'LISTED' ? listed.get(type)?.at : undefined
            const result = ownList(list.tracker, list.state, list.items, medium)
            if (list.state === 'LISTED') void copy?.(result.viewerLists.lists[0]!).catch(() => {})
            yield result
          }
        },
      },
    },
    Mutation: {
      saveListEntry: async (
        _parent: unknown,
        { input }: { input: SaveListEntryInput },
        ctx: AnilistTrackerContext,
      ): Promise<WriteOutcome[]> => {
        try {
          const session = begin(ctx)
          const account = viewer?.id
          const target = await targetOf(input.uri, ctx, input.medium)
          if (!session.current()) return outcome('REFUSED', SIGN_IN)
          const why = refusalOf(target)
          if (why || target.kind !== 'id') return outcome('REFUSED', why ?? null)
          const type = anilistTypeOf(input.medium)
          if (input.editId !== undefined) return await edit(session, type, target.id, input, account)
          // The list subscription can be several minutes old. Use the live entry ID, never
          // an upsert by media ID, so even a deletion during this request cannot recreate it.
          let existing: number | undefined
          if (input.autoPause) {
            if (pacer.pausedUntil()) return outcome('REFUSED', null)
            const fresh = await ask<TrackingData>(session, { query: trackingQuery(type), variables: { mediaId: target.id } })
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
            const found = await entryOf(session, type, target.id)
            if (holdsNone(found)) return outcome('REFUSED', notFound(type, target.id))
            if (found.kind !== 'data') return notWritten(found)
          }
          return await submit(session, type, built.request)
        } catch (error) {
          return outcome('FAILED', saidOf(error))
        }
      },
      deleteListEntry: async (_parent: unknown, { input }: { input: { uri: string, medium?: Medium | null } }, ctx: AnilistTrackerContext): Promise<WriteOutcome[]> => {
        try {
          const session = begin(ctx)
          const target = await targetOf(input.uri, ctx, input.medium)
          if (!session.current()) return outcome('REFUSED', SIGN_IN)
          const why = refusalOf(target)
          if (why || target.kind !== 'id') return outcome('REFUSED', why ?? null)
          const type = anilistTypeOf(input.medium)
          const found = await entryOf(session, type, target.id)
          if (type === 'MANGA' && holdsNone(found)) return outcome('REFUSED', notFound(type, target.id))
          if (found.kind !== 'data') return notWritten(found)
          const id = found.data.Media?.mediaListEntry?.id
          // nothing listed is what a delete asks for
          if (id == null) return outcome('SAVED', null)
          const deleted = await write<DeleteData>(session, type, { query: DELETE_MUTATION, variables: { id } })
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
