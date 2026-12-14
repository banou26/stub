---
title: The merge
description: How Stub decides which sources describe the same run, which seasons belong to a show and which episodes can play.
---

Two sources can agree on a show and disagree on where one season ends. One catalogue might
list 24 episodes together while another lists two runs of 12. A link to the longer season
can help Stub find a stream without making all 24 episodes part of either run.

## From evidence to a card

The live scheduler in `src/worker/graph/scheduler.ts` runs six plugins. A pass can repeat when
one plugin changes what another sees. The writer records the evidence for a link and checks
proposals against the rest of the graph. Only active `SAME_AS` links join rows into a cluster.

```mermaid
flowchart TD
  A["Source rows and claims"] --> B["Profile each row"]
  B --> C["Direct claims"]
  B --> D["Title matches"]
  B --> E["Containment evidence"]
  C --> F["Check proposed links"]
  D --> F
  E --> F
  F -->|"active SAME_AS"| G["Cluster members"]
  F -->|"PART_OF or INCLUDES"| H["Related groups"]
  F -->|"refused"| I["Reason in the trace"]
  G --> J["Aggregate fields and slots"]
  H --> K["Find episode pairs"]
  K -->|"supported pairs"| J
  J --> L["Card, title and episodes"]
```

The diagram follows the evidence. `runPlugins` in `src/worker/graph/plugins/runner.ts`
orders the work by plugin dependencies. If a plugin throws, its previous output stands.
The runner reports repeated changes or a pass that reaches the iteration cap.

## When a title is enough to propose a link

`profileClusters` and `decide` in `src/worker/graph/plugins/title.ts` compare candidate pairs.
A shared year puts two clusters in the ordinary comparison set. A later season can also name
a show that first aired years earlier. For example, a season-three title can supply the
series name once the season marker is removed.

The plugin takes up to six titles per cluster by score, breaking ties by spelling. An exact
normalized match qualifies. A pair that differs only in a trailing number is skipped. Other
pairs need a similarity of at least 0.9 after the character overlap check.

| Check | What can stop a match |
| --- | --- |
| Format | Incompatible formats, including a film against a show |
| Season | Both sides provide season numbers and none agree |
| Start date | All comparable days are more than 45 days apart. A later run compared with its show can skip this check |
| Companion release | Incompatible work kinds plus a matching suffix such as `recap` or `special` |

The writer checks the proposed link again. A book and a video stay separate. A run matched
to a show can become a `PART_OF` attachment. An ID copied from a page address can trigger
a request but carries no independent evidence of sameness.

An accepted title link is rechecked against the guards on later passes. A spelling change
alone leaves it active. New contradictory IDs can cause a split. The aggregate plugin keeps
the old cluster ID with the fragment holding its previous key, and [the reader](/tldr/read/)
uses current membership when reopening an address.

## Counting episodes

`runLengthOf` in `src/worker/graph/plugins/aggregate.ts` prefers declared counts over counts
inferred from list lengths. Within the deciding group, only the highest score tier votes.
The most common count wins, with ties going to the larger value. Every source reporting that
value counts as a witness.

A lone declaration of one episode with no rows to back it can lose to a declaration of
12 backed by 12 distinct episodes. Trimming a lower-ranked list requires at least two
witnesses. A member at or above the deciding tier keeps its own list.

## Placing a stream

`src/worker/graph/plugins/range.ts` pairs individual episodes. Air dates can differ by one day
across time zones. Where dates leave gaps, titles or synopses can anchor an ordered sequence.
An inserted special can leave a gap without shifting every later episode. A successful pair
can put a stream on the matching slot while the two seasons remain separate.

For how Stub asks the catalogue which season to use, see [similarMedia](/tldr/similar/).
