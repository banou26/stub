---
title: How a chapter opens
description: Follow Continue from the book's tracker count through source selection, the publisher's answer, and the saved place in the reader, and see how the reader turns pages.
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

## Reader navigation

The top bar has separate links to Stub and to the book. At 1100 CSS pixels and above, the search
field stays centred in the window as the chapter name and reading progress change. Below that width,
the search button opens the field across the bar. Enter submits the search. Escape clears the field
and returns focus to the button when the field closes.

The reading bar and sidebar omit the platform link. A chapter Stub cannot open can still offer a
link to the publisher, as can the end of the newest chapter.

## Turning pages

The Reading menu beside Width offers four ways to read a chapter. **Scroll** is the default, and the window
scrolls the strip. The three page modes keep the same strip in the same window, but the window moves only
when a page turns. `src/components/reader/pages.tsx` turns the pages. The rules live in
`src/components/reader/pagination.ts`, which touches no page, so `tests/unit/components/pagination.test.ts`
checks them on the recorded WEBTOON and Tapas chapters and on Naver's learned heights.

- **Pages, overlapping.** A page is one screen of the strip. The next page starts 88 percent of a screen
  further down, so the last 12 percent of a page shows again at the top of the next. The last page ends at
  the strip's end.
- **Pages, cut at gaps.** As overlapping, but the reader looks for a gap between panels in the last third of
  each page. `findGap` takes a band of rows that are each near white, or each near black, across the whole
  picture, at least 3 percent of the strip's width tall, and cuts at the middle of the lowest one. The page
  shows the strip down to the cut and covers the rest of the screen in the page's background. The next page
  starts at the cut. A page with no gap overlaps. A sky has colour, so it is no gap, and a third with nothing
  drawn in it gives none. The finder reads rows, not panels: the white inside a speech bubble that touches
  both edges of the picture is a band of white across its whole width, so it is taken as a gap, and the page
  ends inside the bubble.
- **Pages, one picture each.** Each picture is a page, whole and centred in a box as wide as the strip and
  as tall as the window.

After the last page, the chapter's end is a page of its own: the next chapter's card and the book's tracker
row. A last page that ends above the window's bottom, as one starting at a cut can, covers the rest of the
screen under the strip's end, so a tap there turns to the end's page and opens no chapter. Only a strip
shorter than a screen shows the chapter's end under it on its first page. Where the end's page fits the
window, it does not scroll. Where it is taller, it scrolls on its own down to its last row, but never up
into the strip, and a swipe down from inside it scrolls back to its top and turns no page. At its top, a
wheel up or a swipe down turns back to the last page and scrolls nothing. A click on the third of the
window at the end side turns to the next page, on the start side to the page before, and in the middle
shows or hides the bars. A drag, a click with a modifier key held, and a click that closes an open menu or
leaves a field turn nothing. On a touch screen a swipe up turns to the next page and a swipe down to the
one before. A wheel turns one page a gesture, over the bars and the sidebar too, as it scrolls the strip
there in Scroll, but not over an open menu. The arrows, Page Down, Page Up and Space turn pages, and Home
and End go to the first and the last page. An arrow past either end opens the chapter beside it, as it
does in Scroll. While the Chapters panel is open, no key turns a page.

The bars cover the top and the bottom of a page while they show. A turn forward hides them, as a scroll down
does, unless the mouse rests off the picture, and a turn back leaves them as they are. So no turn goes past
the last row in sight, and where the bars stay after a turn, the next page starts so that its first row in
sight is under the top bar. With the bars shown, End puts the strip's end just over the bottom bar, and a
page of **Pages, cut at gaps** looks for its gap only above it. In **Pages, one picture each** the picture
fits between the bars while they show. A turn back goes back only as far as keeps every row in sight with
the bars as they show now. That holds after End or a saved place, where no turn forward is there to return
to, and on a page a turn forward made with the bars gone, now shown. The page it reaches does not end at a
gap above the page it came from, at any window height, also where that page's cut was found before.

A turn moves the window, so the place by picture, the percent, the saved place, read ahead and the 85 percent
count read it as they read a scroll. A turn forward counts as reading, as a scroll of that distance does.
Home, End, a change of mode and a saved place are jumps, which count nothing. The turns of one visit are kept
by picture (`createTurns`), so a turn back lands on the same page with the same cut, also after Naver's
pictures have told their heights, unless the bars now shown would leave a row of it unseen.

### How the gap finder sees the pictures

A browser does not let a page read the pixels of a picture from another site unless that site allows it.
WEBTOON's, Tapas's and Naver Webtoon's image servers send no `access-control-allow-origin` header (measured
2026-12-13). So in **Pages, cut at gaps** only, `src/components/reader/picture-bytes.ts` reads each picture
once through FKN's proxy (`src/utils/fetch.ts`), with no credentials and no Referer. That helper
calls `cloud.fetch` explicitly, including when the FKN extension is installed. The strip draws the
picture from those bytes through an object URL, and the gap finder reads the same bytes, so the picture is
not downloaded from its own address as well.

An object URL is revoked when its picture leaves the strip's window, when the mode changes and when the
chapter closes. The bytes are kept for the visit, up to 64 MiB, so a picture that comes back into the window
on a turn back is drawn from them at once and is not read again. Past 64 MiB the oldest bytes are let go,
and such a picture is read again when it comes back. A change of mode lets them all go.

A read that fails, answers no image or passes 16 MiB leaves the picture to load from its own address, as in
Scroll, and every page whose last third holds it overlaps. So does a read that hears nothing for 5 seconds,
or takes more than 15 seconds in all. While a picture is read, its box stays empty. Until the pictures of a
page's last third arrive, that third stays covered. It is then uncovered down to the cut, and the cut stays
the same for the rest of the visit.

`READ_THROUGH_FKN` in that file is the one switch. Turned off, the pictures load from their own addresses
and every page overlaps. Scroll, overlapping and one picture each always load the pictures from their own
addresses.
