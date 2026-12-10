import type { Post, PublishingState } from '@banou/social'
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

// Social's caps: code points after NFC for the text, characters for a link, printable ASCII for the subject
const MAX_TITLE = 150
const MAX_DETAIL = 40
const MAX_LINK = 300
const SUBJECT = /^[\x20-\x7e]{1,64}$/
const MAX_POSTS_AN_HOUR = 10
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

// what Social refuses in a line: a control character (C0, DEL, C1) and a bidi embedding, override or isolate, which
// entryLabelParts puts around an episode's own title
const UNSHOWN = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu

/** `text` as a line Social takes, of at most `max` code points: one space for each run of spaces or breaks, nothing it refuses, NFC. */
export const clip = (text: string, max: number) =>
  Array.from(text.toWellFormed().replace(/\s+/g, ' ').replace(UNSHOWN, '').replace(/ +/g, ' ').normalize('NFC').trim()).slice(0, max).join('').trimEnd()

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
 * link to its page there (`titleLink`), since Social refuses one.
 */
export const postOf = ({ kind, detail, title, uri, cover }: Saved, origin: string): Post | undefined => {
  const subject = subjectOf(uri)
  const link = titleLink(uri, title, origin)
  const named = title ? clip(title, MAX_TITLE) : ''
  if (!link || !named) return undefined
  const image = cover ? httpsLink(cover) : undefined
  const line = detail ? clip(detail, MAX_DETAIL) : ''
  return { kind, title: named, link, ...line ? { detail: line } : {}, ...image ? { image } : {}, subject }
}

/**
 * Posts a save while the viewer allowed it and its kind, and the viewer's choices as they stand then post it
 * (`isPosted`), at most 10 an hour from this page, and one title's reads at most every `READ_EVERY`. Nothing is kept:
 * a post refused, kept out or over the cap is dropped, and Social is not asked about one the choices keep out. Never
 * throws, so the tracking row never hears of it.
 */
export const createPoster = (
  calls: { publishing: () => Promise<PublishingState>, publish: (post: Post) => Promise<unknown> },
  origin: () => string,
  now = Date.now,
  choices = readSocialChoices,
) => {
  const sent: number[] = []
  // each title's last read posted, and the read held since, by the id its posts are kept under
  const reads = new Map<string, { at: number, held?: Saved }>()
  const send = async (saved: Saved): Promise<void> => {
    try {
      if (!isPosted(choices(), saved.kind, saved)) return
      const post = postOf(saved, origin())
      if (!post) return
      const current = await calls.publishing()
      if (current.state !== 'allowed' || !current.kinds.includes(post.kind)) return
      const at = now()
      while (sent.length && sent[0]! <= at - HOUR) sent.shift()
      if (sent.length >= MAX_POSTS_AN_HOUR) return
      sent.push(at)
      await calls.publish(post)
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
