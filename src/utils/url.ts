/** Returns `value` trimmed when it parses as an `http:` or `https:` URL; `undefined` otherwise. */
export const safeHttpUrl = (value: string | null | undefined): string | undefined => {
  const trimmed = value?.trim()
  if (!trimmed) return undefined
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : undefined
  } catch {
    return undefined
  }
}

// A source can supply its own address. Never link to a package URI or a URL with embedded credentials.
export const sourceWebsite = (value?: string | null) => {
  const href = safeHttpUrl(value)
  if (!href) return
  const { username, password } = new URL(href)
  return username || password ? undefined : href
}
