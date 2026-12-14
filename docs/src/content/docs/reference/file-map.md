---
title: Where the code lives
description: A file map for following Stub's source requests, catalogue writes, merge decisions and subscriptions.
---

Use this map when a card, a source or a particular episode is missing. Begin with
the page's request. Find the source response in the answer log, then follow the
claim, the plugin decision and the view the page reads. The links in the
[condensed guides](/) describe the same path.

## The spine, by file

```mermaid
flowchart TD
  Page["Page document and urql"] --> Worker["worker.ts and worker/yoga.ts"]
  Worker --> Request["resolvers/media/index.ts"]
  Request --> Sources["extractor.ts and fanout.ts"]
  Sources --> Log["graph/answers.ts"]
  Log --> Ingest["graph/ingest.ts"]
  Ingest --> Pass["graph/scheduler.ts and graph/plugins/"]
  Pass --> View["graph/read.ts"]
  Pass -->|"view:changed"| Request
  Request -->|"lookup"| View
  View -->|"cards, title or episode list"| Page
```

## The map

### The page

| File | What to inspect |
| --- | --- |
| `src/urql.ts` and `src/urql-keys.ts` | The GraphQL client, its worker transport and how it identifies cached objects. |
| `src/router/home/index.tsx` and `src/router/home/theater.tsx` | The listing documents, which rows a site shows and how the banner chooses a title. |
| `src/router/home/media-details.tsx` and `src/router/home/media-modal.tsx` | The selected fields, the current address, the preview and the point at which a result has settled. |
| `src/router/title/index.tsx` | The title, its credits, relations, watch sources and chapter or episode list. |
| `src/router/watch/index.tsx` and `src/router/home/episode-origins.ts` | The playing episode, its available sources and their handles. |
| `src/router/home/units.ts` and `src/router/read/index.tsx` | Chapter editions, the preferred platform and the reader's current address. |
| `src/router/calendar/releases.ts` and `src/router/calendar/schedule.ts` | The current season and viewer lists, plus the public airing schedule used for Week and Month. |
| `src/router/search/params.ts` and `src/router/search/index.tsx` | Filters in the address and the listing request that uses them. |
| `src/router/debug/trace.ts` and `src/router/debug/index.tsx` | Links to a trace and the details shown for a cluster or answer. |

### The worker boundary

| File | What to inspect |
| --- | --- |
| `src/worker.ts` | The page hands over merge order before awaiting `startGraph`. It then supplies disabled sources, country and languages before page requests begin. |
| `src/worker/index.ts` and `src/worker/yoga.ts` | Worker entry, app schema, GraphQL handlers and the osra operations available to the page. |
| `src/worker/graph/index.ts` | The answer sink, schema, origin seeding and initial scheduler pass. |
| `src/worker/graph/engine.ts`, `src/worker/graph/cypher/` and `src/worker/graph/schema.ts` | The worker's in-memory database, statement execution and table definitions. |
| `src/preview/index.ts` and `src/preview/inbox.ts` | A separate copy of the same graph for a link preview. The preview limits which episode fields it retains. |
| `src/worker/fetch.ts`, `src/worker/direct-fetch.ts` and `src/worker/backoff.ts` | How a request is sent, which hosts are asked directly and how transient failures are retried. |

### The fan-out

| File | What to inspect |
| --- | --- |
| `src/worker/extractor.ts` | `makeExtractor` creates an individual source server. `proxyRequestToExtractors` tracks the requests, later joins and follow-up questions. |
| `src/worker/extractor-defaults.ts` | Defaults for omitted fields and for a provider that cannot answer a particular subscription. |
| `src/worker/fanout.ts` and `src/worker/disabled-origins.ts` | Outstanding work, time bounds, cancellation, and how disabling or enabling a source affects an open request. |
| `src/worker/request-context.ts` | The root request, a nested request's ancestry and the limits shared between them. |
| `src/worker/similar-document.ts` and `src/worker/similar-consumer.ts` | The fields requested of a provider, the evidence used to ask, and the claim an accepted answer can support. |
| `src/plugins.ts` and `src/worker/plugin-sources.ts` | Connection to an installed package, source registration, accepted origins and validation of its rows. |

### The app resolvers

| File | What to inspect |
| --- | --- |
| `src/worker/resolvers/media/schema.gql` | Media types, handle relations, request context and fields available to the client. |
| `src/worker/resolvers/media/index.ts` | `Subscription.media`, `Subscription.mediaPage` and `Media.episodes`. A title may issue further asks as its address grows. |
| `src/worker/resolvers/episode/index.ts` | How an episode's fields are presented. |
| `src/worker/resolvers/origin/index.ts` | `originPage` follows changes to the provider registry, even before a source has returned a title. |

### Sources

| File | What to inspect |
| --- | --- |
| `src/sources/list.ts` and `src/sources/index.ts` | Built-in providers. Their individual `extractor.ts` modules hold the site's requests and normalization. |
| `src/sources/utils.ts` | Constructors for media, episodes and handles, plus helpers for matching titles. |
| `src/sources/season.ts` and `src/sources/similar.ts` | Season-specific IDs, labels, dates and evidence that a provider's response belongs to the requested run. |
| `src/sources/supported.ts` | Which additional origin IDs a provider understands and when to try it again. |
| `src/sources/merge-order.ts` | The viewer's chosen precedence among sources. |

### The store: writing

The paths in this table are relative to `src/worker/graph/`.

| File | What to inspect |
| --- | --- |
| `answers.ts` and `hash.ts` | Which resolved positions count as answers and how the log deduplicates repeated content. |
| `asks.ts` | The questions sent by the similar-media consumer and their outcomes. Two attempts are two events, even if their answers are identical. |
| `ingest.ts` | Source-owned rows, descriptions supplied by other providers, pending evidence, claim provenance and the events that wake the scheduler. |
| `scheduler.ts` and `plugins/runner.ts` | Which plugins run, how changes are combined, and when subscribers can read the result. |
| `plugins/profile.ts`, `plugins/direct.ts` and `plugins/title.ts` | Effective scope, direct claims and title-based candidates. |
| `plugins/guards.ts` and `plugins/writer.ts` | Link decisions and who may change a plugin's output. |
| `plugins/containment.ts` and `plugins/range.ts` | Show and run relationships, episode ranges and supported pairings. |
| `plugins/aggregate.ts` and `plugins/fields.ts` | Which source supplies each field, the published card and title, and the episode slots that can be played. |

### The store: reading

`src/worker/graph/read.ts` is the entry point for catalogue lookups. A reader can show
a provisional title from a relation while a cluster is still forming. It resolves
membership and aliases, follows a show's preferred run, and keeps the addresses
that should wake a subscription. `episodesOf` reads the cluster's materialized slots.
`similarRows` supplies evidence to the consumer.

`src/worker/graph/trace.ts` reads the evidence behind a decision without flushing
outstanding work. For a settled snapshot, `src/worker/graph/counts.ts` flushes the
answer log and waits for the pass it woke.

### Shared

The files under `src/worker/store/` are shared helpers. They hold no second copy of
the catalogue.

| File | Responsibility |
| --- | --- |
| `events.ts` | Events for source changes, publication and subscriptions. |
| `consensus.ts` | Episode count evidence and run lengths. |
| `filter.ts` | Site selection, listing filters, search ranking and sorting. |
| `fuzzy-merge.ts` | Shared title comparison limits and work-kind rules. |
| `normalize.ts` and `types.ts` | Conversion and types for rows used as matching evidence. |

`src/utils/uri.ts` parses bare and aggregated addresses. `src/utils/export-flag.ts`
reads the optional answer, query and trace tools. These tools inspect the same
catalogue as the page.

## Why so many small files

The source server connects to a worker transport and a GraphQL client. Keeping the
rules in independent modules lets tests drive a pass without starting either.
`tests/unit/worker/graph/read.test.ts` tests reads against the engine, while
`tests/unit/worker/extractor-ingest.test.ts` starts a source server with a stand-in
client and checks the answer log as soon as the subscription returns.

The [replay cases](/design/corpus/) exercise the boundary between sources and
the merge. See `tests/corpus/README.md` for the current commands and
`tests/unit/worker/corpus/graph-store.report.md` for the recorded outcomes.
