# Tapas's episode pages

Recorded signed out from Japan on 2026-12-11 UTC (2026-12-12 in Japan), with `curl` under its own client name, no
cookie, and no redirect followed, from `https://tapas.io`. Times are UTC. The recordings are requests 1, 4, 5, 6 and 22
and c09 of the APP-1407 design (`roadmap/decisions/app-1407-measurements/` in the knowledge base).

`answers.json` holds each address asked, as asked, with its status and the file below holding its page. Every header
is left out.

## The pages

Each page is cut to these parts, every kept line as recorded and in its order, with the lines that hold only spaces
removed:

- its `<title>` line;
- on Episode 0's and Episode 4's pages only, the page's settings block, `var pandaConfig = { ... };` in its `<script>`,
  with four of its keys: `uname` (`'__anonymous__'`), `email` (`''`), `isSignedIn` (`false`) and `userId` (`-1`);
- on those two pages too, the header's two Log in controls, the computer's button and the phone's link, each marked
  `data-tiara-action-name="login_click"`, with the Publish link between them;
- the episode's `<div id="episode-<id>" ... data-ep-id="<id>">` opening tag, which also names the episode's title and
  the episodes before and after it (`-1` for none), through the end of its pictures' `<article>`, each picture's
  `<img class="content__img js-lazy">` whole; on a page Tapas filters, through the
  `<div class="viewer viewer--filtered">` line, as no picture follows it.

| File | Address | Asked at | Answer | Lines kept of the recorded page |
| --- | --- | --- | --- | --- |
| `solo-leveling-2095753.html` | `/episode/2095753`, Solo Leveling's Episode 0, a free row | 15:45:53 | 200, 152,633 bytes, 31 pictures | 9, 139 to 141, 154, 155, 160, 165, 174 to 176, 449 to 479, 768 to 1255 of 2,833 |
| `solo-leveling-2099909.html` | `/episode/2099909`, its Episode 4, wait or pay | 15:46:28 | 200, 95,578 bytes, `viewer--filtered`, no picture | 9, 139 to 141, 154, 155, 160, 165, 174 to 176, 449 to 479, 768 to 778 of 2,023 |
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
- Episode 0's address answering a 302 to itself, a 302 with no `location`, a 404, a 500, a 503, and a fetch that fails.
- Episode 4's page naming another episode than itself.
- In the reader's browser tests (`tests/read-page.spec.ts`), through the rig's `specTapas` (`tests/fake-fetch.ts`):
  Episodes 1, 2, 3 and 19 answered free, each Episode 0's page with its id, title and neighbours changed, Episode 1's
  naming Episode 3 after it and Episode 19's two episodes no row holds; Episode 0's read again answered by its read with
  `_=r1`, by that read with each `exp` an hour later, by that read with its first picture a pixel taller, and by a 500;
  and a read held back until the test lets it answer.

## Made logged in, and never recorded

No logged in page was ever recorded, and none may be. What a made one changes is what the owner's own look at a logged
in Tapas found on 2026-12-12 (the APP-1407 design, "What the owner's own Chrome showed on Tapas"), facts only: the
settings block's `isSignedIn: true` and no `login_click` in the header; an episode the account has not unlocked still
filtered and still naming itself; one it unlocked listing its pictures, its element marked `data-is-rental="true"`.
`tests/unit/sources/tapas/made-pages.ts` makes them from Episode 0's and Episode 4's pages, with a made email
(`reader@example.org`), user id (`4242`) and name in the settings block and the name in a made header, so a test can
look for each of them in what a read on the session hands back. Beside them, by hand in the tests:

- Episode 4's page with its settings block saying nothing of a log in, and with `isSignedIn: true,` written in its
  title, before the block;
- Episode 0's page without its first picture's width and without its title;
- Episode 0's page logged in and not marked unlocked, and its unlocked page with every `content__img` renamed, so it
  lists no picture;
- a read on the session answered by a redirect as a browser gives it under `redirect: 'manual'` (an `opaqueredirect`
  of status 0), an `opaqueredirect` of status 200, a status 0 of another type, a 301 and a 302; a 404 with
  `not-found.html` and a 500.
