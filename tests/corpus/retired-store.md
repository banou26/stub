## Where the older store tests went

Paths in the first column are relative to `tests/unit/worker/store/`, and graph test paths in the second are relative to `tests/unit/worker/graph/`. The graph tests cover the surviving behavior. The [graph report](../unit/worker/corpus/graph-store.report.md) records its known disagreements.

| Removed file | Surviving check or retired rule |
| --- | --- |
| `anomalies.test.ts` | `plugins/anomalies.test.ts` checks conflicting IDs and parent ID prefixes. The old standalone scanner is gone. |
| `arrival-order.test.ts` | `ingest.test.ts` covers a placeholder becoming owned. `plugins/arrival-order.test.ts` and `plugins/guards.test.ts` check conflicting claims and unknown scope. Pending claim buckets are gone. |
| `container-page.test.ts` | `read.test.ts`, `followed-show.test.ts` and `plugins/containment.test.ts` exercise hidden shows, preferred runs and addresses. |
| `container-scope.test.ts` | `plugins/profile.test.ts` and `plugins/guards.test.ts` cover effective scope and containment. The old permanent CONTAINER stamp is gone. |
| `db.test.ts` | `season-imdb.test.ts` and `plugins/direct.test.ts` cover show IDs and direct identity claims. |
| `edge-idempotence.test.ts` | `ingest.test.ts` checks replay emits no second change. `plugins/writer.test.ts` covers repeat proposals. The old `graph.edge` return value and `media:changed` event are gone. |
| `episode-merge.test.ts` | `plugins/aggregate.test.ts` and `plugins/range.test.ts` cover slots and supported pairs. The number-only grouping helper is gone. |
| `fuzzy-merge.test.ts` | `plugins/title.test.ts`, `plugins/profile.test.ts` and the graph corpus exercise title comparisons. Listing-time mutation is gone. |
| `graph.test.ts` | `ingest.test.ts` now contains the independent reference fold and checks schedules, scalar updates and lists. The generic label registry and its union-find API are gone. |
| `merge-fixtures.test.ts` | `tests/unit/worker/corpus/graph-store.test.ts` runs the recorded cluster and relation cases in both orders, and `plugins/anomalies.test.ts` covers graph anomalies. |
| `merge-fixtures.ts` | Retired test-only fixture builder. The corpus JSON cases remain in `tests/corpus/cases/`. |
| `mushoku-parts.test.ts` | The graph corpus retains `mushoku-four-parts-stay-four` and the two `mushoku-season-*-keeps-its-two-parts-apart` cases. |
| `part-of-subtree.test.ts` | `ingest.test.ts` checks that a PART_OF node contributes no nested claims and a SAME_AS node still does. |
| `part-of.test.ts` | `season-imdb.test.ts`, `plugins/direct.test.ts` and `plugins/containment.test.ts` cover membership versus attachment. |
| `season-separation.test.ts` | `plugins/title.test.ts` plus graph corpus cases covering different years, explicit season numbers, labels without titles and one-sided season naming. |
| `season-weld.test.ts` | The graph corpus retains `the-live-mushoku-s1-s3-weld` and its existing recorded discrepancy. |
| `stable-id.test.ts` | `plugins/aggregate.test.ts` checks surviving IDs, growth, merges, splits and aliases. `split-address.test.ts` and `read.test.ts` reopen old addresses. |
| `title-episode-uri.test.ts` | Separate Media and Episode tables remove the shared-label collision. `episode-named-as-media.test.ts` and `justwatch-playback.test.ts` cover episode IDs named as titles and JustWatch playback. |
| `tests/store.ts` | The graph ingest, title and aggregate tests replace the write and merge checks. The label registry is gone. The test of one film with two playable streams lives in `tests/unit/worker/store/movie-episode.test.ts`. |
| `tests/unit/worker/corpus/current-store.test.ts` | Only the graph adapter remains. Its corpus test now checks the three expected episode counts in both row orders. The known split in `a-season-nobody-splits-still-brings-its-episodes` gives zero on the requested cluster and all 14 on Crunchyroll. Both counts are pinned. The other two counts are 12 and 11. |
| `tests/corpus/adapters/current-store.ts`, `tests/corpus/known-disagreements.json` | The graph adapter, `known-disagreements.graph.json`, labels and graph report remain. |
| `scripts/measure-companion-marker.probe.ts`, `scripts/measure-start-date-window.probe.ts` | The probes exercised the deleted merge implementation. Graph title decisions remain covered by `plugins/title.test.ts` and the graph corpus. Search and catalogue calibration remain. |
