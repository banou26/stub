---
title: The read
description: How Stub resolves a title, finds its episodes and keeps a listing current as sources answer.
---

A catalogue card, a title and an episode list are three views of one cluster. The merge pass
prepares them together. A subscription reads what is available, asks sources for missing
information and listens for the next published view.

## Four entry points

| Request | Reader in `src/worker/graph/read.ts` | Result |
| --- | --- | --- |
| `media` | `createMediaReader` | One title for an address |
| `mediaPage` | `createPageReader` | Cards for the request |
| `Media.episodes` | `episodesOf` | Episodes or book units for the parent cluster |
| `originPage` | `originsOf` | Names, sites and icons in the requested order |

## Finding a title

In `ag:(anilist:1,mal:2)` the two IDs tell the sources where to look. They can lead to different
clusters after a correction. `resolveByUris` looks for current membership first, then for a
previously published address. A video takes priority over a book among current matches, so an
older film link with a stray manga ID can still open the film. Visible clusters come first
within that ranking, then the lowest cluster key.

```mermaid
flowchart TD
  A["Decode the address"] --> B["Look up current members"]
  B -->|"no member"| C["Look up published addresses"]
  C -->|"no match"| D["Try a cluster ID and its aliases"]
  B -->|"member"| E["Choose the cluster"]
  C -->|"published address"| E
  D -->|"current or retired ID"| E
  D -->|"still waiting"| F["Try a provisional description or claim"]
  E -->|"show with a preferred run"| G["Follow the run"]
  E -->|"other title"| H["Read the title view"]
  G --> H
```

A hidden show can still resolve when addressed directly. A show with a preferred run can open
that run even when the address names only the show. A provisional description lets the title
appear before a full pass finishes. The reader keeps listening for the requested IDs and the
resolved cluster.

`Subscription.media` in `src/worker/resolvers/media/index.ts` asks newly reachable sources,
including IDs mentioned by claims and a show's more specific season IDs. The
[similar-title consumer](/tldr/similar/) can also ask which season belongs here. When those
requests finish, the subscription waits for the merge pass and checks again. A read that starts
another request cannot mark the page settled.

## Episodes

`episodesOf` looks up `Cluster.episodes` by the parent's `_id`. A nested handle with only a
source URI has no such cluster ID and returns an empty list. This keeps a show's combined list
out of a single season. An unnumbered video special can have a slot in the graph and still be
absent from this result. A chapter with a book unit survives without an episode number.

## Listings and search

A search can draw from a warm graph before its sources respond. A category listing waits for
its own answers. A filtered browse page can use the warm graph if every source finishes empty.
The reader includes the visible runs behind a hidden result and deduplicates them by cluster ID.

The subscription collects every changed cluster ID across a 100 ms debounce window. It updates
those cards together. If the set of source answers grows, it reads the expanded set again so
an existing, unchanged cluster can join the page.

`sortPage` in `src/worker/store/filter.ts` applies the site's filters, ranks search hits and
removes seasons represented by a surviving live-action show. For a single season, popularity
sorts by share within the season and then by followers. Across seasons it uses followers.
Unranked titles come last in either direction.

For the rules that put two sources on the same card, see [the merge](/tldr/merge/).
