---
title: The ask
description: How a title address reaches sources, why some get a second question and when the page can show a settled answer.
---

Open `ag:(anilist:108465)` and the page can show a title before it knows where to watch it.
The worker asks eligible sources for information, records their answers in the graph and reads the
published view. When a source supplies another catalogue's ID, the worker can ask that catalogue again
without waiting for a reload.

## Opening a title

`Subscription.media` in `src/worker/resolvers/media/index.ts` decodes the route with `decodeRouteUri`.
An empty address or one that fails both URI checks yields `null` and ends. For a valid address,
`createMediaReader` looks for a title already in the graph. The worker starts listening for changes
before the first lookup so an update during that read still reaches the page.

```mermaid
flowchart TD
  A["Title address"] --> B["Read the current view and open the source subscriptions"]
  B --> C["Send a GraphQL document to the selected sources"]
  C --> D["recordAnswers logs source results"]
  D --> E[("Graph pass updates cluster views")]
  E --> F{"Can this event be skipped?<br/><small>detail && !reader.wakes(detail)</small>"}
  F -->|"Unrelated change"| I["Skip this event"]
  F -->|"Relevant change"| G["Read the title and check for new IDs"]
  G -->|"New questions"| C
  G -->|"Visible title"| H["Yield media with its settled flag"]
  classDef refuse fill:#46464b,stroke:#8b8c93,color:#f2f2f4
  class I refuse
```

`proxyRequestToExtractors` in `src/worker/extractor.ts` opens the [fan-out](/request/fan-out/).
`askable` excludes disabled sources and built-ins outside the current site's scope. A chapter request
or a known book matching the requested address also skips video-only sources. A plugin can register
while the page is open and join the question.

Each source chooses how to answer. For example, [Crunchyroll](/sources/crunchyroll/) looks up a
`cr:` ID directly. With both a series ID and its longer season ID, `extractAggregatedUriOrigin` picks
the more specific one. With no `cr:` ID, an aggregate can prompt a catalogue search. A bare foreign
ID gets `{ media: null }`.

## Following a new ID

A listing may know only an AniList ID. If the next answer names a MyAnimeList ID, ani.zip can now
look up the run. It publishes under `anizip` and declares `mal` among its `supportedUris`.

1. `askUnasked` remembers both the origins and the individual URIs already supplied. A new origin
   qualifies, as does a more specific ID extending a previous one, such as `cr:series-season` after
   `cr:series`.
2. `askAddressOf` in `src/worker/graph/read.ts` combines the current members with routable placeholders
   and address pointers. This lets a source answer about a row that has yet to join the cluster.
   If a show led the reader to a particular run, `followedShowAddress` also checks the show's address.
3. `askOrigins` uses `shouldAskOnOrigins` in `src/sources/supported.ts` to select recipients.
   A plugin without declared input origins can also try newly named built-in origins until it returns
   a non-null media result.
4. For video, `resolveSimilarRuns` can ask a source [which season matches the run](/tldr/similar/)
   when all the page has from that source is a show link.

`createSettling` in `src/worker/fanout.ts` tracks outstanding asks. Each stops counting when it ends
or after 30 seconds. When the last one settles, the reader wakes and waits for `passSettled()` before
reporting a settled result. A read that starts another question can keep the page loading. A slow
source can still update the page after that time limit.

## Search, browse and listings

`Subscription.mediaPage` collects the URIs in `mediaPage.nodes`. Its `createPageReader` reads the
cards for those results, and `sortPage` applies the page's filters and order. The worker groups
`view:changed` events over 100 ms, retaining every affected cluster ID. A larger set of result URIs
triggers a fresh read.

| Page | Before sources return rows | If every source finishes empty |
| --- | --- | --- |
| Search | Show matching cards already in the graph | Keep those matches |
| Browse | Wait for results | Fall back to matching cards in the graph |
| Listing | Wait for results | Stay empty |

`policyFor` in `src/worker/request-context.ts` allows cross-source work for `MEDIA` and
`SIMILAR_MEDIA`, and skips it for `MEDIA_PAGE`. For example, a JustWatch search result can keep a
provider URL without asking that provider to resolve it for each card.

## Network requests

`ctx.fetch` uses `withDirectFetch` for the exact origins listed in `src/worker/direct-fetch.ts`.
Those requests go straight from the browser with credentials omitted. Other requests go through
the FKN relay via `cloud.fetch`.

`withBackoff` in `src/worker/backoff.ts` retries transport failures and HTTP 408, 429, 502, 503,
504, 522 and 524 up to three times. Delays default to 1, 2 and 4 seconds. A positive `Retry-After`
can change the wait up to 15 seconds. The final response or error goes back to the source.

Continue with [what a source may claim](/tldr/sources/) and [how the worker records answers](/tldr/write/).
