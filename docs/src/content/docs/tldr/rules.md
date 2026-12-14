---
title: Catalogue rules and limits
description: Look up the limits that affect a search, a merge, an episode match or a source request.
---

A failed search, a refused link and a missing stream have different causes. Start with the
step where the evidence disappeared. File names below are relative to `src/`.

## Search and matching

| Rule | Value | Where to check |
| --- | --- | --- |
| Keep a search result | Relevance at least 0.8 | `sources/utils.ts`, `SEARCH_RELEVANCE_THRESHOLD` |
| Select a title with `pickTitleMatch` | 0.44 | `sources/utils.ts`, `TITLE_MATCH_THRESHOLD` |
| Request catalogue details | Title confidence 0.9 | `sources/catalogue-gate.ts`, `CONFIDENT_TITLE_THRESHOLD` |
| Limit the catalogue search | 4 queries, up to 3 candidates | `sources/catalogue-gate.ts` |
| Compare a season premiere to a known start | 45 days | `sources/catalogue-gate.ts`, `SEASON_DATE_WINDOW` |
| Compare cluster titles | Up to 6 titles per side, similarity at least 0.9 | `worker/store/fuzzy-merge.ts` |
| Compare precise start days | 45 days | `worker/graph/plugins/title.ts`, `gatesFor` |

A result can clear the search threshold and still describe a different season. Compare the
season, date, format and companion checks on [the merge page](/tldr/merge/).

## Writes and publication

| Rule | Value | Where to check |
| --- | --- | --- |
| Collect source answers | 50 ms per batch | `worker/graph/answers.ts`, `FLUSH_MS` |
| Identify a repeated answer | SHA-256 over origin, kind, URI and canonical JSON | `worker/graph/answers.ts`, `keyOf` |
| Bound the merge loop | 4 iterations per pass | `worker/graph/plugins/runner.ts`, `PASS_CAP` |
| Sample source audits on the live path | 1 in 16 passes | `worker/graph/scheduler.ts`, `AUDIT_EVERY` |
| Coalesce listing changes | 100 ms, retaining all changed cluster IDs | `worker/resolvers/media/index.ts`, `mediaPage` |

## Episode alignment

The limits below live in `worker/graph/plugins/range.ts`. An anchor is a pair that helps
locate other episodes by order. These checks work together.

| Rule | Value | Constant |
| --- | --- | --- |
| Minimum aligned pairs | 2 | `MIN_ALIGNED` |
| Difference between dates | Up to 1 day | `DAY_SLACK` |
| Scored title anchor | 0.6 with a 0.15 lead over the runner-up | `SCORED_ANCHOR_FLOOR`, `SCORED_ANCHOR_MARGIN` |
| Alignment with only scored or synopsis anchors | At least 3 anchors | `MIN_SCORED_ANCHORS` |
| Synopsis anchor | 0.20 with a 0.05 lead | `SYNOPSIS_ANCHOR_FLOOR`, `SYNOPSIS_ANCHOR_MARGIN` |

## Asking another source

| Rule | Value | Where to check |
| --- | --- | --- |
| Confirm a show title | 0.9 | `sources/similar.ts`, `SHOW_TITLE_THRESHOLD` |
| Match by episode title coverage | 60% and at least 3 matches | `sources/similar.ts`, `EPISODE_TITLE_COVERAGE` and `MIN_EPISODE_TITLE_MATCHES` |
| Send episode evidence | Up to 200 distinct titles | `worker/similar-consumer.ts`, `runEvidence` |
| Revisit a run and show pair | Up to 4 questions | `worker/similar-consumer.ts`, `MAX_ASKS_PER_PAIR` |
| Concurrent similar-title requests | 8 per caller, 32 overall | `worker/extractor.ts` |
| Wait for a similar-title answer | 30 seconds | `worker/extractor.ts`, `SIMILAR_MEDIA_TIMEOUT_MS` |
| Retry an upstream request | Up to 3 retries after the first attempt | `worker/backoff.ts`, `MAX_RETRIES` |
| Retryable HTTP status | 408, 429, 502, 503, 504, 522, 524 | `worker/backoff.ts`, `RETRYABLE_STATUSES` |
| Retry delay | 1, 2, 4 seconds by default. A positive `Retry-After` can change this, capped at 15 seconds | `worker/backoff.ts` |

## When something is missing

| Symptom | First check |
| --- | --- |
| A linked ID has no description | Check for the owning source's `Answer`. A nested mention can create a placeholder |
| The log has the row but the card is missing | Check the latest pass, then `Cluster.hidden` and `hiddenBy` |
| A season has a play link but another season's episodes are absent | Inspect the individual episode pairs. A `PART_OF` attachment alone places no streams |
| The graph has a special that the episode list omits | `episodesOf` filters video rows without a number. Book units can be unnumbered |
| A correction appears to have been ignored | Compare the content hash and `fieldSeq`. A shorter title list loses to a longer one, but the latest airing schedule can shrink |

Follow an answer through [the write](/tldr/write/), [the merge](/tldr/merge/) and
[the read](/tldr/read/).
