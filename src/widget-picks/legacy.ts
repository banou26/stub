import { asAggregatedUri } from '../utils/uri'

/**
 * Version 1 stored a title and an AniList cover filename or ID. Only that old
 * format has a fixed origin. Discard its artwork and label and resolve it in Stub.
 */
export function legacyPickUri(value: unknown) {
  if (!Array.isArray(value)) return
  const [cover, title] = value
  if (typeof title !== 'string' || !title.replace(/[\p{Cc}\p{Cf}\s]/gu, '')) return
  const id = typeof cover === 'string'
    ? Number(/^[a-z]{0,2}([1-9]\d{0,8})-[A-Za-z0-9]{4,16}\.(?:jpg|jpeg|png|gif|webp)$/.exec(cover)?.[1])
    : cover
  if (typeof id === 'number' && Number.isInteger(id) && id > 0 && id < 1e9) return asAggregatedUri(`anilist:${id}`)
}
