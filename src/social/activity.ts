import type { Post, Social } from '@banou/social'
import type { Activity } from '../tracking/compact'

import { isPosted, readSocialChoices, type PostedTitle } from './choices'
import { getRoutePath, Route } from '../router/path'
import { entryMediaUri, identify, newEntryIdentity } from '../tracking/identity'
import { inFknSandbox } from '../utils/fkn-sandbox'
import { asAggregatedUri, isAggregatedUri } from '../utils/uri'

/** Canonical site origin used when stub runs on an ephemeral *.sdbx.app sandbox tenant frame. */
export const CANONICAL_SANDBOX_ORIGIN = 'https://stub.fkn.app'

/** Resolves the origin used in published Social links so sandbox hosts map to https://stub.fkn.app. */
export const activityOrigin = (loc: { origin: string, hostname?: string } = globalThis.location): string => {
  const hostname = loc.hostname ?? (() => { try { return new URL(loc.origin).hostname } catch { return '' } })()
  return inFknSandbox({ hostname }) ? CANONICAL_SANDBOX_ORIGIN : loc.origin
}

// Social refuses a post whose link runs past 300 characters, and drops a subject that is not printable ASCII of at
// most 64, after which that title's posts no longer replace each other
const MAX_LINK = 300
const SUBJECT = /^[\x20-\x7e]{1,64}$/
const HOUR = 3_600_000
/**
 * How often one title's reads are posted. A chapter takes minutes and Social keeps 10 posts an hour from an app, so a
 * reader raising one chapter after another would fill the hour, and the book's Finished and any episode watched in it
 * would be dropped. A title's first read posts at once; a later one within this long is held, the latest in place of
 * the one before, and posts when the time is up while the page is still open.
 */
export const READ_EVERY = HOUR / 2

/** The id stub's own tracker shows a media's entry as keyed on (AniList's first), which a cluster's growth keeps. */
const subjectOf = (uri: string) => {
  const identity = identify(uri)
  const id = identity.kind === 'catalogue' || identity.kind === 'keys' ? entryMediaUri(newEntryIdentity(identity)) : null
  return id && SUBJECT.test(id) ? id : undefined
}

/** `value` as the https link Social keeps, of at most `max` characters, or none. */
export const httpsLink = (value: string, max = MAX_LINK) => {
  try {
    const { href, protocol } = new URL(value.trim())
    return protocol === 'https:' && href.length <= max ? href : undefined
  } catch {
    return undefined
  }
}

/**
 * The https link to a title's page on `origin`, of at most `max` characters, or none for a title with no one stable id.
 * It carries the title's name, which tells a show from a film of one JustWatch number on a page opened cold, and leaves
 * it out where it would run the link past `max`.
 */
export const titleLink = (uri: string, title: string | null | undefined, origin: string, max = MAX_LINK) => {
  const subject = subjectOf(uri)
  const page = subject && asAggregatedUri(subject)
  return page && isAggregatedUri(page)
    ? [title, undefined].map(name => httpsLink(`${origin}${getRoutePath(Route.TITLE, { uri: page, name })}`, max)).find(Boolean)
    : undefined
}

/** A save of the row as the post it makes: the media's title, its page and its cover, and what `isPosted` reads of it. */
export type Saved = { kind: Activity['kind'], detail?: string, title?: string | null, uri: string, cover?: string | null } & PostedTitle

/**
 * The post a save makes from a page on `origin`, or none: with no title, no stable id for the media, or no https
 * link to its page there (`titleLink`), since Social refuses one. Social cuts the text to its caps and drops a cover
 * it cannot use.
 */
export const postOf = ({ kind, detail, title, uri, cover }: Saved, origin: string): Post | undefined => {
  const link = titleLink(uri, title, origin)
  if (!link || !title?.trim()) return undefined
  return { kind, title, link, ...detail ? { detail } : {}, ...cover ? { image: cover } : {}, subject: subjectOf(uri) }
}

/**
 * Posts a save while the viewer's choices as they stand then post it (`isPosted`), and one title's reads at most every
 * `READ_EVERY`. Social takes it only while the viewer allowed its kind, and at most 10 an hour. Nothing is kept: a post
 * refused or kept out is dropped, and Social is sent none the choices keep out. Never throws, so the tracking row
 * never hears of it.
 */
export const createPoster = (
  calls: Pick<Social, 'post'>,
  origin: () => string,
  now = Date.now,
  choices = readSocialChoices,
) => {
  // each title's last read posted, and the read held since, by the id its posts are kept under
  const reads = new Map<string, { at: number, held?: Saved }>()
  const send = async (saved: Saved): Promise<void> => {
    try {
      if (!isPosted(choices(), saved.kind, saved)) return
      const post = postOf(saved, origin())
      if (post) await calls.post(post)
    } catch {}
  }
  return async (saved: Saved): Promise<void> => {
    const title = subjectOf(saved.uri) ?? saved.uri
    const paced = reads.get(title)
    // a book finished says what its last chapters would have
    if (saved.kind === 'completed' && paced) paced.held = undefined
    if (saved.kind !== 'read') return send(saved)
    const wait = paced ? paced.at + READ_EVERY - now() : 0
    if (!paced || wait <= 0) {
      reads.set(title, { at: now() })
      return send(saved)
    }
    if (!paced.held) {
      setTimeout(() => {
        const { held } = paced
        paced.held = undefined
        if (!held) return
        paced.at = now()
        void send(held)
      }, wait)
    }
    paced.held = saved
  }
}
