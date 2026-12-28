export const PLUGIN_PARAM = 'plugins'

/**
 * What the parameter was called until 2026-09-09, still READ and never written.
 *
 * The link is the whole point of this module: an invite is a url someone pasted into a chat, and it
 * outlives the rename by however long that chat does. Reading both costs one line; not reading the
 * old one turns every shared invite into a page that silently adds nothing.
 */
const LEGACY_PLUGIN_PARAM = 'plugin'

const parse = (url: string, base?: string): URL | undefined => {
  try {
    return new URL(url, base)
  } catch {
    return undefined
  }
}

const dedupe = (uris: string[]): string[] => {
  const seen = new Set<string>()
  return uris.filter(uri => {
    const key = comparablePluginUri(uri)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// FKN canonicalizes a version away on install ('npm:x@1.2.3' registers as 'npm:x')
export const comparablePluginUri = (uri: string): string =>
  uri.trim().replace(/\/+$/, '').replace(/@\d[^@/]*$/, '')

/**
 * A source's address as a viewer typed it, in the form FKN's installer takes. A pasted link, `https://host[/path]`, is
 * read as a browser reads it and becomes `https:host`, its path written after an `@` in base64url as FKN writes one
 * (`https://host/one/` is `https:host@L29uZQ`). Anything else is handed over as typed, a link carrying a name, a
 * password, a query or a fragment among them, so what is no address of a source is refused as before.
 */
export const typedPluginUri = (typed: string): string => {
  const trimmed = typed.trim()
  const link = /^https:\/\/[^/]/i.test(trimmed) ? parse(trimmed) : undefined
  if (!link || link.username || link.password || /[?#]/.test(trimmed)) return trimmed
  const path = link.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '')
  return path ? `https:${link.host}@${btoa(path).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}` : `https:${link.host}`
}

// as URLSearchParams reads a '+' and a malformed escape
const decodePart = (part: string) => new URLSearchParams(`v=${part}`).get('v')!

const isPluginParam = (pair: string) => {
  const name = decodePart(pair.split('=', 1)[0]!)
  return name === PLUGIN_PARAM || name === LEGACY_PLUGIN_PARAM
}

/**
 * Read comma-separated lists and older repeated parameters together, in link order. FKN's app page writes the commas of a
 * list as `%2C`, and no address of a source has one of its own.
 */
export const readPluginUris = (url: string, base?: string): string[] =>
  dedupe([...parse(url, base)?.searchParams ?? []]
    .filter(([name]) => name === PLUGIN_PARAM || name === LEGACY_PLUGIN_PARAM)
    .flatMap(([, list]) => list.split(',').map(uri => uri.trim())))

/**
 * A path with its source list taken out, every other byte kept. Every address carries the viewer's own
 * sources, so two viewers on the same page compare equal only through this.
 */
export const withoutPluginUris = (path: string): string => {
  const end = path.includes('#') ? path.indexOf('#') : path.length
  const start = path.indexOf('?')
  if (start < 0 || start > end) return path
  const kept = path.slice(start + 1, end).split('&')
    .filter(pair => !isPluginParam(pair))
  return `${path.slice(0, start)}${kept.length ? `?${kept.join('&')}` : ''}${path.slice(end)}`
}

// not the URLSearchParams serializer: it percent-encodes ':' '@' '/', which every plugin address is
// made of, and these are legal unencoded in a query
const encodeUri = (uri: string) =>
  encodeURIComponent(uri)
    .replace(/%3A/g, ':')
    .replace(/%2F/g, '/')
    .replace(/%40/g, '@')

/** Replace same-origin source parameters with one sorted list. Omit it when no sources remain. */
export const writePluginUris = (url: string, uris: string[], base: string): string => {
  const parsed = parse(url, base)
  const from = parse(base)
  if (!parsed || !from || parsed.origin !== from.origin) return url
  parsed.searchParams.delete(PLUGIN_PARAM)
  // an url that arrives under the old name leaves under the new one, rather than carrying both
  parsed.searchParams.delete(LEGACY_PLUGIN_PARAM)
  const others = parsed.searchParams.toString()
  const plugins = dedupe(uris.map(uri => uri.trim())).sort().map(encodeUri).join(',')
  parsed.search = [others, plugins && `${PLUGIN_PARAM}=${plugins}`].filter(Boolean).join('&')
  return parsed.href
}
