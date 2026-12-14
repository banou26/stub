import type { CommentSource, ReaderComment } from './model'

import { avatarOf, countOf, malformed } from './model'

type Emotion = { emotionId?: string, id?: string, type?: string, count?: number }
type Section = { type?: string, sectionType?: string, giphyId?: string }
type Post = {
  id: string | number
  status?: string
  body: string
  createdAt: number
  createdBy: { name: string, profileImageUrl?: string, profileImage?: { domain?: string, path?: string } }
  settings?: { spoilerFilter?: string }
  reactions?: { emotions?: Emotion[] }[]
  activeChildPostCount?: number
  childPostCount?: number
  sectionGroup?: { sections?: Section[] }
}

const attachmentOf = (post: Post): ReaderComment['attachment'] => {
  for (const section of post.sectionGroup?.sections ?? []) {
    const type = section.type ?? section.sectionType
    if (section.giphyId || type === 'GIPHY') return 'gif'
    if (type === 'STICKER') return 'sticker'
  }
}

const commentOf = (post: Post, source: CommentSource): ReaderComment[] => {
  if (/delete|blind|block|removed|hidden|private/i.test(post.status ?? '')) return []
  const id = typeof post.id === 'string' ? post.id.trim() : Number.isSafeInteger(post.id) ? String(post.id) : undefined
  const author = post.createdBy
  const attachment = attachmentOf(post)
  const filter = post.settings?.spoilerFilter
  if (filter !== undefined && filter !== 'OFF' && filter !== 'ON') return malformed()
  if (!id || typeof author?.name !== 'string' || !Number.isSafeInteger(post.createdAt) || post.createdAt <= 0 ||
    (typeof post.body !== 'string' && !attachment)) return malformed()
  const text = post.body?.trim() ?? ''
  if (!text && !attachment) return []
  const reactions = post.reactions?.[0]?.emotions
  const count = (kind: string) => countOf(reactions?.find(e => (e.emotionId ?? e.id ?? e.type)?.toLowerCase() === kind)?.count)
  const picture = author.profileImage
  const domain = picture?.domain?.replace(/\/$/, '')
  const path = domain && picture?.path ? (domain.includes('/') ? domain : 'https://' + domain) + '/' + picture.path.replace(/^\//, '') : undefined
  return [{
    key: source.uri + ':' + id, source, name: author.name.trim(),
    avatar: avatarOf(source, author.profileImageUrl) ?? avatarOf(source, path),
    at: post.createdAt, text, likes: count('like'), dislikes: count('dislike'),
    replies: countOf(post.activeChildPostCount ?? post.childPostCount),
    spoiler: filter === 'ON', attachment,
  }]
}

/** WEBTOON and Naver Webtoon share their Newest response format. Ignore pinned and top lists. */
export const communityPage = (source: CommentSource, answer: unknown) => {
  const { result } = answer as { result?: { posts: Post[], pagination?: { next?: unknown } } }
  if (!Array.isArray(result?.posts) || !result.pagination || typeof result.pagination !== 'object') return malformed()
  const { next } = result.pagination
  if (next != null && typeof next !== 'string') return malformed()
  return { comments: result.posts.flatMap(post => commentOf(post, source)), next: next || undefined }
}
