---
title: similarMedia
description: How a show link becomes a season lookup, and when the answer supplies a match or a longer season containing the run.
---

Kitsu lists the same Crunchyroll series, `cr:G24H1N3MP`, for three runs of *Mushoku Tensei*.
The link tells us where to look. Which of that show's seasons describes this run? And if the provider
groups two runs together, which longer season contains it?

## Building the question

On a video title page, `Subscription.media` calls `resolveSimilarRuns` in
`src/worker/similar-consumer.ts`. A listing skips this work. The consumer needs two different reads.

- **What evidence do we have?** `similarRows` in `src/worker/graph/read.ts` follows source rows
  and claims from the address. `agreeingRows` checks which rows describe the same show.
  `runEvidence` collects their main titles, prefers a day-precise start date, takes the episode
  count from `runLength` and includes up to 200 distinct episode titles.
- **Which sources already have a run here?** `clusterRunsOf` in `src/worker/graph/ingest.ts`
  reads actual `MEMBER_OF` edges. A season ID copied from the address can be present in the
  evidence while the graph still has no run from that source.

`planSimilarAsks` considers each distinct show URI once. The target must have `CONTAINER` scope,
the source must implement `similarMedia`, and the run's cluster must still lack a run from that
origin. The consumer waits for a title it can use to check the answer.

```mermaid
flowchart TD
  A["Show ID and evidence about the run"] --> B["Ask similarMedia"]
  B -->|"Candidate run"| S["Check identity"]
  B -->|"Explicit null"| C{"Is the containment field absent?<br/><small>!implementsContainingMedia(origin)</small>"}
  C -->|"Field absent"| N["Keep the refusal"]
  C -->|"Field present"| D{"Is the run length missing or zero?<br/><small>!canBeContained(input)</small>"}
  D -->|"No positive count"| N
  D -->|"Positive count"| E["Ask containingMedia"]
  E -->|"No containing season"| N
  E -->|"Longer season"| P["Check containment"]
  S -->|"Accepted"| X["SAME_AS claim"]
  P -->|"Accepted"| Y["PART_OF claim"]
  classDef refuse fill:#46464b,stroke:#8b8c93,color:#f2f2f4
  class N refuse
```

Crunchyroll, Netflix through unOGS, JustWatch, Apple TV and TVmaze implement `similarMedia`.
The Netflix source also implements `containingMedia`. Both documents in
`src/worker/similar-document.ts` request the episodes, so a provider reached only this way can
still supply playback options. The second document also asks for the longer season's `episodeCount`.

## Choosing a season

`pickSimilarSeason` in `src/sources/similar.ts` checks these rules in order. A known count longer
than the run rules out identity. Conflicting years also rule it out except for the precise date
check, which can cross New Year.

| Evidence | How it decides |
| --- | --- |
| Date | With a day-precise start and dated candidates, require exactly one premiere within 45 days. `namesADay` treats the first of a month as uncertain. |
| Episode titles | With at least three distinct real titles, require a single candidate with at least three matches covering 60% of its non-generic titles. If none passes, only candidates with too few titles to compare remain. |
| Season number | A single season number can identify a candidate with a known count if the run also has a count. A later part of a season cannot use this shortcut. |
| Year | For an unnumbered run with a count, check for one remaining season in that year with a known count. |
| First season | With a year and count for the unnumbered run, check the original first season. Counts must agree unless the listing has a single, shorter season. |

For a 12-episode run inside a 24-episode season, matching 12 of 24 titles falls short of the
identity threshold. `pickContainingSeason` can instead establish containment from episode overlap,
a named season or the year and counts. The graph's range rules can then pair individual episodes
while the two media records stay separate.

## Checking and recording an answer

`similarOutcomeFrom` in `src/worker/extractor.ts` checks the evidence, show ID and source support.
Identical questions share an in-flight request. The limits are eight active questions per caller
and 32 overall. Each subscription has a 30-second deadline. Both kinds of answer must come from
the requested origin, describe a run and carry an ID distinct from the show.

`drive` checks membership again when a reply arrives. If another lookup already supplied a different
run from that origin, the consumer refuses the new match. If the reply names the run already present,
it records the confirmation or the contradictory containment claim. Otherwise `answerNamesOurShow`
requires a title score of at least 0.9. Missing titles fail that check.

| Outcome | What happens next |
| --- | --- |
| Declined, including a timeout or a concurrency limit | A later read can retry. |
| Source refused | Wait for a different question, such as a new date, count or episode title. |
| Title check failed | Wait for new run titles. A later English title can verify a previously unmatched reply. |
| Accepted | `writeAskClaim` writes `SAME_AS` or `PART_OF` with `ask` provenance. The graph evaluates the claim. |

One request at a time runs for each run and show pair. A later read can update the waiting question.
The consumer counts up to four attempts per pair, including declines. `recordAsk` logs the outcomes
separately from source answers, so a trace can distinguish a missing lookup from a refused one.

See [the request path](/tldr/ask/), [how a source chooses a handle](/tldr/sources/) and
[the published view](/tldr/read/).
