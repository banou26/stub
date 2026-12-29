import { expose } from 'osra'

import { CHAPTERLESS_PLUGIN, PLAYER_ORIGIN } from './watch-stage-media'

// The source package tests/watch-stage.spec.ts mounts for its staged releases, two frames down: it
// frames a player at another origin (./watch-stage-nested-player.ts) as a plugin frames a nested player, and answers stub's calls
// as stub-plugin's src/ui/playback.ts does, its `focus` included, and reports first once the player is up, as
// @banou/media-player's mirror does at `ready`. Each episode runs 40 s, its ending from 2 to 20 s with a scene after
// it, and plays from 18.5 s; the second's file marks no ending. With `stageEndingCloses` on the window the ending closes
// the file instead, from 19 s, so Next and the player's Skip Ending are both due as it plays, and `offerEnding` goes to
// the player, whose answer comes back as `endingOffered`.
// Its `prepare` answers as stub-plugin's does: false unless the release is one it plays and its player's document has
// loaded, and false for the first `stagePrepareRefusals` asks on the window. Each ask is kept in `prepared`, with its
// answer. The player asks `late` to play on from 31.5 s, and `beat` for a report as a heartbeat would make one.

const DURATION = 40
const CHAPTERS = [{ start: 0, end: 2, title: 'Part A' }, { start: 2, end: 20, title: 'ED' }, { start: 20, end: 40, title: 'Part B' }]
const CHAPTERLESS = [{ start: 0, end: 20, title: 'Part A' }, { start: 20, end: 40, title: 'Part B' }]
const CLOSING = [{ start: 0, end: 19, title: 'Part A' }, { start: 19, end: 37, title: 'ED' }]

let frame: HTMLIFrameElement | undefined
let loaded = false
let ready = false
let ear: ((state: object) => void) | undefined
let fullscreenEar: (() => void) | undefined
let fullscreen = false
let state: { paused: boolean, time: number, ended: boolean, stopAtEnd?: boolean } = { paused: true, time: 0, ended: false }
let loadSubtitle: ((id: string) => void) | undefined
let tracks: { id: string }[] = []
let chapters = CHAPTERS
let endingOffered = true
const prepared: { uri?: string, url?: string, loaded: boolean, answer: boolean }[] = []
let refusals = (window as { stagePrepareRefusals?: number }).stagePrepareRefusals ?? 0
Object.assign(window, { prepared })

// block bodies throughout: a listener's tail call to postMessage loses its source in WebKit (HOR-1043)
const report = () => ear?.({ ...state, rate: 1, at: Date.now(), duration: DURATION, chapters, endingOffered })
const tell = () => { frame?.contentWindow?.postMessage({ fullscreen, tracks }, PLAYER_ORIGIN) }

addEventListener('message', event => {
  if (event.data === 'stage-plugin' && event.ports[0]) {
    expose(api, { transport: event.ports[0] })
    return
  }
  if (event.source !== frame?.contentWindow || event.origin !== PLAYER_ORIGIN) return
  const { type, id } = event.data as { type?: string, id?: string }
  if (type === 'ready') {
    ready = true
    tell()
    report()
  } else if (type === 'fullscreen') fullscreenEar?.()
  else if (type === 'play') {
    state = { paused: false, time: 18.5, ended: false }
    report()
  } else if (type === 'end' || type === 'sleep') {
    state = { paused: true, time: DURATION, ended: true, stopAtEnd: type === 'sleep' }
    const told = report()
    if (type === 'sleep') void Promise.resolve(told).then(() => { frame?.contentWindow?.postMessage({ ended: true }, PLAYER_ORIGIN) })
  } else if (type === 'load' && id) {
    loadSubtitle?.(id)
  } else if (type === 'skip-gone') {
    endingOffered = false
    report()
  } else if (type === 'late') {
    state = { paused: false, time: 31.5, ended: false }
    report()
  } else if (type === 'beat') {
    report()
  }
})

const api = {
  play: async ({ url, anime }: { url?: string, anime?: boolean }) => {
    chapters = url === `plugin-stream://stage${CHAPTERLESS_PLUGIN}` ? CHAPTERLESS : 'stageEndingCloses' in window ? CLOSING : CHAPTERS
    endingOffered = true
    frame = document.createElement('iframe')
    if (anime !== undefined) frame.dataset.anime = String(anime)
    loaded = false
    ready = false
    state = { paused: true, time: 0, ended: false }
    frame.addEventListener('load', () => { loaded = true }, { once: true })
    frame.src = `${PLAYER_ORIGIN}/player.html`
    frame.allow = 'autoplay; fullscreen'
    Object.assign(frame.style, { display: 'block', width: '100%', height: '100%', border: 'none' })
    document.body.replaceChildren(frame)
    return true
  },
  onPlayback: async (listener: (state: object) => void) => {
    ear = listener
    if (ready) report()
  },
  applyPlayback: async () => {},
  applyExternalSubtitles: async (list: { id: string }[]) => { tracks = list; tell() },
  onSubtitleLoadRequest: async (load: (id: string) => void) => { loadSubtitle = load },
  provideExternalSubtitle: async (id: string, content: string | null) => {
    frame?.contentWindow?.postMessage({ id, content }, PLAYER_ORIGIN)
  },
  onFullscreenRequest: async (listener: () => void) => { fullscreenEar = listener },
  applyFullscreen: async (active: boolean) => {
    fullscreen = active
    tell()
  },
  offerEnding: async (offered: boolean) => {
    frame?.contentWindow?.postMessage({ offered }, PLAYER_ORIGIN)
  },
  focus: async () => {
    const current = frame
    if (loaded) current?.focus()
    else current?.addEventListener('load', () => { if (current === frame && document.hasFocus()) current.focus() }, { once: true })
  },
  prepare: async ({ uri, url }: { uri?: string, url?: string }) => {
    const answer = loaded && Boolean(url?.startsWith('plugin-stream://')) && refusals-- <= 0
    prepared.push({ uri, url, loaded, answer })
    return answer
  },
}
