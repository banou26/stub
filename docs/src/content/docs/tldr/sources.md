---
title: What a source may claim
description: How to register a source, choose an ID, describe a relationship and check a catalogue match.
---

A source describes what its catalogue knows. A series page can supply a useful link even when the
source cannot identify the season. The graph keeps that relationship separate from a claim that two
records describe the same run.

## Which sources take part

`src/sources/index.ts` exports 40 modules. `sourcesOf` in `src/sources/list.ts` expands the
GigaViewer module into 11 sites, giving 50 built-in sources. Those include [14 reading sites](/sources/reading/)
listed in `src/sources/reading/sites.ts`. The worker can also register [plugin sources](/request/plugins/).

`makeExtractor` in `src/worker/extractor.ts` gives each source a GraphQL server and merges its
resolvers over `defaultResolvers` in `src/worker/extractor-defaults.ts`. The [request](/tldr/ask/)
determines which sources participate.

| Source field | What it controls |
| --- | --- |
| `origin` | The prefix of the IDs this source publishes. Jikan publishes `mal:`, for example. |
| `name`, `originUrl`, `icon`, `color`, `isApiOnly` | The origin information available to the UI and its filters. |
| `supportedUris` | Additional origins that can prompt a follow-up. An ani.zip answer can start with a `mal:` ID. |
| `categories` | Whether the worker can skip this source for a book. Omitting the list keeps the source eligible for either medium. |
| `resolvers` | The subscriptions and fields the source answers. Defaults yield an explicit empty result for unanswered subscriptions. |

A source can exist to label an offer. For example, the IMDb definition gives `imdb:` references a
name and icon. Playback has its own registry. `src/sources/players.ts` maps `cr`, `nf` and
`amazon` to built-in players.

## Choosing a handle

In `src/sources/utils.ts`, `makeMedia` accepts a list of handles. Each describes a target node and
the relationship to it. Choose the relation according to what the ID identifies.

```mermaid
flowchart TD
  A["What does the source know?"]
  A -->|"The same run or film"| S["sameAs(node)"]
  A -->|"The show that contains this run"| P["partOf(node)"]
  A -->|"Only the IDs in the address"| U["buildHandlesFromUri"]
  S --> C[("CLAIMS")]
  P --> C
  U --> C
  C --> D{"Did this come from the address?<br/><small>candidate.provenance === 'address'</small>"}
  D -->|"Address pointer"| Q["Available for lookup"]
  D -->|"Other evidence"| R["Evaluate the relationship against profiles and guards"]
```

- `sameAs(node)` asserts identity. A bare media object in `handles` also becomes `SAME_AS`.
- `partOf(node)` marks the target as a container and asserts `PART_OF`. For example, Kitsu can
  point several runs to the same Crunchyroll series page.
- `buildHandlesFromUri` marks copied IDs with `provenance: 'address'`. It keeps a season ID over
  its shorter series prefix and skips an origin with competing IDs. The direct link rules in
  `src/worker/graph/plugins/direct.ts` skip these pointers.

The graph evaluates the effective scope of both endpoints. `SHOW_LEVEL_ORIGINS` in
`src/worker/graph/plugins/origins.ts` classifies `imdb`, `trakt`, `tvdb` and `paramount` as
containers. Across scopes, an identity claim can become containment. Within a scope, the graph still
checks the proposed match and records why it refused one.

## Finding a season

[JustWatch](/sources/justwatch/) can use `jw:222366-378206` for a particular season of *Mushoku
Tensei*. The suffix is the season's own object ID. Its position in a list can change without
changing the link. The provider linked from that page might group the episodes differently, so its
own [season lookup](/tldr/similar/) decides which ID to use.

When discovery starts with a search, the shared [catalogue gate](/sources/search-gate/) in
`src/sources/catalogue-gate.ts` separates two questions.

1. **Which show?** `searchQueries` tries up to four title variants. `rankByTitle` keeps the three
   best candidates scoring at least 0.9 against the known titles.
2. **Which season?** `pickGatedCandidate` requires a start date and picks the nearest season
   premiere within 45 days, including the boundary. A source that only knows years can use
   `yearAppearsInShow` to check whether a season falls in the requested year.

## Choosing fields

Source scores can belong to a row or to individual fields. `aggregateFields` in
`src/worker/graph/plugins/fields.ts` applies the viewer's merge order and records which rows supplied
the published values.

For the episode count, `runLengthOf` in `src/worker/graph/plugins/aggregate.ts` prefers declared
counts over list lengths. Within that group it takes the most common value at the highest score,
breaking a tie in favour of the larger number. When a single source supplies the winning count
without enough episodes to support it, another declared count backed by a longer list can win.

Continue with [the write path](/tldr/write/) and [the merge rules](/tldr/merge/).
