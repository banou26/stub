import type { CommentSource, ReaderComment } from './model'

import { avatarOf, countOf, malformed } from './model'

const timeOf = (element: Element | null) => {
  const value = element?.getAttribute('datetime') || element?.getAttribute('title') || element?.textContent?.trim()
  if (!value) return
  const at = Date.parse(value)
  return Number.isFinite(at) ? at : undefined
}

// A template keeps scripts, pictures and frames inert. No node or HTML from the response enters the page.
const commentsOf = (source: CommentSource, html: string): ReaderComment[] => {
  const template = document.createElement('template')
  template.innerHTML = html
  const tree = template.content
  for (const hidden of tree.querySelectorAll('script, style, .js-reply-list, [hidden]')) hidden.remove()
  for (const br of tree.querySelectorAll('br')) br.replaceWith('\n')
  const rows = [...tree.querySelectorAll('.comment-row')]
  if (!rows.length && html.trim()) return malformed()
  return rows.map(row => {
    const id = row.getAttribute('data-id') ?? row.querySelector('[data-id]')?.getAttribute('data-id')
    const name = row.querySelector('.writer__name')?.textContent?.trim()
    const text = row.querySelector('.body__comment')?.textContent?.trim()
    if (!id || !name || text === undefined) return malformed()
    const picture = row.querySelector('img.writer__thumb, .writer__thumb img')
    const likes = row.querySelector('.js-like-cnt')
    const replies = row.querySelector('.info__button--reply')
    return {
      key: source.uri + ':' + id, source, name, text,
      avatar: avatarOf(source, picture?.getAttribute('data-src') || picture?.getAttribute('src')),
      at: timeOf(row.querySelector('.writer__date')),
      likes: countOf(likes?.getAttribute('data-cnt') ?? likes?.textContent),
      replies: countOf(row.getAttribute('data-reply-cnt') ?? replies?.getAttribute('data-reply-cnt') ?? replies?.getAttribute('data-cnt')),
      dislikes: 0, spoiler: false,
    }
  })
}

/** Tapas wraps each page of HTML in JSON. Carry the first page's offset through later reads. */
export const tapasPage = (source: CommentSource, answer: unknown, page: number, since: string) => {
  type Data = { html: string, pagination: { page: number, has_next: boolean, since?: number | string } }
  const { data } = answer as { data?: Data }
  const pagination = data?.pagination
  if (!pagination || pagination.page !== page || typeof pagination.has_next !== 'boolean' || typeof data?.html !== 'string') return malformed()
  const offset = String(pagination.since ?? since)
  if (!/^\d+$/.test(offset)) return malformed()
  return { comments: commentsOf(source, data.html), next: pagination.has_next ? (page + 1) + ':' + offset : undefined }
}
