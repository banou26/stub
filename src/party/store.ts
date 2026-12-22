import type { rooms } from '@fkn/lib'
import type { EmbedTracks, TrackKind } from '../embed-tracks'
import type { Person, Social } from '../social'
import type { Ask, Control, Grants, PartyMessage, PlaybackState } from './protocol'
import { localTrack, type MyTrack } from './tracks'
import { trackLanguage } from '../utils/track-language'
import type { FollowerStatus } from './status'

import { allowed, decodePartyMessage, encodePartyMessage, isHostOnly, isWatchPath, NO_GRANTS, TRACK_CONTROL } from './protocol'
import { advance } from './playback'
import { statusMoved, statusTime } from './status'
import type { ClockSample } from './clock'
import { createParty, defineFeature, type FeatureMessageMeta } from '@banou/watch-together'
import { partyRooms, partySocial, STUB_FEATURE } from './rooms'

// The party's state machine, over a room it is handed rather than one it imports: @fkn/lib cannot
// load under vitest, and the machine is where the bugs would live (who may speak, who is ignored,
// what a joiner is told, what ends the party). ./index.ts binds it to the real rooms api.

/** The slice of `@fkn/lib`'s rooms namespace the store calls, so a test can hand it a fake. */
export type RoomsApi = Pick<typeof rooms, 'available' | 'create' | 'join'>
export type Room = rooms.Room

/** The playback role. The original owner retains moderation when someone else leads. */
export type PartyRole = 'host' | 'guest'

/** Why a party stopped. The room's own reasons, plus the one only this store can see. */
export type PartyEndReason = rooms.RoomEnd['reason'] | 'host-left'

export type PartyState =
  | { status: 'idle' }
  | { status: 'joining', invite: string }
  | {
    status: 'active', role: PartyRole, invite: string, members: number, self: string, owner: string,
    /** Present while someone other than the party's owner leads playback. */
    leader?: string
    /** A new stream of reports, also when the same leader reconnects. */
    revision?: number
    automatic?: true, arrival?: string
  }
  | { status: 'ended', reason: PartyEndReason }
  | { status: 'failed', code: rooms.RoomsErrorCode | 'unknown' }

/** The slice of `@banou/social` the party store uses, who Social proves in a room, injectable for tests. */
export type SocialPresenceApi = Pick<Social, 'presence'>

/** Who is in the party, as the party page lists them; who Social proves they are is read at each draw (`personOf`). */
export type PartyMember = { id: string, name?: string, host: boolean, self: boolean }

/**
 * One line of the room's chat. `seq` is the api's, so two tabs order it the same way. A line is what a member typed,
 * `text`, or a granted ask of theirs, `ask`, which the chat writes in the language it shows ("paused").
 */
export type PartyChatLine = { seq: number, from: string, name?: string, at: number, self: boolean }
  & ({ text: string, ask?: undefined } | { ask: Ask, text?: undefined })

/** What a message listener is told beside the message. */
export type PartyMessageMeta = { replayed: boolean, from: string, self: boolean }

/** A follower's status and when it was said, on this clock. */
export type HeardStatus = { status: FollowerStatus, at: number }

/** Where the host is, as the host's own app keeps reporting it. What a joiner is handed. */
export type PartySnapshot = { path: string, y: number, playback?: PlaybackState, playbackAt?: number }

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export type PartyStore = {
  getState: () => PartyState
  subscribe: (listener: (state: PartyState) => void) => () => void
  /**
   * What the room said, decoded and vetted: a host-only message only ever from the current leader, and never
   * the host's own echo of one; anyone's chat and name, echoes included, so a line renders once, in
   * the order the api gave it.
   *
   * `replayed` is true when `replay` is saying it again, which is a guest asking to be caught up
   * rather than the host saying something new.
   */
  onMessage: (listener: (message: PartyMessage, meta: PartyMessageMeta) => void) => () => void
  create: () => Promise<void>
  transferLeader: (member: string) => Promise<void>
  reclaimLeader: () => Promise<void>
  /** Host for one shared video only if idle. The disposer cancels a pending start or ends only this room. */
  hostActivity: (path: string, changed: (invite?: string) => void) => () => void
  join: (invite: string) => Promise<void>
  leave: () => Promise<void>
  /** Rejoin whatever this tab was in before a reload, inside the api's hold. Silent when there was nothing. */
  resume: () => Promise<void>
  /** Steering is the host's; talking is anyone's. A guest's steering message is dropped here. */
  send: (message: PartyMessage) => void
  /** Everyone in the party, with the names known. */
  roster: () => Promise<PartyMember[]>
  /**
   * What a member is called: what Social calls them once it proves who they are (a friend's nickname, else their
   * display name, else their Social name), else the name they gave the party, else undefined.
   */
  nameOf: (id: string) => string | undefined
  /**
   * Who Social proves a member is, or undefined until it does. Its `picture` is a `blob:` address a later change may
   * revoke: read it at each draw and never keep it.
   */
  personOf: (id: string) => Person | undefined
  /** Subscribes to Social room presence updates (names, pictures, friend marks). */
  onPresence: (listener: () => void) => () => void
  /** The chat so far, newest last. */
  chat: () => PartyChatLine[]
  /** Call yourself this, here and in every room this tab joins. */
  setName: (name: string | undefined) => void
  name: () => string | undefined
  /** Host only: put a member out; they can come back through the invite. */
  kick: (id: string) => Promise<void>
  /** Host only: put a member out and keep them out for the room's life. */
  ban: (id: string) => Promise<void>
  /** Whether the host's player is running, which is when a pointer on the page means nothing. */
  playing: () => boolean
  /** The host's app keeps these current so a joiner can be told where the party is. */
  setLocation: (path: string, y: number) => void
  setPlayback: (playback: PlaybackState | undefined) => void
  /** Host only: what the host hands out, as last set. Sent at once and with every `state`. */
  issued: () => Grants
  setGrants: (grants: Grants) => void
  /**
   * Whether this member may use a control: always for the host; for a follower, by the grants in
   * force, which are the leader's last `state` in room order. The host judges an ask by them too,
   * through its own echo, so every member judges it alike.
   */
  may: (control: Control) => boolean
  /** The party's track of a kind, by the leader's last `state` like the grants: undefined sets none, null is off. */
  partyTrack: (kind: TrackKind) => string | null | undefined
  /** The host sets the party's track; a follower granted its control asks the host for it. */
  setPartyTrack: (kind: TrackKind, id: string | null) => void
  /** This member's own choice of a kind, `'party'` until it picks one. Memory only, reset when the party ends. */
  mine: (kind: TrackKind) => MyTrack
  setMine: (kind: TrackKind, mine: MyTrack) => void
  /** The tracks of the player on this page, kept current by the watch page for the widget. */
  playerTracks: () => EmbedTracks | undefined
  setPlayerTracks: (tracks: EmbedTracks | undefined) => void
  /** The link for a follower, or nothing outside an active party. */
  invite: () => string | undefined
  /** Where the host last said it was, for a guest deciding whether a scroll or a playback is for the page it is on. */
  hostPath: () => string | undefined
  /**
   * How the host's clock compares to this one, once a guest has timed a round trip; undefined until
   * then, and always undefined for a host, which IS the reference.
   *
   * A reader turns a host timestamp into a local one with `toLocalTime` and applies the age of a
   * report in full. Without it the age has unknown clock skew in it and is only trusted up to a
   * cap, which is what everything did before this existed.
   */
  hostClock: () => ClockSample | undefined
  /**
   * Whether a follower applies the host's playback: on for every party it joins, held in memory only.
   * Off, its player is its own and asks nothing; navigation still follows the host.
   */
  following: () => boolean
  setFollowing: (on: boolean) => void
  /** Whether this tab shows other members on the seek bar. Reset on joining a new party. */
  showPositions: () => boolean
  setShowPositions: (show: boolean) => void
  /**
   * Say the last thing the host said again, for a guest who wandered off and wants back. Follows playback again,
   * after the re-tell, so the player is applied once, from the freshest.
   */
  replay: () => void
  /**
   * A guest's own status, kept current by its watch page. Sent when it is news (see `statusMoved`),
   * at most once per STATUS_GAP_MS with the latest going out, and every STATUS_HEARTBEAT_MS while the
   * host is on a watch page. A guest that never set one is away. Nothing for a host.
   */
  setStatus: (status: FollowerStatus) => void
  /** Host only: each follower's last status by member id, in memory only and gone when the member leaves. */
  statuses: () => ReadonlyMap<string, HeardStatus>
  /** Clear an ended or failed party from view. */
  dismiss: () => void
}

export const PARTY_SESSION_KEY = 'stub-party-invite'
export const PARTY_NAME_KEY = 'stub-party-name'
export const PARTY_OWNER_KEY = 'stub-party-invite:owner'
/** How much chat a tab keeps. The room keeps none: a joiner sees what is said from then on. */
export const CHAT_KEEP = 200

/**
 * How often a host repeats where the party is, whether or not anything happened.
 *
 * A joiner is told on `joined`, but a follower coming back inside the api's hold (a reload, a phone
 * unlocking) is not a joiner: the api reserved its seat, so nobody is told it left or returned, and
 * a store rebuilt by the reload has heard nothing. Ten seconds is one message in ten of the budget a
 * member has every second, and the longest a returning follower waits with nothing to follow.
 */
export const STATE_HEARTBEAT_MS = 10_000

/**
 * How often everyone with a name says it again. Same blind spot as the state heartbeat: a member
 * back from a reload heard no introductions and nobody was told to repeat them. One message per
 * named member per half minute.
 */
export const NAME_HEARTBEAT_MS = 30_000

/**
 * How often a follower's status may go out, and how often it is said again whatever happened: a host
 * back from a reload has heard none. At most one message in twenty of a member's budget, and one in a
 * hundred while nothing changes.
 */
export const STATUS_GAP_MS = 2_000
export const STATUS_HEARTBEAT_MS = 10_000

/**
 * How a guest times the host's clock: this many round trips, spaced this far apart, redone this often.
 *
 * Several rather than one because the offset a sample gives is only as good as its round trip was
 * quick, and one exchange that happened to queue behind something is indistinguishable from a clock
 * that is genuinely off by that much. Spaced so they do not share a congested moment. Repeated
 * because clocks drift, a laptop that slept comes back wrong, and a route can change under a party
 * that runs for hours.
 *
 * The whole round is 5 messages each way per guest per minute, against a room that admits 10 a
 * second from each member.
 */
export const CLOCK_SAMPLES = 5
export const CLOCK_SPACING_MS = 400
export const CLOCK_INTERVAL_MS = 60_000

const FOLLOW_PARTY: Record<TrackKind, MyTrack> = { subtitles: 'party', audio: 'party' }

const defaultStorage = (): StorageLike | undefined => {
  try { return globalThis.sessionStorage } catch { return undefined }
}

export const createPartyStore = (api: RoomsApi, storage: StorageLike | undefined = defaultStorage(), social?: SocialPresenceApi): PartyStore => {
  let state: PartyState = { status: 'idle' }
  const snapshot: PartySnapshot = { path: '/', y: 0 }
  const stateListeners = new Set<(state: PartyState) => void>()
  const messageListeners = new Set<(message: PartyMessage, meta: PartyMessageMeta) => void>()
  const heard = new Map<PartyMessage['t'], PartyMessage>()
  const lines: PartyChatLine[] = []
  const statuses = new Map<string, HeardStatus>()
  let issued: Grants | undefined
  let grants = NO_GRANTS
  let following = true
  let showPositions = true
  type Tracks = Pick<Extract<PartyMessage, { t: 'state' }>, 'sub' | 'subLang' | 'audio' | 'audioLang'>
  let chosen: Tracks = {}
  let partyTracks: Tracks = {}
  let mine = FOLLOW_PARTY
  let playerTracks: EmbedTracks | undefined
  let status: HeardStatus | undefined
  let told: HeardStatus | undefined
  let statusTimer: ReturnType<typeof setTimeout> | undefined
  let beat: ReturnType<typeof setInterval> | undefined
  let greet: ReturnType<typeof setTimeout> | undefined
  let arrivalTimer: ReturnType<typeof setTimeout> | undefined
  let automatic: { changed: (invite?: string) => void, shared: boolean, stopping: boolean } | undefined
  let revision = 0

  // An automatic invitation is for this player alone. Only manual parties
  // resume across a reload. The member's chosen name applies to both.
  const core = createParty({
    rooms: partyRooms(api),
    social: social && partySocial(social),
    storage: storage ? {
      getItem: key => storage.getItem(key),
      setItem: (key, value) => {
        if (key === PARTY_NAME_KEY) storage.setItem(PARTY_NAME_KEY, value)
        else if (!automatic && key === PARTY_SESSION_KEY) storage.setItem(PARTY_SESSION_KEY, value)
        else if (!automatic && key === PARTY_OWNER_KEY) storage.setItem(PARTY_OWNER_KEY, value)
      },
      removeItem: key => { if (!automatic || key === PARTY_NAME_KEY) storage.removeItem(key) },
    } : null,
    sessionKey: PARTY_SESSION_KEY,
    nameKey: PARTY_NAME_KEY,
    onOwnerLeave: 'end',
    clock: { samples: CLOCK_SAMPLES, spacingMs: CLOCK_SPACING_MS, intervalMs: CLOCK_INTERVAL_MS },
  })

  const setState = (next: PartyState) => {
    state = next
    for (const listener of stateListeners) listener(state)
  }
  const tell = (message: PartyMessage, meta: PartyMessageMeta) => { for (const listener of messageListeners) listener(message, meta) }
  const { nameOf, personOf } = core

  const send = (message: PartyMessage) => {
    if (state.status !== 'active' || (isHostOnly(message) && !core.isLeader())) return
    if (message.t === 'name') return core.setName(message.name)
    broadcast(encodePartyMessage(message))
  }

  // The playback is moved to NOW before it goes out. The player reported it some seconds ago and a
  // joiner would otherwise be handed that second, then corrected by the next heartbeat; on the host's
  // own clock the move is exact.
  const whereWeAre = (): PartyMessage => ({
    t: 'state',
    path: snapshot.path,
    y: snapshot.y,
    ...snapshot.playback ? { s: advance(snapshot.playback, snapshot.playbackAt ?? Date.now(), Date.now()) } : {},
    ...issued ? { grants: issued } : {},
    ...chosen,
  })

  const hear = ({ grants: next = NO_GRANTS, sub, subLang, audio, audioLang }: Extract<PartyMessage, { t: 'state' }>) => {
    const tracks = { sub, subLang, audio, audioLang }
    if (JSON.stringify([next, tracks]) === JSON.stringify([grants, partyTracks])) return
    grants = next
    partyTracks = tracks
    if (state.status === 'active') setState({ ...state })
  }

  const choose = (kind: TrackKind, id: string | null, language?: string) => {
    const tag = id === null ? undefined : language ?? trackLanguage(id)
    if (kind === 'subtitles') chosen = { ...chosen, sub: id, subLang: tag }
    else chosen = { ...chosen, audio: id, audioLang: tag }
    send(whereWeAre())
  }

  // the status as of now: one set a while ago has a player that moved since
  const tellStatus = () => {
    statusTimer = undefined
    if (!status) return
    const now = Date.now()
    const time = statusTime(status.status, now - status.at)
    told = { status: time === undefined ? status.status : { ...status.status, time }, at: now }
    send({ t: 'status', ...told.status })
  }
  const sayStatus = (always: boolean) => {
    if (!status || statusTimer) return
    if (!always && told && !statusMoved(told.status, status.status, status.at - told.at)) return
    const wait = (told?.at ?? -Infinity) + STATUS_GAP_MS - Date.now()
    if (wait <= 0) tellStatus()
    else statusTimer = setTimeout(tellStatus, wait)
  }

  const hostPath = () => {
    const last = [...heard.values()].filter((message): message is Extract<PartyMessage, { path: string }> => 'path' in message)
    // whichever of the two carried a path was heard last: the store keeps one per kind, so the later
    // one is the one with the higher seq, and both are set in order of arrival
    return last.at(-1)?.path
  }

  /**
   * The host's last `state`, carrying the newest position the host has reported rather than the one
   * that state was built with.
   *
   * A `state` goes out on a STATE_HEARTBEAT_MS timer, so its position can be ten seconds old, while a
   * `scroll` goes out twice a second whenever the host moves. When the scroll is the later of the two
   * it is the host's own correction to the same page, and a listener asking to be caught up should be
   * placed there. Measured 2026-09-08: Catch up put followers at the top of a page the host was
   * 1,080px down, whenever no heartbeat happened to fall between the host's move and the ask.
   *
   * `heard` is rewritten on every message (deleted, then set), so its key order IS arrival order.
   */
  const freshestState = (): PartyMessage | undefined => {
    const state = heard.get('state')
    const scroll = heard.get('scroll')
    if (state?.t !== 'state' || scroll?.t !== 'scroll') return state
    const order = [...heard.keys()]
    return order.indexOf('scroll') > order.indexOf('state') ? { ...state, y: scroll.y } : state
  }

  const clearArrival = () => {
    clearTimeout(arrivalTimer)
    if (state.status === 'active' && state.arrival) setState({ ...state, arrival: undefined })
  }

  const clearReports = () => {
    clearTimeout(statusTimer)
    clearTimeout(greet)
    statusTimer = greet = undefined
    status = told = undefined
    statuses.clear()
    heard.clear()
    grants = NO_GRANTS
    partyTracks = {}
  }

  // Chat and granted playback requests share a timeline in Stub. A restarted
  // room counts from one again, while the open chat keeps its earlier lines.
  const receive = (message: PartyMessage, { from, self, seq, at }: FeatureMessageMeta) => {
    if (message.t === 'name' || message.t === 'social' || message.t === 'ping' || message.t === 'pong') return
    if (isHostOnly(message)) {
      if (from !== core.leaderId()) return
      if (message.t === 'state') hear(message)
      if (self) return
      heard.delete(message.t)
      heard.set(message.t, message)
    }
    if (message.t === 'ask') {
      if (!allowed(grants, from, message.c)) return
      const last = lines.at(-1)
      if (last?.from === from && last.ask?.c === message.c) lines.pop()
      if (core.isLeader() && message.c === 'subs') choose('subtitles', message.sub, message.subLang)
      if (core.isLeader() && message.c === 'audio') choose('audio', message.audio, message.audioLang)
    }
    if (message.t === 'status' && core.isLeader() && !self) {
      const { t: _, ...update } = message
      statuses.set(from, { status: update, at: Date.now() })
    }
    if (message.t === 'chat' || message.t === 'ask') {
      const said = message.t === 'chat' ? { text: message.text } : { ask: message }
      const next = Math.max(seq, (lines.at(-1)?.seq ?? -1) + 1)
      lines.push({ seq: next, from, name: nameOf(from), at, self, ...said })
      if (lines.length > CHAT_KEEP) lines.shift()
    }
    tell(message, { replayed: false, from, self })
  }

  const remind = () => {
    greet ??= setTimeout(() => {
      greet = undefined
      if (core.isLeader()) send(whereWeAre())
    }, 100)
  }

  const { api: broadcast } = core.use(defineFeature(STUB_FEATURE, feature => {
    feature.onMessage((value, meta) => {
      if (value === null && !meta.self && core.isLeader()) return remind()
      const message = typeof value === 'string' && decodePartyMessage(value)
      if (message) receive(message, meta)
    }, { ignoreReplayed: true })

    let first = true
    feature.onActive(() => {
      first = true
      lines.length = 0
      issued = undefined
      chosen = {}
      beat = setInterval(() => {
        if (core.isLeader()) send(whereWeAre())
        else if (isWatchPath(hostPath())) sayStatus(true)
      }, STATE_HEARTBEAT_MS)
    })
    feature.onEnd(() => {
      clearInterval(beat)
      clearTimeout(arrivalTimer)
      clearReports()
      mine = FOLLOW_PARTY
      following = showPositions = true
      snapshot.playback = undefined
    })
    feature.onLeaderChange(({ reason }) => {
      const initial = first
      first = false
      if (!initial) {
        // A handoff changes whose controls and clock apply. Reconnecting to the
        // same leader also makes a playback report from before the break stale.
        clearReports()
        snapshot.playback = undefined
        if (reason !== 'init') {
          issued = undefined
          chosen = {}
        }
        if (state.status === 'active') setState({ ...state, revision: ++revision })
        if (core.isLeader()) remind()
        else feature.send(null)
      }
      if (!core.isLeader()) status = { status: { s: 'away' }, at: Date.now() }
    })
    feature.onMemberJoin(() => {
      if (!core.isLeader()) return
      if (state.status === 'active' && state.members > 5) remind()
      else send(whereWeAre())
    })
    feature.onMemberLeave(id => {
      if (state.status === 'active' && state.arrival === id) clearArrival()
      statuses.delete(id)
      // A denial applies again if the member returns.
      const entry = issued?.by[id]
      if (core.isLeader() && issued && entry && !Object.values(entry).includes(false)) {
        issued = { ...issued, by: Object.fromEntries(Object.entries(issued.by).filter(([key]) => key !== id)) }
        send(whereWeAre())
        setState({ ...state })
      }
    })
    return feature.send
  }))

  const finishActivity = () => {
    const previous = automatic
    automatic = undefined
    if (previous?.shared && !previous.stopping) previous.changed()
  }

  let previousMembers: readonly string[] = []
  core.subscribe(next => {
    if (next.status === 'joining') {
      previousMembers = []
      revision = 0
      if (!automatic) setState(next)
      return
    }
    if (next.status !== 'active') {
      const quiet = automatic && (automatic.stopping || !automatic.shared)
      finishActivity()
      if (quiet || next.status === 'idle') setState({ status: 'idle' })
      else if (next.status === 'ended') setState({ status: 'ended', reason: next.reason === 'owner-left' ? 'host-left' : next.reason })
      else setState({ status: 'failed', code: next.code as rooms.RoomsErrorCode })
      return
    }

    const arriving = next.isOwner && previousMembers.length > 0
      ? next.members.find(id => id !== next.self && !previousMembers.includes(id)) : undefined
    previousMembers = next.members
    if (arriving) {
      clearTimeout(arrivalTimer)
      arrivalTimer = setTimeout(clearArrival, 5_000)
    }
    const arrival = arriving ?? (state.status === 'active' ? state.arrival : undefined)
    setState({
      status: 'active', role: next.isLeader ? 'host' : 'guest', invite: next.invite, members: next.members.length,
      self: next.self, owner: next.owner,
      ...next.leader !== next.owner ? { leader: next.leader } : {},
      ...revision ? { revision } : {},
      ...automatic ? { automatic: true } : {},
      ...arrival ? { arrival } : {},
    })
    if (automatic && !automatic.shared && next.isOwner) {
      automatic.shared = true
      automatic.changed(next.invite)
    }
  })

  const hostActivity: PartyStore['hostActivity'] = (path, changed) => {
    if (state.status !== 'idle' || automatic || !isWatchPath(path)) return () => {}
    const request = { changed, shared: false, stopping: false }
    automatic = request
    snapshot.path = path
    snapshot.y = 0
    snapshot.playback = undefined
    void core.create()
    return () => {
      if (automatic !== request) return
      request.stopping = true
      void core.leave()
    }
  }

  const may = (control: Control) => state.status === 'active' && (core.isLeader() || allowed(grants, state.self, control))

  return {
    getState: () => state,
    subscribe: listener => { stateListeners.add(listener); return () => { stateListeners.delete(listener) } },
    onMessage: listener => { messageListeners.add(listener); return () => { messageListeners.delete(listener) } },
    create: () => { finishActivity(); return core.create() },
    hostActivity,
    join: invite => { finishActivity(); return core.join(invite) },
    resume: core.resume,
    leave: core.leave,
    transferLeader: core.transferLeader,
    reclaimLeader: core.reclaimLeader,
    send,
    setLocation: (path, y) => { snapshot.path = path; snapshot.y = y },
    setPlayback: playback => { snapshot.playback = playback; snapshot.playbackAt = Date.now() },
    issued: () => issued ?? NO_GRANTS,
    setGrants: next => {
      if (state.status !== 'active' || state.role !== 'host') return
      issued = next
      send(whereWeAre())
      setState({ ...state })
    },
    may,
    partyTrack: kind => kind === 'subtitles'
      ? localTrack(partyTracks.sub, partyTracks.subLang, playerTracks?.subtitles)
      : localTrack(partyTracks.audio, partyTracks.audioLang, playerTracks?.audio),
    setPartyTrack: (kind, id) => {
      if (state.status !== 'active') return
      if (state.role === 'host') choose(kind, id)
      else if (may(TRACK_CONTROL[kind])) {
        const tag = id === null ? undefined : trackLanguage(id)
        send(kind === 'subtitles' ? { t: 'ask', c: 'subs', sub: id, subLang: tag } : { t: 'ask', c: 'audio', audio: id, audioLang: tag })
      }
    },
    mine: kind => mine[kind],
    setMine: (kind, next) => { mine = { ...mine, [kind]: next }; setState({ ...state }) },
    playerTracks: () => playerTracks,
    setPlayerTracks: tracks => { playerTracks = tracks; setState({ ...state }) },
    invite: () => state.status === 'active' ? state.invite : undefined,
    hostClock: core.leaderClock,
    hostPath,
    following: () => following,
    setFollowing: on => { following = on; setState({ ...state }) },
    showPositions: () => showPositions,
    setShowPositions: show => { showPositions = show; setState({ ...state }) },
    replay: () => {
      // The state first, since it is the only one carrying a path and a position together, so a scroll
      // or a playback after it lands on the page it was meant for.
      for (const kind of ['state', 'nav', 'scroll', 'playback'] as const) {
        const message = kind === 'state' ? freshestState() : heard.get(kind)
        const from = core.leaderId()
        if (message && from) tell(message, { replayed: true, from, self: false })
      }
      if (!following) { following = true; setState({ ...state }) }
    },
    nameOf,
    personOf,
    onPresence: core.onPresence,
    roster: async () => core.roster().map(({ id, name, owner, self }) => ({ id, name, host: owner, self }))
      .sort((a, b) => Number(b.host) - Number(a.host) || Number(b.self) - Number(a.self)),
    chat: () => lines.map(line => {
      const name = nameOf(line.from) ?? line.name
      return name === line.name ? line : { ...line, name }
    }),
    setName: core.setName,
    name: core.name,
    kick: async id => { if (core.isOwner()) await core.kick(id) },
    ban: async id => { if (core.isOwner()) await core.ban(id) },
    playing: () => Boolean(snapshot.playback && !snapshot.playback.paused),
    setStatus: next => {
      if (state.status !== 'active' || state.role !== 'guest') return
      status = { status: next, at: Date.now() }
      sayStatus(false)
    },
    statuses: () => statuses,
    dismiss: core.dismiss,
  }
}
