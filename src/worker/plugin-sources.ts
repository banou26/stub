// nothing here touches the graph or the source barrel, so it stays importable outside a browser

import type { ExternalSubtitleFormat } from '@banou/media-player'
import type {
  CatalogAction,
  CatalogActionIcon,
  CatalogActionResult,
  CatalogBadge,
  CatalogItem,
  CatalogMetric,
  CatalogQueryContext,
  CatalogTone,
  PluginChapter,
  PluginSettingField,
  PluginSettingKind,
  PluginValues,
  SourceAccess,
  SourceAccount,
  SourceCheck,
  SubtitleQueryContext,
} from '../plugin-api'

import { films, regionalServices, services } from '../sources/streaming/services'
import { providers } from '../sources/publishers/providers'
import { normalizeSubtitleLanguage } from '../subtitles/languages'

/** A short lowercase token. Origins name things across the store, the UI and the uri grammar. */
export const PLUGIN_ORIGIN_TOKEN = /^[a-z0-9][a-z0-9-]{0,31}$/

export type PluginSourceInput = {
  origin?: unknown
  originUrl?: unknown
  name?: unknown
  icon?: unknown
  color?: unknown
  isApiOnly?: unknown
  metadataOnly?: unknown
  subtitlesOnly?: unknown
  access?: unknown
  supportedUris?: unknown
  chapters?: unknown
  read?: unknown
  resolvers?: unknown
}

/** Everything about a source except its resolvers, which only extractor.ts can build. */
export type PluginSourceMeta = {
  origin: string
  originUrl: string
  name: string
  icon: string | null
  color: string | null
  isApiOnly: boolean
  metadataOnly: boolean
  subtitlesOnly: boolean
  access: SourceAccess
  supportedUris?: readonly string[]
}

export type RejectedSource = { origin: string, reason: string }

/** What the page learns of a source that registered: how Settings names and draws its card, and what Play weighs. */
export type RegisteredSource = Pick<PluginSourceMeta, 'origin' | 'originUrl' | 'name' | 'icon' | 'isApiOnly' | 'access'> & {
  subtitlesOnly?: true
  hasSubtitles?: true
  hasSubtitlePicker?: true
  hasCatalog?: true
  hasPlayer?: true
  hasReader?: true
}

/** Keep a chapter in its source's namespace and a single /read path segment. Copy data fields only. */
export const readPluginChapters = (origin: string, answer: unknown): PluginChapter[] => {
  if (!Array.isArray(answer)) return []
  const seen = new Set<string>()
  const chapters: PluginChapter[] = []
  for (const entry of answer.slice(0, 5_000)) {
    if (!isObject(entry)) continue
    const { uri, number, title, language, releaseDate, access } = entry
    if (typeof uri !== 'string' || !uri.startsWith(origin + ':') || seen.has(uri) ||
      !/^[a-zA-Z0-9._~-]{1,512}$/.test(uri.slice(origin.length + 1))) continue
    if (number != null && (typeof number !== 'number' || !Number.isFinite(number) || number < 0)) continue
    if (access != null && access !== 'account' && access !== 'paid' && access !== 'none') continue
    seen.add(uri)
    chapters.push({
      uri,
      ...typeof number === 'number' ? { number } : {},
      ...typeof title === 'string' && title.trim() ? { title: title.trim().slice(0, 512) } : {},
      ...typeof language === 'string' && /^[a-z]{2,3}(-[a-z0-9]{1,8})*$/i.test(language) ? { language: language.split('-')[0]!.toLowerCase() } : {},
      ...typeof releaseDate === 'string' && releaseDate.length <= 40 && Number.isFinite(Date.parse(releaseDate)) ? { releaseDate } : {},
      ...access ? { access } : {},
    })
  }
  return chapters
}

// Some built-in services also have a historical stream-<code> origin.
const builtInSites = new Map<string, { host: string, aliases?: string[] }>([
  ...regionalServices,
  ...services.map(site => ['stream-' + site.code, site] as const),
  ...[...films, ...providers].map(site => [site.origin, site] as const),
])

// the single-source shape stays supported: it is what the example plugin and every plugin written before this sends
/**
 * The sources a payload declares, each validated on its own.
 *
 * A payload is either ONE source, or a `sources` list so a single package can ship a family of them. The single shape stays supported because it
 * is what the example plugin and every plugin written before this sends.
 *
 * A source in a family is an ordinary standalone source that happens to arrive over a shared
 * connection. So a malformed one is REPORTED and skipped, never fatal to its siblings: the same rule
 * the fan-out follows for a failing extractor and the source layer follows for a bad record. Dropping
 * the whole family because one entry is wrong would make a package strictly more fragile than the
 * same sources shipped separately, which is backwards.
 */
export const readPluginSources = (
  payload: PluginSourceInput & { sources?: unknown },
  pluginUri: string
): { sources: { meta: PluginSourceMeta, source: PluginSourceInput }[], rejected: RejectedSource[] } => {
  const incoming: PluginSourceInput[] =
    Array.isArray(payload.sources) && payload.sources.length
      ? payload.sources as PluginSourceInput[]
      : [payload]

  const sources: { meta: PluginSourceMeta, source: PluginSourceInput }[] = []
  const rejected: RejectedSource[] = []
  const claimed = new Set<string>()

  for (const source of incoming) {
    const origin = typeof source.origin === 'string' ? source.origin : ''
    const site = builtInSites.get(origin)
    if (site && typeof source.originUrl === 'string') {
      const host = URL.parse(source.originUrl)?.hostname
      if (host && (host === site.host || site.aliases?.includes(host))) continue
    }
    if (!PLUGIN_ORIGIN_TOKEN.test(origin)) {
      rejected.push({ origin: origin || '(none)', reason: 'origin must be a short lowercase token' })
      continue
    }
    if (claimed.has(origin)) {
      rejected.push({ origin, reason: `declared twice by '${pluginUri}'` })
      continue
    }
    claimed.add(origin)
    const supportedUris = Array.isArray(source.supportedUris)
      ? [...new Set(source.supportedUris.filter((uri): uri is string => typeof uri === 'string' && PLUGIN_ORIGIN_TOKEN.test(uri)))]
      : []
    sources.push({
      source,
      meta: {
        origin,
        originUrl: typeof source.originUrl === 'string' ? source.originUrl : '',
        name: typeof source.name === 'string' && source.name ? source.name.slice(0, 64) : origin,
        icon: typeof source.icon === 'string' ? source.icon : null,
        color: typeof source.color === 'string' ? source.color : null,
        isApiOnly: source.isApiOnly === true,
        metadataOnly: source.metadataOnly === true,
        subtitlesOnly: source.subtitlesOnly === true,
        access: source.access === 'account' || source.access === 'paid' ? source.access : 'none',
        ...(supportedUris.length ? { supportedUris } : {}),
      },
    })
  }

  return { sources, rejected }
}

/** How long a source has to answer `account`. The connection has no time limit of its own, and Play waits for the answer. */
export const ACCOUNT_WAIT_MS = 3_000

const ACCOUNT_STATES: readonly unknown[] = ['signed-in', 'signed-out', 'no-plan'] satisfies SourceAccount[]

/** A source's `account` answer, or undefined for one that is late, rejected or of any other value. */
export const askAccount = (account: () => Promise<unknown>): Promise<SourceAccount | undefined> =>
  Promise.race([
    Promise.resolve().then(account).then(state => ACCOUNT_STATES.includes(state) ? state as SourceAccount : undefined, () => undefined),
    new Promise<undefined>(resolve => setTimeout(resolve, ACCOUNT_WAIT_MS)),
  ])

/** How long a source has to answer `check`, as for `account`. */
export const CHECK_WAIT_MS = 3_000

/** Whether `url` is on `originUrl`'s host or one below it, with its scheme. */
const onSite = (url: string, originUrl: string) => {
  try {
    const page = new URL(url)
    const site = new URL(originUrl)
    return (page.protocol === 'https:' || page.protocol === 'http:') && !page.username && !page.password
      && page.protocol === site.protocol && page.port === site.port
      && (page.hostname === site.hostname || page.hostname.endsWith(`.${site.hostname}`))
  } catch {
    return false
  }
}

/** A source's `check` answer, or undefined for none, and for one that is late, rejected, malformed, or off the site of `originUrl`. */
export const askCheck = (check: () => Promise<unknown>, originUrl: string): Promise<SourceCheck | undefined> =>
  Promise.race([
    Promise.resolve().then(check).then((answer): SourceCheck | undefined => {
      if (!isObject(answer) || typeof answer.url !== 'string' || typeof answer.passed !== 'string' || !answer.passed.trim()) return undefined
      if (!onSite(answer.url, originUrl)) return undefined
      const { url, passed, backend } = answer
      return backend === 'extension' || backend === 'cloud' ? { url, passed, backend } : { url, passed }
    }, () => undefined),
    new Promise<undefined>(resolve => setTimeout(resolve, CHECK_WAIT_MS)),
  ])

/** Tells a source the viewer finished or dismissed its check, waiting CHECK_WAIT_MS at most, a rejection included. */
export const tellCheckDone = (done: (backend?: SourceCheck['backend']) => Promise<unknown>, backend?: SourceCheck['backend']): Promise<void> =>
  Promise.race([
    Promise.resolve().then(() => backend ? done(backend) : done()).then(() => {}, () => {}),
    new Promise<void>(resolve => setTimeout(resolve, CHECK_WAIT_MS)),
  ])

/** How long a plugin has to take its values. The connection has no time limit of its own, and its sources wait for this. */
export const CONFIGURE_WAIT_MS = 3_000

/**
 * Hands a plugin its values, settling within CONFIGURE_WAIT_MS. What a plugin rejects with is dropped unread, since it
 * may quote a value and a caller could log it.
 */
export const handValues = (configure: (values: PluginValues) => Promise<unknown>, values: PluginValues): Promise<unknown> =>
  Promise.race([
    Promise.resolve().then(() => configure(values)).catch(() => {}),
    new Promise(resolve => setTimeout(resolve, CONFIGURE_WAIT_MS)),
  ])

type PluginEdge = { node: unknown, relation: string }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const FIELD_KINDS: readonly unknown[] = ['text', 'url', 'secret'] satisfies PluginSettingKind[]

/** The fields a connection lists. As with a source, a malformed or repeated one costs only itself. */
export const readPluginSettings = (settings: unknown): PluginSettingField[] => {
  if (!Array.isArray(settings)) return []
  const claimed = new Set<string>()
  return settings.flatMap((field: unknown) => {
    if (!isObject(field) || typeof field.key !== 'string' || !field.key || typeof field.label !== 'string' || !field.label) return []
    // `in {}`: a value read back by a key like `constructor` would be Object's own member, not what was entered
    if (!FIELD_KINDS.includes(field.kind) || claimed.has(field.key) || field.key in {}) return []
    claimed.add(field.key)
    return [{ key: field.key, label: field.label.slice(0, 64), kind: field.kind as PluginSettingKind, required: field.required === true }]
  })
}

// a bare row names a media by uri, or by origin and id; the uri is derived when only the pair is there
const asRow = (value: unknown): Record<string, unknown> | undefined => {
  if (!isObject(value)) return undefined
  if (typeof value.uri === 'string') return value
  if (typeof value.origin === 'string' && typeof value.id === 'string') return { ...value, uri: `${value.origin}:${value.id}` }
  return undefined
}

const readHandle = (handle: unknown, depth: number): PluginEdge | undefined => {
  if (isObject(handle) && 'node' in handle) {
    if (!isObject(handle.node)) return undefined
    return { ...handle, node: readPluginHandles(handle.node, depth), relation: typeof handle.relation === 'string' ? handle.relation : 'SAME_AS' }
  }
  const row = asRow(handle)
  return row ? { node: readPluginHandles(row, depth), relation: 'SAME_AS' } : undefined
}

const readHandles = (handles: unknown, depth: number): PluginEdge[] =>
  Array.isArray(handles) && depth > 0
    ? handles.map(handle => readHandle(handle, depth - 1)).filter((edge): edge is PluginEdge => edge !== undefined)
    : []

/**
 * A plugin's media with its handles in the shape the store reads.
 *
 * `stub-source@1` plugins were written against `handles: [Media!]!`, a bare list of the rows a media is
 * the same as, and some still send it: a source plugin may restate the cluster's handles as
 * bare rows. The schema made a handle an edge, `{ node, relation }`, on 2026-09-04 and the worker read
 * `handle.node` from then on, so a bare row was an edge with no node, the unwrap dereferenced it, and
 * the shared insert batch rejected for every extractor in it, first-party sources included
 * (2026-09-05, on the deployed site). A bare row reads as the SAME_AS it always meant; an edge passes
 * through with its node read the same way; anything that is neither is dropped. Episodes' handles are
 * read alike. The depth cap bounds a self-referencing payload.
 */
export const readPluginHandles = <T>(media: T, depth = 4): T => {
  if (!isObject(media)) return media
  const episodes = Array.isArray(media.episodes)
    ? media.episodes.map(episode => isObject(episode) ? { ...episode, handles: readHandles(episode.handles, 1) } : episode)
    : media.episodes
  return { ...media, handles: readHandles(media.handles, depth), episodes } as T
}

/** One plugin payload (`media`, `similarMedia`, `containingMedia` or `mediaPage`) with every media it carries read by `readPluginHandles`. */
export const readPluginPayload = (field: 'media' | 'mediaPage' | 'similarMedia' | 'containingMedia', payload: any): any => {
  if (!isObject(payload)) return payload
  if (field === 'mediaPage') {
    const nodes = (payload.mediaPage as { nodes?: unknown } | undefined)?.nodes
    return Array.isArray(nodes)
      ? { ...payload, mediaPage: { ...(payload.mediaPage as object), nodes: nodes.map(node => readPluginHandles(node)) } }
      : payload
  }
  return payload[field] ? { ...payload, [field]: readPluginHandles(payload[field]) } : payload
}

export const SUBTITLE_FIND_WAIT_MS = 10_000
export const SUBTITLE_LOAD_WAIT_MS = 15_000
export const MAX_INLINE_SUBTITLE_BYTES = 5 * 1024 * 1024

const utf8Encoder = new TextEncoder()

/** Returns true when `value`'s UTF-8 byte length exceeds `maxBytes`. */
export const exceedsUtf8ByteLimit = (value: string, maxBytes: number): boolean => {
  if (value.length > maxBytes) return true
  if (value.length * 3 <= maxBytes) return false
  return utf8Encoder.encode(value).byteLength > maxBytes
}

export type NormalizedPluginSubtitle = {
  id: string
  language: string
  label: string
  format: ExternalSubtitleFormat
  content?: string
  url?: string
  hasLoader?: true
  source: 'plugin'
  sourceName: string
  pluginOrigin: string
  remoteTrackId: string
  release?: string
  group?: string
  hearingImpaired?: boolean
  downloads?: number
}

const SUBTITLE_FORMATS: readonly unknown[] = ['srt', 'ass', 'vtt'] satisfies ExternalSubtitleFormat[]

const sanitizeSubtitleText = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const cleaned = value.replace(/[\u2013\u2014]/g, '-').trim()
  return cleaned || undefined
}

const allowedSubtitleUrl = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || !value.trim()) return undefined
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : undefined
  } catch {
    return undefined
  }
}

/** Validates and namespaces subtitle track entries returned by a plugin source. */
export const readPluginSubtitles = (
  origin: string,
  sourceName: string,
  raw: unknown,
  hasLoader: boolean,
): NormalizedPluginSubtitle[] => {
  const list = Array.isArray(raw) ? raw : isObject(raw) ? [raw] : []
  const seen = new Set<string>()
  const out: NormalizedPluginSubtitle[] = []

  for (const item of list) {
    if (!isObject(item)) continue
    const remoteTrackId = typeof item.id === 'string' ? item.id.trim() : ''
    if (!remoteTrackId || seen.has(remoteTrackId)) continue
    const label = sanitizeSubtitleText(item.label)
    if (!label || !SUBTITLE_FORMATS.includes(item.format)) continue
    const content = typeof item.content === 'string' && !exceedsUtf8ByteLimit(item.content, MAX_INLINE_SUBTITLE_BYTES)
      ? item.content
      : undefined
    const url = allowedSubtitleUrl(item.url)
    if (content === undefined && !url && !hasLoader) continue
    seen.add(remoteTrackId)

    const release = sanitizeSubtitleText(item.release)
    const group = sanitizeSubtitleText(item.group)
    out.push({
      id: `plugin:${origin}:${remoteTrackId}`,
      language: normalizeSubtitleLanguage(typeof item.language === 'string' ? item.language : undefined),
      label,
      format: item.format as ExternalSubtitleFormat,
      ...(content !== undefined ? { content } : {}),
      ...(url ? { url } : {}),
      ...(hasLoader ? { hasLoader: true as const } : {}),
      source: 'plugin',
      sourceName,
      pluginOrigin: origin,
      remoteTrackId,
      ...(release ? { release } : {}),
      ...(group ? { group } : {}),
      ...(item.hearingImpaired === true ? { hearingImpaired: true } : {}),
      ...(typeof item.downloads === 'number' && Number.isFinite(item.downloads) && item.downloads >= 0 ? { downloads: item.downloads } : {}),
    })
  }
  return out
}

/** Queries one plugin's `findSubtitles`, bounded by `SUBTITLE_FIND_WAIT_MS` and isolating rejections. */
export const askPluginSubtitles = (
  find: (context: SubtitleQueryContext) => Promise<unknown>,
  context: SubtitleQueryContext,
): Promise<unknown> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    Promise.resolve().then(() => find(context)).catch(() => []),
    new Promise<unknown[]>(resolve => { timer = setTimeout(() => resolve([]), SUBTITLE_FIND_WAIT_MS) }),
  ]).finally(() => clearTimeout(timer))
}

/** Fetches one plugin subtitle track's text via `loadSubtitle`, bounded by `SUBTITLE_LOAD_WAIT_MS`. */
export const askPluginSubtitleContent = (
  load: (trackId: string) => Promise<unknown>,
  trackId: string,
): Promise<string | undefined> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    Promise.resolve().then(() => load(trackId)).then(
      text => typeof text === 'string' && text.length > 0 && !exceedsUtf8ByteLimit(text, MAX_INLINE_SUBTITLE_BYTES) ? text : undefined,
      () => undefined,
    ),
    new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), SUBTITLE_LOAD_WAIT_MS) }),
  ]).finally(() => clearTimeout(timer))
}

export const CATALOG_DESCRIBE_WAIT_MS = 5_000
export const CATALOG_ACTION_WAIT_MS = 15_000
export const MAX_DOWNLOAD_BYTES = 5 * 1024 * 1024
export const MAX_COPY_CHARS = 16_384

const CATALOG_TONES: readonly unknown[] = ['neutral', 'positive', 'warning', 'muted'] satisfies CatalogTone[]
const CATALOG_ACTION_ICONS: readonly unknown[] = ['copy', 'download', 'external', 'info', 'action'] satisfies CatalogActionIcon[]

const cleanCatalogText = (value: unknown, maxLength = 512): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, maxLength) : undefined
}

const readCatalogStringArray = (value: unknown, maxItems = 16, maxLength = 64): string[] | undefined => {
  if (!Array.isArray(value)) return undefined
  const items: string[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    const cleaned = cleanCatalogText(entry, maxLength)
    if (!cleaned || seen.has(cleaned)) continue
    seen.add(cleaned)
    items.push(cleaned)
    if (items.length >= maxItems) break
  }
  return items.length ? items : undefined
}

const readCatalogBadges = (raw: unknown): CatalogBadge[] | undefined => {
  if (!Array.isArray(raw)) return undefined
  const out: CatalogBadge[] = []
  const seen = new Set<string>()
  for (const badge of raw) {
    if (!isObject(badge)) continue
    const id = cleanCatalogText(badge.id, 64)
    const label = cleanCatalogText(badge.label, 64)
    if (!id || !label || seen.has(id)) continue
    seen.add(id)
    out.push({
      id,
      label,
      ...(CATALOG_TONES.includes(badge.tone) ? { tone: badge.tone as CatalogTone } : {}),
      ...(badge.filterable === true ? { filterable: true } : {}),
    })
    if (out.length >= 16) break
  }
  return out.length ? out : undefined
}

const readCatalogMetrics = (raw: unknown): CatalogMetric[] | undefined => {
  if (!Array.isArray(raw)) return undefined
  const out: CatalogMetric[] = []
  const seen = new Set<string>()
  for (const metric of raw) {
    if (!isObject(metric)) continue
    const id = cleanCatalogText(metric.id, 64)
    const label = cleanCatalogText(metric.label, 64)
    if (!id || !label || seen.has(id)) continue
    if (typeof metric.value !== 'number' || !Number.isFinite(metric.value)) continue
    seen.add(id)
    const display = cleanCatalogText(metric.display, 64)
    out.push({
      id,
      label,
      value: metric.value,
      ...(display ? { display } : {}),
      ...(metric.sort === 'asc' || metric.sort === 'desc' ? { sort: metric.sort } : {}),
      ...(CATALOG_TONES.includes(metric.tone) ? { tone: metric.tone as CatalogTone } : {}),
    })
    if (out.length >= 16) break
  }
  return out.length ? out : undefined
}

const readCatalogActions = (raw: unknown): CatalogAction[] | undefined => {
  if (!Array.isArray(raw)) return undefined
  const out: CatalogAction[] = []
  const seen = new Set<string>()
  for (const action of raw) {
    if (!isObject(action)) continue
    const id = cleanCatalogText(action.id, 64)
    const label = cleanCatalogText(action.label, 64)
    if (!id || !label || seen.has(id)) continue
    seen.add(id)
    out.push({
      id,
      label,
      ...(CATALOG_ACTION_ICONS.includes(action.icon) ? { icon: action.icon as CatalogActionIcon } : {}),
    })
    if (out.length >= 8) break
  }
  return out.length ? out : undefined
}

/** Validates generic declarative catalogue item records returned by a plugin source. */
export const readCatalogItems = (raw: unknown, allowedUris?: ReadonlySet<string>): CatalogItem[] => {
  if (!Array.isArray(raw)) return []
  const out: CatalogItem[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!isObject(item)) continue
    const uri = cleanCatalogText(item.uri, 1024)
    const title = cleanCatalogText(item.title, 512)
    if (!uri || !title || seen.has(uri)) continue
    if (allowedUris && !allowedUris.has(uri)) continue
    seen.add(uri)

    const rawTitle = cleanCatalogText(item.rawTitle, 1024)
    const subtitle = cleanCatalogText(item.subtitle, 256)
    const resolution = typeof item.resolution === 'number' && Number.isFinite(item.resolution) && item.resolution > 0 ? item.resolution : undefined
    const videoQualities = readCatalogStringArray(item.videoQualities)
    const audioQualities = readCatalogStringArray(item.audioQualities)
    const audioLanguages = readCatalogStringArray(item.audioLanguages)
    const subtitleLanguages = readCatalogStringArray(item.subtitleLanguages)
    const sizeBytes = typeof item.sizeBytes === 'number' && Number.isFinite(item.sizeBytes) && item.sizeBytes >= 0 ? item.sizeBytes : undefined
    const sizeText = cleanCatalogText(item.sizeText, 64)
    const publishedAt = typeof item.publishedAt === 'number' && Number.isFinite(item.publishedAt) && item.publishedAt > 0 ? item.publishedAt : undefined
    const badges = readCatalogBadges(item.badges)
    const metrics = readCatalogMetrics(item.metrics)
    const actions = readCatalogActions(item.actions)

    out.push({
      uri,
      title,
      ...(rawTitle ? { rawTitle } : {}),
      ...(subtitle ? { subtitle } : {}),
      ...(resolution !== undefined ? { resolution } : {}),
      ...(videoQualities ? { videoQualities } : {}),
      ...(audioQualities ? { audioQualities } : {}),
      ...(audioLanguages ? { audioLanguages } : {}),
      ...(subtitleLanguages ? { subtitleLanguages } : {}),
      ...(sizeBytes !== undefined ? { sizeBytes } : {}),
      ...(sizeText ? { sizeText } : {}),
      ...(publishedAt !== undefined ? { publishedAt } : {}),
      ...(badges ? { badges } : {}),
      ...(metrics ? { metrics } : {}),
      ...(actions ? { actions } : {}),
    })
  }
  return out
}

const allowedCatalogOpenUrl = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || !value.trim()) return undefined
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : undefined
  } catch {
    return undefined
  }
}

const sanitizeDownloadFilename = (value: unknown): string => {
  const cleaned = cleanCatalogText(value, 256)?.replace(/[\\/\0\r\n]/g, '_').replace(/^\.+/, '')
  return cleaned || 'download'
}

const decodedBase64Bytes = (raw: string): string | undefined => {
  const compact = raw.replace(/\s+/g, '')
  if (!compact || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact) || compact.length % 4 === 1) return undefined
  if (compact.includes('=') && compact.length % 4 !== 0) return undefined
  const padding = compact.endsWith('==') ? 2 : compact.endsWith('=') ? 1 : 0
  const bytes = Math.floor((compact.length * 3) / 4) - padding
  if (bytes <= 0 || bytes > MAX_DOWNLOAD_BYTES) return undefined
  return compact
}

/** Validates the declarative browser outcome returned by `runCatalogAction`. */
export const readCatalogActionResult = (raw: unknown): CatalogActionResult | null => {
  if (!isObject(raw) || typeof raw.kind !== 'string') return null
  const message = cleanCatalogText(raw.message, 256)
  switch (raw.kind) {
    case 'done':
    case 'refresh':
    case 'error':
      return { kind: raw.kind, ...(message ? { message } : {}) }
    case 'copy': {
      if (typeof raw.text !== 'string' || raw.text.length === 0 || raw.text.length > MAX_COPY_CHARS) return null
      return { kind: 'copy', text: raw.text, ...(message ? { message } : {}) }
    }
    case 'download': {
      if (typeof raw.base64 !== 'string') return null
      const base64 = decodedBase64Bytes(raw.base64)
      if (!base64) return null
      const mimeType = cleanCatalogText(raw.mimeType, 128)
      return {
        kind: 'download',
        filename: sanitizeDownloadFilename(raw.filename),
        ...(mimeType ? { mimeType } : {}),
        base64,
        ...(message ? { message } : {}),
      }
    }
    case 'open': {
      const url = allowedCatalogOpenUrl(raw.url)
      return url ? { kind: 'open', url } : null
    }
    default:
      return null
  }
}

/** Queries one plugin's `catalogItems`, bounded by `CATALOG_DESCRIBE_WAIT_MS` and isolating rejections. */
export const askPluginCatalogItems = (
  describe: (uris: string[], context?: CatalogQueryContext) => Promise<unknown>,
  uris: string[],
  context?: CatalogQueryContext,
): Promise<unknown> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    Promise.resolve().then(() => describe(uris, context)).catch(() => []),
    new Promise<unknown[]>(resolve => { timer = setTimeout(() => resolve([]), CATALOG_DESCRIBE_WAIT_MS) }),
  ]).finally(() => clearTimeout(timer))
}

/** Runs one plugin's `runCatalogAction`, bounded by `CATALOG_ACTION_WAIT_MS` and isolating rejections. */
export const askPluginCatalogAction = (
  run: (uri: string, actionId: string) => Promise<unknown>,
  uri: string,
  actionId: string,
): Promise<unknown> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    Promise.resolve().then(() => run(uri, actionId)).catch(() => null),
    new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), CATALOG_ACTION_WAIT_MS) }),
  ]).finally(() => clearTimeout(timer))
}
