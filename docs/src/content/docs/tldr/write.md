---
title: The write
description: Follow a source answer through the log, the source rows and the pass that publishes a new view.
---

A source returns a season with a link to another catalogue. Stub can use the season immediately as
evidence from that source. The link gives Stub an address to ask about. The other catalogue still
gets to supply its own description.

## Answer to row

`ingestPlugin` in `src/worker/extractor.ts` sees the resolver's return value. It waits for
`recordAnswers` in `src/worker/graph/answers.ts` before the event leaves the source server.
The resolver's position and the type it returns determine what enters the log.

| Position | Type | What gets a row |
| --- | --- | --- |
| `media`, `similarMedia`, `containingMedia` | `Media` | The work or season the source described |
| `mediaPage.nodes` | `Media` | Each work on the page |
| `episodes` under any of those four positions | `Episode` | Each resolved episode |
| `originPage.nodes` | `Origin` | Each source description |

List indices drop out of the path. A nested `handles.node` or `relations.node` may have the same
GraphQL type as a top-level answer. Its evidence travels inside the parent's answer. Selecting
only a title still logs the media value the resolver returned. A separate episode resolver runs
only if the document asks for episodes.

```mermaid
flowchart TD
  A["Resolver returns a value"] --> B["Check position and type"]
  B -->|"source answer"| C["Hash origin, kind, URI and canonical JSON"]
  B -->|"nested reference"| D["Read from its parent"]
  C --> E["Buffer for 50 ms, then check repeated keys"]
  E -->|"new content"| F["Append Answer with a sequence number"]
  E -->|"already recorded"| G["Reuse the existing record"]
  F --> H["ingestAnswers"]
  H --> I["Owned fields and episode lists"]
  H --> J["Claims and referenced addresses"]
  H --> K["Origin names and icons"]
```

An identical answer consumes no new sequence number. A correction to the same URI has a different
hash and gets a new row. `replayAnswers` feeds the same ingest function from a recording.

Link previews save memory by dropping ordinary episode data. They keep the identity, numbering
and titles of episodes returned by `similarMedia` and `containingMedia`, since a later question
about that run can use those titles.

## Who supplied a field

In `src/worker/graph/ingest.ts`, a source writes its own row. A mention of another source's URI
can create a placeholder and a claim carrying the first source's description. That preserves who
said what even if the second source never answers. An entry the ingest cannot address gets a
quarantine reason, and the other entries can still land.

For repeated answers from the owner of a row, `fieldSeq` keeps the sequence number behind each
surviving field.

| Field | What survives |
| --- | --- |
| Scalar | Latest non-null value |
| Array | Longer list, with the new list winning a tie |
| `airingSchedule` | Latest supplied list, even if it shrank |
| Episode number repeated on one URI | Lower number and the sequence that supplied it |
| Season and year | Pairs with their popularity, so one title can appear on two season pages |

## When a page wakes

Changes to media, claims or episodes emit `graph:changed`. A description change that leaves the
indexed fields intact can emit `row:changed`. The live scheduler listens to both. It runs the
[merge](/tldr/merge/) and announces the affected views with `view:changed`. An origin change
has its own `origin:changed` event so a source icon can update directly.

An answer can therefore be in the log while its card is still being computed. The
[reader](/tldr/read/) waits for the pass before reporting a settled result. The ordering check
in `tests/unit/worker/extractor-ingest.test.ts` queries the log as soon as a listing event arrives.
