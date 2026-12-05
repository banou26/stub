/**
 * Precedence and the sticky rule of 5.2: the order proposals are weighed in, and what makes an
 * accepted link a ratchet rather than a vote.
 *
 * PRECEDENCE. Within one pass, `SAME_AS` proposals are evaluated in a fixed order of CLASSES, and
 * within a class by `(fromUri, toUri)`: (0) a `source` claim between two per-run origins, (1) a
 * `source` claim naming a season-scoped catalogue id, (2) `ask`, (3) `seed`, (4) a title link. That
 * is determinism without a hash tie-break, and it is what today's link sorting does by accident
 * (`fuzzy-merge.ts:631-633`, "the SEQUENCE of unions decides root survival"). An `address` claim is
 * never a proposal (guard 3).
 *
 * A source claim that is NEITHER of the first two still outranks a title match, and sits between
 * `seed` and the title class: an asserted id is evidence and a title score is a similarity. 5.2 names
 * five classes and this is the residue they leave, spelled out rather than folded into one of them.
 *
 * WHAT PRECEDENCE DECIDES, since the guards read the graph rather than the pass: two proposals for
 * one pair are ONE `LINK` row (the key is `(from, to, kind, by)`), so the first in this order supplies
 * the reason, the confidence, the evidence and the status, and every one of them contributes its
 * `supports`. A title link therefore never beats an id claim into the same target, whichever order
 * the plugin emitted them in.
 *
 * THE STICKY RULE. An active `SAME_AS` is re-checked against guards 0, 2 and 4 to 9 and retracted only
 * when a guard NOW FAILS, which happens only because evidence changed: a disagreeing id arrived, a
 * containment edge landed, a scope flipped, a count or a date moved, a kind was declared. Profile
 * drift never retracts, and it cannot: no guard reads a title, a key or a score.
 *
 * For a plugin that recomputes its whole scope the re-check IS the re-proposal, since every proposal
 * meets the guards again on every pass and a refusal flips the row it already wrote. `readStickyLinks`
 * is the other half: the links this plugin wrote and did NOT re-propose in this pass, which a scoped
 * run leaves untouched. THE 2C HOOK is its `since` argument: today it reads every active link the
 * plugin owns, and with `delta` it reads exactly the ones with an endpoint in `delta.media`, an
 * endpoint named by a claim in `delta.claims` or an endpoint of a link in `delta.links` (5.2, last
 * paragraph). Without that scoping the sticky rule costs a whole-graph re-check per 50 ms flush.
 */
import type { GuardPass, GuardQuery, SameAsVerdict } from './guards'
import type { LinkKind, LinkProposal, PluginId } from './contract'

/** The classes of 5.2, in the order they are weighed. */
export type PrecedenceClass = 'run-id' | 'season-id' | 'ask' | 'seed' | 'source-other' | 'title'

const PRECEDENCE: PrecedenceClass[] = ['run-id', 'season-id', 'ask', 'seed', 'source-other', 'title']

/**
 * The origins whose every id names ONE RUN, so two of their ids agreeing is an identity (5.2 class 0).
 *
 * The list 5.2 states: mal, anilist, kitsu, anizip, anidb, offline and simkl's anime rows, plus
 * `malmanga`, whose every id names one book.
 */
export const PER_RUN_ORIGINS = new Set(['mal', 'anilist', 'kitsu', 'anizip', 'anidb', 'offline', 'simkl', 'malmanga'])

/**
 * The origins whose season-scoped form is `<show>-<season>` (5.2 class 1).
 *
 * `cr:<series>-<season>`, `nf:<title>-<n>`, `jw:<object>-<seasonObject>`, `appletv:<umc>-s<n>`,
 * `tmdb:<id>-s<n>` and `tvmaze:<id>-s<n>`. The id has to CARRY the extension: a bare `cr:<series>` is
 * the show, and a claim naming one is not in this class.
 */
export const SEASON_SCOPED_ORIGINS = new Set(['cr', 'nf', 'jw', 'appletv', 'tmdb', 'tvmaze'])

const originOf = (uri: string): string => uri.slice(0, uri.indexOf(':'))

const namesASeason = (uri: string): boolean => {
  if (!SEASON_SCOPED_ORIGINS.has(originOf(uri))) return false
  const id = uri.slice(uri.indexOf(':') + 1)
  const dash = id.lastIndexOf('-')
  return dash > 0 && dash < id.length - 1
}

/** The provenance a proposal was derived from, as `plugin:direct` stamps it in `evidence` (3.2). */
const provenanceOf = (proposal: LinkProposal): string | undefined => {
  const evidence = proposal.evidence
  if (evidence === null || typeof evidence !== 'object') return undefined
  const value = (evidence as { provenance?: unknown }).provenance
  return typeof value === 'string' ? value : undefined
}

/** Which class of 5.2 a proposal belongs to. */
export const precedenceClassOf = (proposal: LinkProposal): PrecedenceClass => {
  const provenance = provenanceOf(proposal)
  if (provenance === 'ask') return 'ask'
  if (provenance === 'seed') return 'seed'
  if (provenance !== 'source') return 'title'
  if (PER_RUN_ORIGINS.has(originOf(proposal.fromUri)) && PER_RUN_ORIGINS.has(originOf(proposal.toUri))) return 'run-id'
  if (namesASeason(proposal.fromUri) || namesASeason(proposal.toUri)) return 'season-id'
  return 'source-other'
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/**
 * The proposals of one output in the order 5.2 weighs them.
 *
 * `reason` is in the tie-break for the same reason the rest of it is there: two proposals that reach
 * one `LINK` key have to be ordered by something the graph decides rather than by the order a plugin
 * built its array in, or the row's reason would depend on a `for` loop.
 */
export const orderLinkProposals = (links: LinkProposal[]): LinkProposal[] =>
  [...links].sort((a, b) =>
    PRECEDENCE.indexOf(precedenceClassOf(a)) - PRECEDENCE.indexOf(precedenceClassOf(b))
    || compare(a.fromUri, b.fromUri)
    || compare(a.toUri, b.toUri)
    || compare(a.kind, b.kind)
    || compare(a.reason, b.reason))

/** One `LINK` row as the writer will store it: a proposal that passed, a refusal, or a downgrade. */
export type DesiredLink = {
  key: string
  fromUri: string
  toUri: string
  kind: LinkKind
  status: 'active' | 'refused'
  reason: string
  confidence: number
  evidence: unknown
  gates: LinkProposal['gates'] | null
  range: LinkProposal['range'] | null
  supports: string[]
}

/** An active link this plugin wrote in an earlier pass, as the sticky re-check reads it back. */
export type StickyLink = { key: string, fromUri: string, toUri: string, reason: string, supports: string[] }

/**
 * The active `SAME_AS` links this plugin owns, minus the pairs it re-proposed in this pass.
 *
 * THE 2C HOOK is the whole-graph read below. Everything else about the sticky rule is already here:
 * the verdict moves only when evidence moved, and every piece of evidence a guard reads arrives
 * through the ingest as a row in `delta`.
 */
export const readStickyLinks = async (
  query: GuardQuery,
  id: PluginId,
  reproposed: Set<string>
): Promise<StickyLink[]> => {
  const rows = await query(
    `MATCH (a:Media)-[l:LINK]->(b:Media)
     WHERE l.by = $by AND l.kind = 'SAME_AS' AND l.status = 'active'
     RETURN a.uri AS fromUri, b.uri AS toUri, l.key AS key, l.reason AS reason, l.supports AS supports
     ORDER BY fromUri, toUri`,
    { by: id }
  )
  const sticky: StickyLink[] = []
  for (const row of rows) {
    const fromUri = String(row.fromUri)
    const toUri = String(row.toUri)
    if (reproposed.has(`${fromUri}\u0000${toUri}`)) continue
    sticky.push({
      key: String(row.key),
      fromUri,
      toUri,
      reason: String(row.reason ?? ''),
      // an empty STRING[] reads back as NULL on this engine, so the list is normalized here
      supports: Array.isArray(row.supports) ? row.supports.map(String) : [],
    })
  }
  return sticky
}

/**
 * One verdict as rows: the row that records it, and the containment edge written instead.
 *
 * `unknown-scope` writes NOTHING and waits for the next pass (5.2 guard 1). `address-only` and
 * `contained` write the refusal and no downgrade: the first asserts nothing about how its uris
 * relate, and the second already has its containment edge.
 */
export const rowsForVerdict = (
  subject: { fromUri: string, toUri: string, kind: LinkKind, reason: string, confidence: number, evidence: unknown, supports: string[], gates?: LinkProposal['gates'], range?: LinkProposal['range'] },
  verdict: SameAsVerdict
): Omit<DesiredLink, 'key'>[] => {
  if (verdict.ok) {
    return [{
      fromUri: subject.fromUri,
      toUri: subject.toUri,
      kind: subject.kind,
      status: 'active',
      reason: subject.reason,
      confidence: subject.confidence,
      evidence: subject.evidence ?? null,
      gates: subject.gates ?? null,
      range: subject.range ?? null,
      supports: subject.supports,
    }]
  }
  if (!verdict.write) return []
  const refused: Omit<DesiredLink, 'key'> = {
    fromUri: subject.fromUri,
    toUri: subject.toUri,
    kind: subject.kind,
    status: 'refused',
    reason: verdict.reason,
    confidence: subject.confidence,
    evidence: verdict.evidence ?? null,
    gates: subject.gates ?? null,
    range: subject.range ?? null,
    supports: subject.supports,
  }
  if (!verdict.downgrade) return [refused]
  return [refused, {
    fromUri: verdict.downgrade.fromUri,
    toUri: verdict.downgrade.toUri,
    kind: 'PART_OF',
    status: 'active',
    reason: verdict.downgrade.reason,
    confidence: subject.confidence,
    evidence: verdict.downgrade.evidence,
    gates: null,
    range: null,
    supports: subject.supports,
  }]
}

/**
 * Weigh every proposal of one output, in precedence order, and say which rows the writer desires.
 *
 * Two proposals that reach one key are ONE row: the first in precedence order supplies every property
 * and each of them contributes its `supports`, deduped and sorted so the diff sees one value however
 * many claims carried it.
 */
export const mergeDesired = (rows: Map<string, DesiredLink>, key: string, row: Omit<DesiredLink, 'key'>): void => {
  const existing = rows.get(key)
  if (!existing) {
    rows.set(key, { ...row, key, supports: [...new Set(row.supports)].sort() })
    return
  }
  existing.supports = [...new Set([...existing.supports, ...row.supports])].sort()
}

/** Whether a plugin asked for a row it had already refused itself, which skips the guards (5.4 P1). */
export const isRefusedProposal = (proposal: LinkProposal): boolean => proposal.status === 'refused'

/** The guard call for one proposal, so the writer has one shape for a proposal and for a sticky link. */
export const verdictFor = (
  guards: GuardPass,
  proposal: { kind: LinkKind, fromUri: string, toUri: string, supports: string[] }
): SameAsVerdict => {
  if (proposal.kind === 'SAME_AS') return guards.sameAs(proposal)
  if (proposal.kind === 'PART_OF') {
    const verdict = guards.partOf(proposal.fromUri, proposal.toUri)
    return verdict.ok ? { ok: true } : { ok: false, reason: verdict.reason, write: verdict.write, evidence: verdict.evidence }
  }
  return { ok: true }
}
