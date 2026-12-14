---
title: Vocabulary, in one table
description: How a source ID, a claim, a cluster and a published title fit together.
---

A link like `ag:(anilist:108465)` tells the worker where to start looking. A source can name another
catalogue's ID before that catalogue answers. The graph keeps those pointers separate from the
membership it uses to build a title.

```mermaid
flowchart TD
  U["Address with source IDs"] --> Q["Ask eligible sources"]
  Q --> A[("Answer log")]
  A --> M["Source rows and claims"]
  M --> L["Graph rules evaluate links"]
  L --> C["MEMBER_OF groups rows into a Cluster"]
  C --> V["Published card, media and episode list"]
  U --> R["Resolve the address"]
  V --> R
  R --> P["Title page"]
```

The source and derived tables are defined in `src/worker/graph/schema.ts`.

| Term | Meaning |
| --- | --- |
| Origin | The prefix a source publishes under. Jikan uses `mal` and Crunchyroll uses `cr`. |
| URI | An `origin:id` such as `anilist:108465`. It identifies a source record. |
| Aggregated URI | An address such as `ag:(anilist:108465)`. It can name several IDs and carry an optional `-episodeId` suffix. |
| Answer | A resolver result logged by content. Repeating the same result for the same origin, kind and URI adds no new row. |
| Row | A source's description of one media or episode, combined from its answers field by field. |
| Placeholder | A named media ID the owning source has yet to describe. It can prompt a lookup. |
| Handle | A source's reference to another record, carrying a node and a relation. |
| Claim | A `CLAIMS` edge recording who asserted a relationship and where it came from. An address can supply a pointer without establishing identity. |
| Scope | The effective `RUN` or `CONTAINER` classification in `MediaProfile`. |
| Run | A unit such as a film or a broadcast run. Two parts of a season can be separate runs. |
| Container | A show or series that can hold several runs. A single provider season can also hold several runs while keeping its own run ID. |
| Link | A rule's conclusion about a pair of rows. A `LINK` can be active or refused and records the reason. |
| Component | A set of connected IDs considered together while rules evaluate sameness. |
| Cluster | A group of rows the graph publishes together. `MEMBER_OF` gives the current members. `Cluster.id` is the page's `_id`. |
| Aggregate | Fields combined from several rows, with provenance recording which rows supplied them. |
| Tier | A score band. In a tiered vote the highest available band decides, with agreement breaking ties within the band. |
| Slot | One position in the published episode or reading list. Several sources can fill it. |
| View | The card, media or episode list prepared by a graph pass for readers to look up. |
| Ask | One attempt by the season-matching consumer. Repeated questions have separate log entries, including refusals and timeouts. |

## Three distinctions that matter

**Identity and containment.** `SAME_AS` proposes that two records describe the same thing.
`PART_OF` says one belongs inside the other. `INCLUDES` can describe an episode range.
A narrative relation such as `SEQUEL` goes into `RELATED` separately. The graph can revise links
and split a cluster when later answers contradict an earlier match.

**Address and membership.** `resolveByUris` in `src/worker/graph/read.ts` checks current membership
first, then previously published URIs. A show with a `preferredRun` can open that run. The page's
current address can therefore differ from the link that opened it.

**Answers and views.** The graph keeps source evidence so a new pass can reconsider it.
`aggregateFields` and `aggregateEpisodeFields` in `src/worker/graph/plugins/fields.ts` select fields
when the graph publishes a view. A title read looks up that result, and `episodesOf` reads its list
by cluster ID.

See [how a title opens](/tldr/ask/), [how sources describe a run](/tldr/sources/) and
[what a season lookup establishes](/tldr/similar/).
