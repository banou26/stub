# WEBTOON's chapter pages

Recorded signed out from Japan on 2026-12-11, with a plain `curl` under its own client name, no cookie, and no redirect
followed, from `https://www.webtoons.com`. Times are UTC.

`answers.json` holds each address asked, as asked, with its status: for a 301 its `location` header as recorded (a
relative address, and WEBTOON's 301 has no body), for a 200 or a 404 the file below holding its page. Every other header
is left out.

## The built addresses

A chapter's address built from its id, with every slug made up as `x`:
`/<language>/x/x/x/viewer?title_no=<title>&episode_no=<episode>`, `zh-hant` for the Traditional Chinese edition. Each
answered 301 to the address its chapter's page was recorded at.

| Chapter | Asked at |
| --- | --- |
| Omniscient Reader, English (2154), episode 315 | 01:58:29 |
| Omniscient Reader, Traditional Chinese (2089), episode 315 | 01:58:34 |
| Omniscient Reader, English, 316; French (2175), 315; Thai (2106), 315; German (2582), 309; Spanish (2208), 315; Indonesian (2109), 315; Tower of God (95), 653; Bastard (485), 1 | 02:27:23 to 02:27:53, in that order, 4 seconds apart, for these fixtures |

Also kept: Bastard's first chapter at `/en/thriller/bastard/episode-1/viewer?title_no=485&episode_no=1` (01:17:44),
which answered 301 to its real address at `ep-0`.

## The pages

Each page is cut to three parts, every kept line as recorded and in its order:

- its `<title>` line;
- the `<div ... id="_imageList">` element, each picture's `<img class="_images">` whole, with the lines between them
  that hold only tabs and spaces removed;
- the `<script>` line before `window.__viewerState__ = {`, through the end of its `viewerParam` object.

| File | Asked at | Answer | Lines kept of the recorded page |
| --- | --- | --- | --- |
| `omniscient-reader-en-315.html` | 01:15:27 | 200, 523,351 bytes, 146 pictures | 30, 3731 to 5339, 10225 to 10242 of 10,398 |
| `omniscient-reader-en-316.html` | 01:17:11 | 200, 523,316 bytes, 145 pictures | 30, 3730 to 5327, 10225 to 10242 of 10,398 |
| `bastard-1.html` | 01:17:49 | 200, 84,595 bytes, 46 pictures | 30, 375 to 883, 2109 to 2126 of 2,282 |
| `omniscient-reader-fr-315.html` | 01:18:00 | 200, 511,123 bytes, 146 pictures | 30, 3734 to 5342, 9890 to 9907 of 10,063 |
| `omniscient-reader-zh-315.html` | 01:18:04 | 200, 597,138 bytes, 239 pictures | 30, 3738 to 6369, 11068 to 11085 of 11,241 |
| `tower-of-god-653.html` | 01:38:26 | 200, 934,763 bytes, 140 pictures | 30, 7427 to 8969, 17890 to 17907 of 18,063 |
| `omniscient-reader-th-315.html` | 01:38:30 | 200, 659,988 bytes, 187 pictures | 30, 3739 to 5798, 10377 to 10394 of 10,550 |
| `omniscient-reader-de-309.html` | 01:38:35 | 200, 470,522 bytes, 105 pictures | 30, 3657 to 4814, 9284 to 9301 of 9,457 |
| `omniscient-reader-es-315.html` | 01:40:54 | 200, 500,100 bytes, 147 pictures | 30, 3734 to 5353, 9926 to 9943 of 10,099 |
| `omniscient-reader-id-315.html` | 01:40:58 | 200, 559,261 bytes, 165 pictures | 30, 3736 to 5553, 10110 to 10127 of 10,283 |

## The 404

`not-found.html` is WEBTOON's "Connect Error" page, 3,107 bytes, cut to its `<title>` (line 21) and its
`<div class="error_area">` element (lines 58 to 65 of 84). Four addresses answered it, byte for byte the same (SHA-256
`399bfab74c9f920d...`), and all four are in `answers.json`:

- the built address of Omniscient Reader's English episode 317, a Fast Pass chapter (01:58:47);
- the same chapter with the slug `x` (01:40:21);
- Omniscient Reader's episode 99999, which never existed, with the slug `x` (01:17:19);
- The Greatest Estate Developer (3596) episode 8, past its free chapters, with the slugs `a/b` (01:17:15).

## Asked again with a throwaway parameter

The English episode 315's real address with `&_=r1` answered 200 with the same 146 pictures (01:58:39), and its built
address with `&_=r1` answered 301 to the real address without `_=r1` (01:58:43). Neither page is kept; they are why the
rig answers an address carrying `_` as the one without it.

## Hand-made in the tests, and never answered by WEBTOON

In the browser rig, a spec answers an address itself through the page's `specWebtoon` (tests/fake-fetch.ts), before the
recorded answers: `tests/read-page.spec.ts` answers the English episode 314's built address with a page it makes of 30
pictures of 800 by 1280, or of 3 naming episode 999, and the English episode 315's built address with a 500.

In the unit tests:

- A built address redirecting to Bastard's old address (which then redirects again, as recorded), to `m.webtoons.com`,
  to `http://www.webtoons.com`, to another host, to a `blob:` address naming `www.webtoons.com`, to `www.webtoons.com`
  with a name before the host or with another port, with no `location`, and to an absolute address on
  `www.webtoons.com`, the form WEBTOON wrote from its phone host.
- The built address of episode 99999 redirecting to its address with the slug `x`.
- The English episode 315's real address answering episode 316's page, the French episode 315's page, its own page
  without its picture list or with that list empty, its own page with one picture's height or address removed or its
  address not an https one, the 404 page with a 200, a 503, and a fetch that fails.
- The built address of the English episode 315 answering a 500.
