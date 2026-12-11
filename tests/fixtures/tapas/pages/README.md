# Tapas's episode pages

Recorded signed out from Japan on 2026-12-11 UTC (2026-12-12 in Japan), with `curl` under its own client name, no
cookie, and no redirect followed, from `https://tapas.io`. Times are UTC. The recordings are requests 1, 4, 5, 6 and 22
and c09 of the APP-1407 design (`roadmap/decisions/app-1407-measurements/` in the knowledge base).

`answers.json` holds each address asked, as asked, with its status and the file below holding its page. Every header
is left out.

## The pages

Each page is cut to two parts, every kept line as recorded and in its order:

- its `<title>` line;
- the episode's `<div id="episode-<id>" ... data-ep-id="<id>">` opening tag, which also names the episode's title and
  the episodes before and after it (`-1` for none), through the end of its pictures' `<article>`, each picture's
  `<img class="content__img js-lazy">` whole, with the lines that hold only spaces removed; on a page Tapas filters,
  through the `<div class="viewer viewer--filtered">` line, as no picture follows it.

| File | Address | Asked at | Answer | Lines kept of the recorded page |
| --- | --- | --- | --- | --- |
| `solo-leveling-2095753.html` | `/episode/2095753`, Solo Leveling's Episode 0, a free row | 15:45:53 | 200, 152,633 bytes, 31 pictures | 9, 768 to 1255 of 2,833 |
| `solo-leveling-2099909.html` | `/episode/2099909`, its Episode 4, wait or pay | 15:46:28 | 200, 95,578 bytes, `viewer--filtered`, no picture | 9, 768 to 778 of 2,023 |
| `solo-leveling-2860622.html` | `/episode/2860622`, its Special Episode 21, `must_pay` | 15:46:40 | 200, 94,877 bytes, `viewer--filtered`, no picture | 9, 768 to 778 of 1,991 |
| `solo-leveling-2095753-again.html` | `/episode/2095753?_=r1`, Episode 0 again with a throwaway parameter | 15:54:09 | 200, 152,633 bytes, 31 pictures | 9, 768 to 1255 of 2,833 |
| `villains-1901076.html` | `/episode/1901076`, Villains Are Destined to Die's Prologue, a free row | 16:56:45 | 200, 190,504 bytes (32,482 sent compressed), 62 pictures | 9, 768 to 1720 of 3,309 |

Each picture is on `us-a.tapas.io`, its address signed until one hour after the answer's `Date`: `exp=1797007553` on
Episode 0, `exp=1797008049` on its read again with `_=r1`, at the same paths with the same sizes, and `exp=1797011805`
on the Prologue. Episode 0's pictures 1 and 31, and the Prologue's picture 42 (a GIF listed 940 by 2575), were asked at
the addresses listed here and answered 200 with no Referer, or with another site's, at the size listed. The read again
with `_=r1` is why the tests answer an address carrying `_` as the one without it.

## The 404

`not-found.html` is Tapas's answer for `/episode/999999999`, an episode that does not exist (15:46:45): 404, 3,392
bytes, "We couldn't find the page you're looking for.", cut to its `<title>` (line 8) and its
`<div class="section error">` element (lines 31 to 35 of 77).

## Hand-made in the tests, and never answered by Tapas

No page here is made: each case below is a recorded page changed in the test itself.

- Episode 0's address answering the Prologue's page, and the Prologue's answering Episode 0's.
- Episode 0's page with its viewer marked `viewer--filtered`; without its `data-ep-id`; with another episode before or
  none after it; with its title written with entities.
- Episode 0's page with its first picture's `data-src` removed, on `http://us-a.tapas.io`, on another host
  (`us-b.tapas.io`, `tapas.io`, `us-a.tapas.io.example`), with a name before the host or with another port; with its
  width or height 0 or removed.
- Episode 0's address answering a 302 to itself, a 301 with no `location`, a 404, a 500, a 503, and a fetch that fails.
