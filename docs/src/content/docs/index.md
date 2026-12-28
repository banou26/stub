---
title: Stub in one page
description: How a title address becomes a set of source requests, a merged catalogue entry and an episode list.
---

Open a title in Stub and you can see its name and cover before its episodes arrive.
Each source can describe the same work differently. Stub keeps the original answers,
uses their evidence to group titles and episodes, and publishes a new view as more
information becomes available.

The worker and the link preview both use the same in-memory graph. Start with the
[guide to the code](/reference/file-map/) to follow a request through the current
implementation. Some long-form chapters document the earlier store and its tradeoffs.

To add a catalogue, [build a source plugin](/plugins/). The example matches titles in two
languages, answers Stub's requests and includes tests you can run before publishing.

## Follow a title

Suppose a card links to `ag:(anilist:108465)`. This is an address with one known
catalogue ID. Another source may know the work only by its MyAnimeList ID. When
AniList supplies that ID, Stub can ask sources that understand it. The viewer can
stay on the same page while the address grows.

```mermaid
flowchart TD
  A["Open a title"] --> B["Read the current view and listen for changes"]
  B --> C["Ask enabled sources"]
  C --> D{"Did a source return an answer?"}
  D -->|"Yes"| E["Record the answer and ingest its rows and claims"]
  E --> F["Run the merge plugins"]
  F --> G["Publish the title, cards and episodes"]
  G --> H["Read the changed view"]
  H -->|"New usable ID"| C
  D -->|"No"| I["Finish this request"]
  H --> J["Update the page"]
  I --> K{"All requests and passes settled?"}
  K -->|"Yes"| J
  K -->|"Still waiting"| H
```

1. **Read what is known.** The title subscription opens a reader for the requested
   IDs. A provisional description from a relation can supply a heading immediately.
   An invalid address returns `null`. A valid address with no match waits for the
   sources to finish before the page reports a missing title.
2. **Ask sources.** The worker sends the GraphQL operation to eligible sources.
   A source can decline, return an answer, or supply more identifiers. A query for
   book chapters skips video-only sources.
3. **Record the evidence.** The extractor awaits `recordAnswers` at the fields
   that count as source answers. A nested handle can describe another source's
   work without becoming that source's own answer. A repeated answer with
   identical content adds no row.
4. **Publish a view.** The merge plugins derive profiles, evaluate identity and
   containment claims, align episode ranges and build the fields the UI reads.
   The scheduler announces which clusters and addresses changed.
5. **Update the page.** A title wakes for its own changes. A listing collects the
   affected clusters and updates its cards together. The page can show partial
   results while the worker waits for the last source and the resulting pass.

## A series can have several runs

A series link may cover several seasons. A run is the unit that owns a particular
episode list. Suppose a provider lists two runs of twelve episodes as one season of
twenty-four. Treating that entire season as identical to either run would mix their
episodes. The graph can record that the longer season contains the shorter run and
attach just the supported episode pairs.

| Evidence | What Stub can do |
| --- | --- |
| Two sources identify the same run | Propose a `SAME_AS` link. Only an accepted link joins their clusters. |
| A run belongs to a series | Keep a `PART_OF` relation and let a show address lead to a preferred run. |
| A longer season contains the run | Record `INCLUDES` and use the supported episode range. |
| A provider knows only the series ID | Ask the provider to identify a run from titles, dates and episode evidence. |
| An ID appears only in the address | Use it to find a source. The address alone cannot establish identity. |

## Where to look next

| Question | Guide |
| --- | --- |
| What is a handle, a claim or a cluster? | [Vocabulary](/tldr/vocabulary/) |
| Which sources get the request? | [The ask](/tldr/ask/) |
| What can a source assert? | [Source rules](/tldr/sources/) |
| How does the answer enter the graph? | [The write](/tldr/write/) |
| What does a subscriber read? | [The read](/tldr/read/) |
| Which links can join two titles? | [The merge](/tldr/merge/) |
| How can another provider identify a season? | [Similar media](/tldr/similar/) |
| Which checks explain a missing row? | [Rules and limits](/tldr/rules/) |
| How does the graph represent evidence? | [Representation design](/design/representation/) |
