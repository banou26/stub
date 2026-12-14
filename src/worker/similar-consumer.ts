// The one place the app asks `similarMedia`: on a run's page, after aggregation, per (run cluster,
// container) pair, re-asked only when the question changes.
//
// The ask lives HERE rather than inside each source's resolver because a source sees only its own
// view (kitsu has titles, a date and a count but no episode titles at handle time; justwatch would ask
// with JustWatch's numbering, the very collision under repair), asks on every operation unless it
// remembers the policy, and asks only for the pointers it happens to hold. The worker sees the whole
// cluster: the best day-precise date across members, every title, the highest-scored episode count,
// ani.zip's episode titles, and every container a source hangs the run off. `Subscription.media` is
// the only caller, which is what keeps this off listings.
//
// Pure of the extractor on purpose, which reaches every source and urql: the asking and the claiming are here,
// pinned with no source and no mock, the reading is `similarRows` in ./graph/read.ts, and the resolver only wires them.
//
// The Ask log records every sent question once it settles. Only an accepted answer also adds a claim,
// stamped with provenance 'ask'. A declined or refused question must leave the evidence unchanged.
import type { SimilarMediaInput } from '../generated/schema/types.generated'
import type { AskOutcome } from './graph/asks'
import type { Media } from './store/types'
import type { RequestContext } from './request-context'

import { clusterRunsOf, writeAskClaim } from './graph/ingest'
import { similarRows, type SimilarRows } from './graph/read'
import { recordAsk } from './graph/asks'
import { toAggregatedUri } from '../utils/uri'
import { runLength } from './store/consensus'
import {
  answerNamesOurShow,
  bestRunStartDate,
  describeEvidence,
  hasEvidence,
  similarAskKey,
  SHOW_TITLE_THRESHOLD,
  type RunEvidence,
  type SimilarAnswerMedia,
  type SimilarOutcome,
} from '../sources/similar'
import { isOnlySeasonLabel } from '../sources/season'
import { simplifyTitle, TITLE_MATCH_THRESHOLD } from '../sources/utils'
import { mainTitles } from '../sources/translations'
import { policyFor } from './request-context'

export type SimilarAsk = { runUri: string, origin: string, showId: string, containerUri: string }

export type SimilarDeps = {
  ask: (origin: string, input: SimilarMediaInput) => Promise<SimilarOutcome>
  implemented: (origin: string) => boolean
  /** Called when a pair already has an ask in flight from another run, which this run then waits out. */
  wait?: () => void
}

/** How many times one (run cluster, container) pair is asked in a session; see `drive` for the count. */
export const MAX_ASKS_PER_PAIR = 4

type Question = {
  /** the source's question, `similarAskKey`: everything the answering source reads */
  fingerprint: string
  /** the run's titles as one key, which only the which-show check reads */
  titles: string
  /** the cluster this question was built from, as its aggregated uri; the `Ask` log's `clusterId` */
  clusterId: string
  evidence: RunEvidence
  ask: SimilarAsk
}

type AskRecord = {
  /** every uri seen in this run cluster, unioned over reads and over cluster merges, never replaced */
  members: Set<string>
  /** questions already put to this container and REFUSED by the source, so the same one is not asked twice */
  fingerprints: Set<string>
  /**
   * title sets an answer was checked against and did not name our show. Kept apart from the
   * fingerprints: more evidence about the SEASON cannot change the show an answer names, so it asks
   * nothing, while a title landing later can, so it asks again
   */
  refusedTitles: Set<string>
  /** asks that reached `deps.ask`, declines included; the cap reads this */
  asks: number
  /** an answer was claimed, another run of the origin is already in the cluster, or the cap was reached */
  settled: boolean
  /**
   * the driver holding this record's one ask in flight, so two answers can never be claimed for one
   * run; it settles once that driver is done
   */
  driver?: Promise<void>
  /** the record this one was folded into by `recordFor`; a driver resumed on the old record follows it */
  mergedInto?: AskRecord
  /** the newest question a read computed, asked once the in-flight ask settles if it is still new */
  latest?: Question
  /** the one-time skip line was printed */
  skipLogged: boolean
}

/** keyed by container uri; one record per run cluster hanging off that container */
const records = new Map<string, AskRecord[]>()

const ownerOf = (record: AskRecord): AskRecord => {
  while (record.mergedInto) record = record.mergedInto
  return record
}

// Match by member intersection: a fold can change a cluster id. A driver already waiting on
// an answer must follow the surviving record and clear its flag or the pair stays busy forever.
const recordFor = (containerUri: string, cluster: Media[]): AskRecord => {
  let list = records.get(containerUri)
  if (!list) {
    list = []
    records.set(containerUri, list)
  }
  const hits = list.filter(record => cluster.some(media => record.members.has(media.uri)))
  if (!hits.length) {
    const fresh: AskRecord = {
      members: new Set(cluster.map(media => media.uri)),
      fingerprints: new Set(),
      refusedTitles: new Set(),
      asks: 0,
      settled: false,
      skipLogged: false,
    }
    list.push(fresh)
    return fresh
  }
  const [record, ...others] = hits as [AskRecord, ...AskRecord[]]
  for (const other of others) {
    for (const member of other.members) record.members.add(member)
    for (const fingerprint of other.fingerprints) record.fingerprints.add(fingerprint)
    for (const titles of other.refusedTitles) record.refusedTitles.add(titles)
    record.asks += other.asks
    record.settled = record.settled || other.settled
    record.driver = record.driver ?? other.driver
    record.latest = record.latest ?? other.latest
    other.mergedInto = record
    list.splice(list.indexOf(other), 1)
  }
  for (const media of cluster) record.members.add(media.uri)
  if (others.length) console.warn(`similarMedia: consumer merged ${hits.length} records under ${containerUri} (${record.members.size} members)`)
  return record
}

const dedupe = <T>(values: readonly T[]): T[] => [...new Set(values)]

const questionFor = (ask: SimilarAsk, evidence: RunEvidence, clusterId: string): Question => ({
  fingerprint: similarAskKey(ask.origin, ask.showId, evidence),
  clusterId,
  titles: [...(evidence.titles ?? [])].sort().join('\u0001'),
  evidence,
  ask,
})

/** Logging a settled question is best effort. It must neither delay nor change the next ask. */
const note = (question: Question, outcome: AskOutcome, reason: string): void => {
  const failed = (cause: unknown) => console.error(new Error('similarMedia consumer could not record an ask', { cause }))
  try {
    void recordAsk({
      clusterId: question.clusterId,
      // the run's own uri, which is the column 7.5's ask query reads and the only spelling of this
      // cluster that a later fold cannot change (`Ask.runUri`)
      runUri: question.ask.runUri,
      origin: question.ask.origin,
      showId: question.ask.showId,
      question: question.fingerprint,
      outcome,
      reason,
    }).catch(failed)
  } catch (cause) {
    failed(cause)
  }
}

/** A source may offer the run itself or a season that holds the run. Only the first can join it. */
type AcceptedKind = 'SAME_AS' | 'PART_OF'

const claim = async (ask: SimilarAsk, media: SimilarAnswerMedia, kind: AcceptedKind): Promise<void> => {
  try {
    // the node is the claimer's description of the target (`CLAIMS.node`), built from the fields an
    // answer is typed to carry rather than from the whole row: the answering extractor's own answer
    // describes it in full, and this one must be expressible as JSON without a guess
    const { uri, origin, id, scope, titles } = media
    await writeAskClaim({
      fromUri: ask.runUri,
      toUri: media.uri,
      kind,
      claimer: ask.origin,
      targetScope: scope ?? null,
      node: { uri, origin, id, scope: scope ?? null, titles: titles ? [...titles] : null },
    })
  } catch (cause) {
    console.error(new Error('similarMedia consumer could not claim an answer', { cause }))
  }
}

/**
 * Check the materialized cluster both before asking and when the answer arrives. The consumer's
 * evidence may include a season named only by the address, which must never suppress a lookup.
 * On a failed read let the writer's guards decide whether a claim can join.
 */
const heldRuns = async (runUri: string): Promise<{ uri: string, origin: string }[]> => {
  try {
    return await clusterRunsOf(runUri)
  } catch (cause) {
    console.error(new Error('similarMedia consumer could not read the graph cluster', { cause }))
    return []
  }
}

/**
 * The uri one cluster's asks are keyed on: the first NAMED non-container member, sorted, and the
 * first of any member when nothing is named.
 *
 * A MEMBER NOBODY HAS DESCRIBED IS NOT AN ANCHOR, and a title is how that is read here: the rows
 * this consumer reads take every uri a claim describes (`similarRows`), so the offline source's
 * `anidb:14758` handle is a member with no titles, no dates and no counts, and it sorts ahead of
 * `anilist:108465`. The graph's cluster makes the same uri a PLACEHOLDER and clusters nothing onto it
 * (4.3), so anchoring an ask there costs two things, both measured on `ag:(anilist:108465)` on
 * 2026-09-13:
 *
 * - `clusterRunsOf` answers NOTHING for a uri that is in no cluster, so the gate that stops a second
 *   run of one origin joining reads "this cluster holds no run of any origin" and every container
 *   origin is asked again.
 * - the `ask` claim hangs off a row the cluster does not contain, so a `containing` answer's `PART_OF`
 *   reaches no cluster and nothing is attached. A sameness answer survives it, because the answering
 *   extractor's own row carries the identity too; a containment answer has no second route.
 *
 * The fallback keeps a cluster of nothing but undescribed rows asking as it did, since an anchor that
 * is no worse than the only one available is the honest choice.
 */
const runUriOf = (cluster: Media[]): string | undefined => {
  const runs = cluster.filter(media => media.scope !== 'CONTAINER')
  const named = runs.filter(media => (media.titles ?? []).some(title => title.title?.trim()))
  return (named.length ? named : runs).map(media => media.uri).sort()[0]
}

/**
 * The rows of a cluster that agree on the show.
 *
 * The rows this consumer reads join everything an address names (`similarRows`), and no text tells a link naming two
 * shows from a real one:
 * `ag:(jw:34435,mal:6)` put Cowboy Bebop's JustWatch season in Trigun's cluster, whose titles then vouched for Cowboy
 * Bebop's answers, and its JustWatch and Netflix seasons were claimed as Trigun's (through the relays, 2026-10-31). So a
 * row stays on what sources said themselves, every row read with the shows its source hangs it off:
 *
 * - a row a source's own claims join to the run;
 * - a row a search could have found: the loosest gate a catalogue hit clears, on any rung of those rows' titles;
 * - a season of a show a source hangs a kept row off, whatever its title: JustWatch's offer names Netflix's show on Dahmer,
 *   whose season Netflix titles "DAHMER", and that row in the evidence is what passes its own answer.
 *
 * NOT the 0.9 an answer is held to, nor a row's titles alone, as real merges rest on both: Netflix's "Frieren: Beyond the
 * Journey's End" scores 0.842, and JustWatch titles Avatar's first season "Book One: Water", which is the run's anchor on a
 * page with no AniList row. Two shows titled alike clear this gate, as a search can confuse them.
 */
const agreeingRows = async (cluster: Media[], runUri: string, { claimed: claimedMedia, claimedShows }: SimilarRows): Promise<Media[]> => {
  const claimed = new Set((await claimedMedia(runUri)).map(media => media.uri))
  const ours = cluster.filter(media => claimed.has(media.uri))
  const titles = (runEvidence([...ours, ...claimedShows(ours)], []).titles ?? [])
    .flatMap(title => [title, ...simplifyTitle(title)])
  const agrees = await Promise.all(cluster.map(async media => {
    if (claimed.has(media.uri)) return true
    const named = [media, ...claimedShows([media])].flatMap(row => mainTitles(row.titles).map(title => title.title))
    return (await answerNamesOurShow(titles, named, TITLE_MATCH_THRESHOLD)).ok
  }))
  const shows = claimedShows(cluster.filter((_, index) => agrees[index]))
  return cluster.filter((media, index) => agrees[index] || shows.some(show => media.uri.startsWith(`${show.uri}-`)))
}

const isAsked = (record: AskRecord, question: Question): boolean =>
  record.fingerprints.has(question.fingerprint) || record.refusedTitles.has(question.titles)

/**
 * The asks a run page owes right now: one per CONTAINER-scoped origin that can answer and has no run
 * in the cluster. Whether each is actually asked is decided per record in `resolveSimilarRuns`.
 */
export const planSimilarAsks = (
  cluster: Media[],
  containers: Media[],
  implemented: (origin: string) => boolean,
  /** Origins with a run in the graph's cluster, excluding mere echoes of the address. */
  heldOrigins: ReadonlySet<string>
): SimilarAsk[] => {
  const runUri = runUriOf(cluster)
  if (!runUri) return []
  const asks: SimilarAsk[] = []
  const seen = new Set<string>()
  for (const container of containers) {
    if (seen.has(container.uri)) continue
    seen.add(container.uri)
    // ONLY A CONTAINER IS A SHOW, and `container.id` is put to the source as a show id. Every
    // `PART_OF` target used to be taken for one, which was true until this file started minting them:
    // a `containing` answer hangs a season-scoped RUN off the cluster, and the next read then asked
    // Netflix about show `80987039-1`, an id only this app has ever spelled. unOGS answers `{}` for
    // it (measured 2026-09-12) so the round trip is refused at the far end of two network calls, and
    // a source more lenient about ids would answer the question rather than the premise. Measured on
    // the 6 arm Mushoku Tensei run, 2026-09-13: 4 of 11 `containingMedia` asks were about that id,
    // each behind a `similarMedia` ask, so 8 walks of a show nobody asked about.
    if (container.scope !== 'CONTAINER') continue
    if (!implemented(container.origin)) continue
    if (heldOrigins.has(container.origin)) continue
    asks.push({ runUri, origin: container.origin, showId: container.id, containerUri: container.uri })
  }
  return asks
}

const byScoreDescending = (a: Media, b: Media) => {
  if (a.score == null) return b.score == null ? 0 : 1
  if (b.score == null) return -1
  return b.score - a.score
}

/** What the cluster knows about its run, in the shape the answering source reads. */
export const runEvidence = (cluster: Media[], episodeTitles: readonly string[]): RunEvidence => {
  const sorted = [...cluster].sort(byScoreDescending)
  return {
    titles: dedupe(sorted.flatMap(media => mainTitles(media.titles).map(title => title.title))).filter(title => !isOnlySeasonLabel(title)),
    startDate: bestRunStartDate(sorted.map(media => media.startDate)),
    // the same number the aggregate publishes, so a source is asked against what the page shows
    // rather than a second opinion assembled here (store/consensus.ts)
    episodeCount: runLength(cluster) ?? undefined,
    episodeTitles: dedupe(episodeTitles).slice(0, 200),
  }
}

/**
 * Ask a record's newest question until the pair settles or the question repeats. One driver per
 * record at a time; a read landing while an ask is in flight only moves `latest` and waits for that
 * driver, whose loop re-checks it when the ask settles. A decline never reached the source, so
 * nothing is recorded and the next read retries it; a refusal did, so the same evidence is not put
 * again; an answer naming another show is recorded with the titles it was checked against, so a
 * title landing later (the English one after a romaji-only first read, which scores 0.44 against
 * Crunchyroll's English series title) asks again and the same answer is checked again.
 */
const drive = async (start: AskRecord, context: RequestContext, deps: SimilarDeps): Promise<void> => {
  if (start.driver) {
    const { ask } = start.latest!
    console.warn(`similarMedia: consumer deferred ${ask.origin} ${ask.showId} for ${ask.runUri} (an ask is in flight; asked when it settles if still new)`)
    deps.wait?.()
    return start.driver
  }
  let finish = () => {}
  const driver = new Promise<void>(resolve => { finish = resolve })
  start.driver = driver
  let record = start
  // the question `deps.ask` is answering right now, so a throw anywhere on the asking path is
  // recorded against the question that was in flight rather than lost
  let asked: Question | undefined
  try {
    for (;;) {
      // the record may have been folded into another since the last iteration: follow it, and take
      // it over if nobody is driving it, else leave the loop to the driver that is
      record = ownerOf(record)
      record.driver ??= driver
      if (record.driver !== driver) return
      if (record.settled || !record.latest || isAsked(record, record.latest)) return
      const question = record.latest
      const { evidence, ask } = question
      if (record.asks >= MAX_ASKS_PER_PAIR) {
        record.settled = true
        console.warn(`similarMedia: consumer settled ${ask.origin} ${ask.showId} for ${ask.runUri} (cap ${MAX_ASKS_PER_PAIR} reached)`)
        return
      }
      record.asks += 1
      asked = question
      console.warn(`similarMedia: consumer asked ${ask.origin} ${ask.showId} for ${ask.runUri} (ask ${record.asks} of ${MAX_ASKS_PER_PAIR}) with ${describeEvidence(evidence)}`)
      const result = await deps.ask(ask.origin, {
        showId: ask.showId,
        context,
        startDate: evidence.startDate ?? undefined,
        titles: evidence.titles ? [...evidence.titles] : undefined,
        episodeCount: evidence.episodeCount ?? undefined,
        episodeTitles: evidence.episodeTitles ? [...evidence.episodeTitles] : undefined,
      })
      record = ownerOf(record)
      if (record.settled) {
        console.warn(`similarMedia: consumer dropped ${ask.origin} ${ask.showId} for ${ask.runUri} (the pair settled while the ask was in flight)`)
        // whatever the source said, the pair had settled and the answer was never considered
        note(question, 'refused', 'dropped')
        return
      }
      if (result.outcome === 'declined') {
        console.warn(`similarMedia: consumer declined ${ask.origin} ${ask.showId} for ${ask.runUri} (${result.reason}); retries on the next read`)
        note(question, 'declined', result.reason)
        return
      }
      if (result.outcome === 'refused') {
        record.fingerprints.add(question.fingerprint)
        console.warn(`similarMedia: consumer refused ${ask.origin} ${ask.showId} for ${ask.runUri} (${result.reason}); re-asks on new evidence`)
        note(question, 'refused', result.reason)
        continue
      }
      const accepted: AskOutcome = result.outcome === 'containing' ? 'containing' : 'answered'
      const kind: AcceptedKind = accepted === 'containing' ? 'PART_OF' : 'SAME_AS'
      // another caller (anilist's own mapping, or a merged record's ask) may have named this origin's
      // run while the ask was in flight; a second run of one origin in one cluster is two seasons
      // welded, so the cluster is re-read and an answer that is not the run already there is refused
      const present = (await heldRuns(ask.runUri)).find(run => run.origin === ask.origin)
      if (present) {
        record.settled = true
        // the two spellings of the design's `refused-other-run` (7.3): the answer either names the
        // run the cluster already holds, which is an answer about a row already here, or names a
        // second run of one origin, which is the weld the ask exists to avoid
        if (present.uri === result.media.uri) {
          // A source may confirm the cluster or contradict it. PART_OF between members is
          // evidence for the containment pass to undo an earlier SAME_AS. Log-only handling
          // here would leave the two runs joined even after the source had corrected itself.
          const shape = accepted === 'containing' ? 'contradicted' : 'settled'
          console.warn(`similarMedia: consumer ${shape} ${ask.origin} ${ask.showId} for ${ask.runUri} (${present.uri} is already the cluster's ${ask.origin} run, claimed ${kind})`)
          await claim(ask, result.media, kind)
          note(question, accepted, result.media.uri)
        } else {
          console.warn(`similarMedia: consumer refused-by-origin ${result.media.uri} for ${ask.runUri} (${present.uri} is already the cluster's ${ask.origin} run)`)
          note(question, 'refused', 'other-run')
        }
        return
      }
      const runTitles = evidence.titles ?? []
      const answerTitles = mainTitles(result.media.titles).map(title => title.title)
      const verdict = await answerNamesOurShow(runTitles, answerTitles)
      if (!verdict.ok) {
        record.refusedTitles.add(question.titles)
        console.warn(`similarMedia: consumer refused-by-title ${result.media.uri} for ${ask.runUri} (best ${verdict.score.toFixed(3)} of ${runTitles.length} run titles against ${answerTitles.length} answer titles, threshold ${SHOW_TITLE_THRESHOLD}); re-asks on a new title`)
        note(question, 'refused', 'by-title')
        continue
      }
      record.settled = true
      await claim(ask, result.media, kind)
      console.warn(`similarMedia: consumer claimed ${result.media.uri} as ${kind} of ${ask.runUri}`)
      note(question, accepted, result.media.uri)
      return
    }
  } catch (cause) {
    console.error(new Error('similarMedia consumer failed', { cause }))
    if (asked) note(asked, 'error', cause instanceof Error ? cause.message : String(cause))
  } finally {
    for (let held: AskRecord | undefined = start; held; held = held.mergedInto) {
      if (held.driver === driver) held.driver = undefined
    }
    finish()
  }
}

/**
 * Ask every owed container origin about the run the page at `address` reaches (`similarRows`), and
 * claim each answer it accepts. Never throws, and resolves once every pair it asked, or found another
 * run asking, is done.
 *
 * Only a root whose policy spends cross-source work asks (a listing never does). A read with no
 * evidence records nothing, and a read whose run has no title asks nothing, since an answer could not
 * be checked against the show. The graph takes an accepted answer through `claim`, where the answer's
 * row is an anchoring placeholder until the answering extractor describes it. The container edge stays.
 */
export const resolveSimilarRuns = async (address: string, context: RequestContext, deps: SimilarDeps): Promise<void> => {
  try {
    if (!policyFor({ context }).crossSource) return
    const read = await similarRows(address)
    const runUri = runUriOf(read.rows)
    if (!runUri) return
    const cluster = await agreeingRows(read.rows, runUri, read)
    const held = new Set((await heldRuns(runUri)).map(run => run.origin))
    const asks = planSimilarAsks(cluster, read.containers(cluster), deps.implemented, held)
    if (!asks.length) return
    const evidence = runEvidence(cluster, read.episodeTitles(cluster))
    if (!hasEvidence(evidence)) return
    // The log names the rows that informed this question, including unverified address echoes.
    const clusterId = toAggregatedUri(cluster.map(media => media.uri))
    await Promise.all(asks.map(ask => {
      const record = recordFor(ask.containerUri, cluster)
      if (record.settled) return
      if (!evidence.titles?.length) {
        if (!record.skipLogged) {
          record.skipLogged = true
          console.warn(`similarMedia: consumer skipped ${ask.origin} ${ask.showId} for ${ask.runUri} (no run titles to verify the show against)`)
        }
        return
      }
      record.latest = questionFor(ask, evidence, clusterId)
      return drive(record, context, deps)
    }))
  } catch (cause) {
    console.error(new Error('similarMedia consumer failed', { cause }))
  }
}

/** TESTS ONLY: forget every (cluster, container) record. */
export const resetSimilarAsks = () => { records.clear() }
