import { STUB_UI_PROTOCOL, type UiCard, type UiHost, type UiPart, type UiResult, type UiScreen } from '../plugin-sdk'

/** Internal destinations never cross the frame boundary, including on Back and Forward. */
export type TitleRecord = Omit<UiCard, 'ref'> & { source: string, id: string | number }
export type PartRecord = Omit<UiPart, 'ref'> & { mediaUri: string, uri: string }
export type Destination = Exclude<UiScreen, { kind: 'title' }> | { kind: 'title', title: TitleRecord }
export type CataloguePage =
  | { cards: TitleRecord[], more?: boolean }
  | { card: TitleRecord, synopsis?: string, parts: PartRecord[], more?: boolean }
export type Selection = { title: TitleRecord, part?: PartRecord }
type Services = {
  read: (screen: Destination, page: number, signal: AbortSignal) => Promise<CataloguePage>
  navigate: (screen: Destination, scrollTop: number) => void
  open: (choice: Selection, scrollTop: number) => Promise<boolean>
}

const shape = (value: unknown, keys: string[]): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key))
const token = (value: unknown): value is string => typeof value === 'string' && /^[\w.-]{1,64}$/.test(value)
const offset = (n: number) => Number.isFinite(n) && n >= 0 && n <= 10_000_000
const plain = (s: string, length: number) => s.slice(0, length).replace(/<[^>]*>|[\u202a-\u202e\u2066-\u2069]/g, '').trim()
const cover = (url?: string) => url && url.length < 512 &&
  /^https:\/\/(?:s4\.anilist\.co\/file\/anilistcdn\/media\/(?:anime|manga)\/cover|images\.justwatch\.com\/poster)\/[\w./-]+$/.test(url)
  && !url.includes('..') ? url : undefined
const same = (a: TitleRecord, b: TitleRecord) => a.source === b.source && a.id === b.id && a.format === b.format

function remember<T>(table: Map<string, T>, item: T, size = 512) {
  if (table.size >= size) table.delete(table.keys().next().value!)
  const ref = crypto.randomUUID()
  table.set(ref, item)
  return ref
}

/** Stop waiting even if a remote or an underlying request ignores cancellation. */
export async function bounded<T>(promise: Promise<T>, signal: AbortSignal, ms = 15_000): Promise<T> {
  if (signal.aborted) {
    void promise.catch(() => {})
    signal.throwIfAborted()
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = Promise.withResolvers<never>()
  const abort = () => stop.reject(new Error('Stopped'))
  signal.addEventListener('abort', abort, { once: true })
  try {
    timer = setTimeout(abort, ms)
    return await Promise.race([promise, stop.promise])
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }
}

/** Each mount gets a fresh set of capabilities. Only api is sent to the plugin. */
export function createUiHost({ read, open, navigate }: Services) {
  const lifetime = new AbortController()
  const titles = new Map<string, TitleRecord>()
  const parts = new Map<string, { title: TitleRecord, part: PartRecord, page: number }>()
  const cursors = new Map<string, { key: string, page: number }>()
  const pending = new Map<string, AbortController>()
  let active = false
  let opening: AbortController | undefined
  let callbacks = 0
  let budget = 30
  let since = Date.now()
  const allowed = () => {
    if (Date.now() - since >= 10_000) { since = Date.now(); budget = 30 }
    return active && !opening && budget-- > 0
  }

  function destination(screen: UiScreen): Destination | undefined {
    if (!screen) return
    if (screen.kind === 'home' && shape(screen, ['kind'])) return { kind: 'home' }
    if (screen.kind === 'search' && shape(screen, ['kind', 'text']) && typeof screen.text === 'string'
      && screen.text.length <= 128 && screen.text.trim()) return { kind: 'search', text: screen.text.trim() }
    if (screen.kind === 'title' && shape(screen, ['kind', 'ref']) && token(screen.ref)) {
      const title = titles.get(screen.ref)
      if (title) return { kind: 'title', title }
    }
  }

  function card(value: TitleRecord, ref: string = remember(titles, value)): UiCard {
    return { ref, title: plain(value.title, 256), format: value.format, year: value.year, art: cover(value.art) }
  }

  function project(data: CataloguePage, dest: Destination, screen: UiScreen, key: string, page: number): UiResult {
    const next = data.more && page < 100 ? remember(cursors, { key, page: page + 1 }, 128) : undefined
    if (dest.kind !== 'title' && 'cards' in data) {
      return { tag: 'results', cards: data.cards.slice(0, 24).map(value => card(value)), next, settled: true }
    }
    if (screen.kind !== 'title' || dest.kind !== 'title' || !('card' in data) || !same(dest.title, data.card)) return { tag: 'unavailable' }
    return {
      tag: 'title', card: card(data.card, screen.ref), synopsis: data.synopsis && plain(data.synopsis, 4000), next, settled: true,
      parts: data.parts.slice(0, 40).map(part => ({
        ref: remember(parts, { title: data.card, part, page }), kind: part.kind, number: part.number,
        season: part.season, title: part.title && plain(part.title, 256),
      })),
    }
  }

  const api: UiHost = {
    async browse(request, receive) {
      if (typeof receive !== 'function') return
      const send = async (result: UiResult) => {
        if (callbacks >= 6) return
        callbacks++
        try {
          await bounded(Promise.resolve(receive(result)), lifetime.signal, 5000)
        } catch { /* disconnected */ } finally { callbacks-- }
      }
      if (!allowed() || !shape(request, ['id', 'screen', 'cursor']) || !token(request.id)
        || pending.has(request.id) || pending.size >= 4) return send({ tag: 'denied' })
      const { id, screen, cursor } = request
      const dest = destination(screen)
      if (!dest) return send({ tag: 'denied' })
      const key = screen.kind === 'title' ? screen.ref : JSON.stringify(dest)
      const next = token(cursor) && cursors.get(cursor)
      if (cursor !== undefined && (!next || next.key !== key)) return send({ tag: 'denied' })
      const page = next ? next.page : 1
      const controller = new AbortController()
      pending.set(id, controller)
      try {
        let result: UiResult
        try {
          const data = await bounded(read(dest, page, controller.signal), controller.signal)
          controller.signal.throwIfAborted()
          result = project(data, dest, screen, key, page)
        } catch {
          result = { tag: controller.signal.aborted ? 'cancelled' : 'unavailable' }
        }
        if (active) await send(result)
      } finally {
        controller.abort()
        pending.delete(id)
      }
    },
    async cancel(id) {
      if (token(id)) pending.get(id)?.abort()
    },
    async navigate(screen, scrollTop = 0) {
      const dest = allowed() && offset(scrollTop) && destination(screen)
      if (!dest) return false
      navigate(dest, scrollTop)
      return true
    },
    async requestOpen(ref, scrollTop = 0) {
      if (!allowed() || !token(ref) || !offset(scrollTop)) return 'stale'
      const issued = parts.get(ref)
      const title = issued?.title ?? titles.get(ref)
      if (!title) return 'stale'
      const job = new AbortController()
      opening = job
      const signal = AbortSignal.any([job.signal, lifetime.signal, AbortSignal.timeout(15_000)])
      try {
        const answer = await bounded(read({ kind: 'title', title }, issued?.page ?? 1, signal), signal)
        if (signal.aborted || !active || !('card' in answer) || !same(title, answer.card)) return 'stale'
        const part = issued && answer.parts.find(p => p.kind === issued.part.kind && p.uri === issued.part.uri
          && p.mediaUri === issued.part.mediaUri && p.number === issued.part.number && p.season === issued.part.season)
        if (issued && !part) return 'stale'
        return await open({ title: answer.card, part }, scrollTop) ? 'opened' : 'declined'
      } catch { return 'stale' } finally { if (opening === job) opening = undefined }
    },
  }

  return {
    api,
    enable(description: unknown) {
      if (lifetime.signal.aborted || !shape(description, ['protocol', 'screens']) || description.protocol !== STUB_UI_PROTOCOL) return false
      const list = description.screens
      if (!Array.isArray(list) || list.length !== 3 || !['home', 'search', 'title'].every(key => list.includes(key))) return false
      active = true
      return true
    },
    restore(dest: Destination): UiScreen {
      // Browser Back can move on while a fresh membership lookup is in flight.
      opening?.abort()
      opening = undefined
      for (const job of pending.values()) job.abort()
      return dest.kind === 'title' ? { kind: 'title', ref: remember(titles, dest.title) } : { ...dest }
    },
    close() {
      active = false
      lifetime.abort()
      for (const job of pending.values()) job.abort()
      pending.clear()
      titles.clear()
      parts.clear()
      cursors.clear()
    },
  }
}
