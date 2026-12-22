import type { Post } from '@banou/social'

import { linkedTitle, stubLink } from '../widget-picks/data'

/** A Stub post Social has already selected for the visitor to this profile. */
export type VisiblePost = Post & { at: number }

/** The latest visible update for one title. Older completions may lack a medium. */
export type RecentTitle = Pick<VisiblePost, 'at' | 'title' | 'detail' | 'link' | 'image'> & {
  completed: boolean
  medium?: 'watched' | 'read'
}

const COVER = new Set([
  's4.anilist.co', 'cdn.myanimelist.net', 'images.justwatch.com', 'static.tvmaze.com',
  'artworks.thetvdb.com', 'shared-comic.pstatic.net', 'swebtoon-phinf.pstatic.net',
])

const cover = (value: unknown) => {
  if (typeof value !== 'string' || !URL.canParse(value)) return
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !COVER.has(url.hostname)) return
  return url.href
}

/**
 * Recompute from the host's entire current response, including an empty one after a removal.
 * No saved panel data, fallback to the profile holder's tracker or lookup by display title.
 */
export const recentTitles = (posts: readonly VisiblePost[] | undefined): RecentTitle[] => {
  const titles = new Map<string, RecentTitle>()
  if (!Array.isArray(posts)) return []
  for (const post of posts) {
    if (!post || !['read', 'watched', 'completed'].includes(post.kind)) continue
    if (!Number.isSafeInteger(post.at) || post.at <= 0 || post.at > 8.64e15) continue
    if (typeof post.title !== 'string' || !post.title.trim()) continue
    const key = typeof post.link === 'string' && linkedTitle(post.link)
    if (!key) continue
    const prior = titles.get(key)
    const medium = post.kind === 'read' ? 'read' : post.kind === 'watched' ? 'watched' : undefined
    if (prior && prior.at >= post.at) {
      prior.medium ??= medium
      continue
    }
    titles.set(key, {
      title: post.title.trim(), at: post.at, link: stubLink(key),
      detail: typeof post.detail === 'string' ? post.detail.trim() : undefined,
      image: cover(post.image),
      medium: medium ?? prior?.medium, completed: post.kind === 'completed',
    })
  }
  return [...titles.values()].sort((a, b) => b.at - a.at)
}
