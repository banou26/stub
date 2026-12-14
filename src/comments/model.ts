/** A chapter edition or video discussion. An empty language denotes a multilingual discussion. */
export type CommentSource = {
  origin: 'webtoon' | 'naver' | 'tapas' | 'anilist' | 'trakt'
  uri: string
  language: string
}

/** Plain text only. Keep these page-local. The time, when the site gives one, is Unix milliseconds. */
export type ReaderComment = {
  key: string
  source: CommentSource
  name: string
  avatar?: string
  at?: number
  text: string
  likes: number
  dislikes: number
  replies: number
  spoiler: boolean
  attachment?: 'gif' | 'sticker'
}

/** The entire visible list after a page or retry. Failed sources are retried separately from More. */
export type CommentSnapshot = {
  comments: ReaderComment[]
  failed: CommentSource[]
  more: boolean
}

/** Only hosts seen serving this platform's profile pictures. WEBTOON has not supplied one yet. */
export const avatarOf = (source: CommentSource, raw: unknown): string | undefined => {
  if (typeof raw !== 'string') return
  const url = URL.parse(raw.startsWith('//') ? 'https:' + raw : raw)
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return
  if (source.origin === 'anilist' && url.hostname === 's4.anilist.co') return url.href
  if (source.origin === 'trakt' && ['media.trakt.tv', 'secure.gravatar.com'].includes(url.hostname)) return url.href
  if (source.origin === 'tapas' && url.hostname === 'us-a.tapas.io') return url.href
  if (source.origin === 'naver' && ['kw-wcommunity-phinf.pstatic.net', 'kw-swcommunity-phinf.pstatic.net'].includes(url.hostname)) return url.href
}

/** Only public counts belong on a comment. Missing or hidden counts show as zero. */
export const countOf = (value: unknown) => {
  const n = typeof value === 'string' ? Number(value.replaceAll(',', '')) : value
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : 0
}

/** A bad response must leave a retryable source, never a partial or apparently empty discussion. */
export const malformed = (): never => { throw new Error('Unexpected comments response') }
