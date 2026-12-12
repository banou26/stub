---
title: How a chapter opens
description: Follow Continue from the book's tracker count through source selection, the publisher's answer, and the saved place in the reader.
---

Take an English chapter with two copies. Episode 3 opens on Tapas. Episode 4 needs a login there
and opens for free on WEBTOON. Next takes the reader to the English copy of Episode 4 on WEBTOON.
If both sites open Episode 5, Next stays on WEBTOON. A French copy of Episode 6 can appear at the end
of the English edition. The reader chooses whether to change languages.

That book is a test case. The lists in `tests/fake-fetch.ts` combine two recorded formats under a
fictional title, and `tests/read-page.spec.ts` exercises both sites at phone and desktop widths.

## From a book to one chapter

The title page has the book's address before it has all its chapters. The Read button can link to
`/read/<book>` immediately. A shared link to `/read/<book>/<chapter>` already names the chapter.
The first path goes through `src/router/read/book.tsx`. Both end in `src/router/read/index.tsx`.

```mermaid
flowchart TD
  BOOK["Read or Continue<br/><small>book address</small>"] --> R["resolveBook<br/><small>rows, languages, saved places and tracker count</small>"]
  R --> CH["Chapter address"]
  DIRECT["Shared chapter link"] --> CH
  CH --> LIST["chapterRows<br/><small>which copies exist?</small>"]
  CH --> PAGE["readChapter<br/><small>what does this page open?</small>"]
  LIST --> PICK["editionOf and platformFor"]
  PAGE --> PICK
  PICK --> SW{"Is there a replacement?<br/><small>if (replacement)</small>"}
  SW -->|"free copy of this chapter in this language"| REPLACE["Replace this history entry"]
  REPLACE --> CH
  SW -->|"stay on this site"| DRAW["Draw pictures or the chapter's actions"]
  classDef view fill:#4572b5,stroke:#8db0de,color:#ffffff
  class R,LIST,PICK,DRAW view
```

The list and the chapter can answer in either order. Three rules explain the result.

1. **Resolve Continue once.** `src/router/read/resolve.ts` reads the tracker count and the places kept
   on the device. The next chapter can have a partly read copy. Its saved place can also name the
   language the person was reading on another device. The book route gives late answers five seconds
   before using what it knows. The title page and the book route share the choice through
   `useBookChapter` in `src/router/home/chapters.tsx`.
2. **Match the chapter and language.** `chapterRows` in `src/router/home/units.ts` groups translations
   by chapter number. A special without a number keeps its own row. If a site has to use its own
   sequence after the numbering restarts, the list stays with one edition. `platformFor` prefers the
   current site when it opens this chapter, then the first available free copy in the row's order.
   The language menu has one entry per language.
3. **Respect the answer.** Pictures already open stay on screen. A site that answers `gone` or
   `not-opened` is passed over for that address during the visit. If both sites refuse, the reader
   stops switching. A network failure follows the retry schedule in `src/components/reader/strip.ts`.
   An automatic switch replaces the current history entry so Back returns to the previous page.

## Which requests use an account?

`src/worker/yoga.ts` supplies `READING_SESSIONS` only for a chapter the viewer opened. The reader
can ask for a free next chapter at 85 percent. That read ahead has no account reader. The worker
also checks whether the site is enabled and whether this Stub site asks it at all.

```mermaid
flowchart TD
  REQUEST["readChapter<br/><small>src/sources/reading/pages.ts</small>"] --> ENABLED{"Is the reader unavailable?<br/><small>if (!read)</small>"}
  ENABLED -->|"disabled or unsupported"| REFUSED["refused<br/><small>no request</small>"]
  ENABLED -->|"reader available"| PUBLIC["Ask the publisher without an account"]
  PUBLIC --> CLOSED{"Did the page decline to open?<br/><small>answer.kind === 'not-opened'</small>"}
  CLOSED -->|"pictures or gone"| FIRST["Use the first answer"]
  CLOSED -->|"chapter did not open"| OWN["Try the site's account reader if present"]
  OWN --> MISSING{"No account answer?<br/><small>if (!own)</small>"}
  MISSING -->|"no reader or no connection"| FIRST
  MISSING -->|"connected Tapas account"| SECOND["Use the account answer"]
  classDef view fill:#4572b5,stroke:#8db0de,color:#ffffff
  classDef refuse fill:#46464b,stroke:#8b8c93,color:#f2f2f4
  class FIRST,SECOND view
  class REFUSED refuse
```

`src/worker/reading-sessions.ts` supplies the Tapas reader. A connected Tapas account can receive
a second request for the episode. `src/router/read/log-in.ts` chooses the action on a chapter that
stays closed. A sign-in or sign-out invalidates the answers held for that site in the tab. A disabled
site is also cleared. WEBTOON and Naver Webtoon have no account reader here.

## Two numbers for the same Naver chapter

The number in a link can include a prologue or a special. In the recorded *Omniscient Reader*
chapter, `naver:ko.747269-316` names page 316, whose printed chapter number is **314**. Counting
from the address would move the reader two chapters ahead.

The book lists its oldest and newest chapters in two windows. The page itself can name the chapters
between them. `src/sources/naver/pages.ts` reads that index and the site's own Previous and Next links.
`src/router/read/naver-index.ts` compares the printed numbers in the overlap before using the index to
resolve Continue. A disagreement, a missing index or a timeout leaves the book route with its original
fallback. Drawing the button alone never requests a chapter to fill the gap.

## What a saved place means

The reader reports a position out of 1,000 by picture. On a strip of 30 pictures, a place of 400 is
the top of picture 13. That remains true when the reader changes width or opens the sidebar.
`src/components/reader/strip.ts` converts between that place and the strip's pixel coordinates.

Naver's pages omit image sizes. When a picture loads, `src/components/reader/index.tsx` measures its
height and restores the same fraction of the picture at the top of the window. A short placeholder
at the end cannot by itself finish the chapter. The tab retains learned heights with the pictures
for Back.

`useResume` in `src/router/watch/resume.ts` looks for the newest place among the chapter's copies
in the current language. If the list names a second copy after the pictures appear, an untouched
strip can still resume. Once the reader starts scrolling, the late answer leaves them where they are.
The next place is saved under the address actually read.
