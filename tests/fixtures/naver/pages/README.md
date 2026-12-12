# Naver Webtoon's chapter pages

Recorded signed out from Japan on 2026-12-11 UTC (2026-12-12 in Japan), with `curl` under its own client name, no
cookie, and no redirect followed, from `https://comic.naver.com/webtoon/detail?titleId=<titleId>&no=<no>`. Times are
UTC. The recordings are requests 7, 12 to 16 and 18, and c03, c04, c05, c07, c11 and c12 of the APP-1407 design
(`roadmap/decisions/app-1407-measurements/` in the knowledge base).

`answers.json` holds each address asked, as asked, with its status: for a 302 its `location` header as recorded (Naver's
302 has no body), for a 200 the file below holding its page. Every other header is left out.

## The pages

Each page is cut to three parts, every kept line as recorded and in its order:

- its `<title>` line;
- the `<div class="wt_viewer">` element, each picture's `<img ... id="content_image_<k>">` whole, with the lines that
  hold only tabs and spaces removed;
- the `<script>` line before `window.__state__ = {`, through the end of its `nextArticle` object: the title's
  `titleId`, the chapter's `article` (one line of JSON with its `no` and `subtitle`), then `prevArticle` and
  `nextArticle` with their `no` (`''` for none) and the next one's `charge`. Only `omniscient-reader-316.html` also keeps a sample of the following
  `articleList`, with just `no`, `subtitle` and `charge` for the prologue, the first window boundary, the
  afterword and the latest chapters. The other pages omit it.

| File | Chapter | Asked at | Answer | Lines kept of the recorded page |
| --- | --- | --- | --- | --- |
| `omniscient-reader-316.html` | Omniscient Reader (747269) `no=316`, its newest free | 15:46:52 | 200, 293,816 bytes, 100 pictures | 48, 8087 to 8409, 8442 to 8470 of 8,501 |
| `the-greatest-estate-developer-1.html` | The Greatest Estate Developer (777767) `no=1` (2021) | 15:48:27 | 200, 38,960 bytes, 106 pictures | 48, 362 to 704, 737 to 765 of 796 |
| `tower-of-god-2.html` | Tower of God (183559) `no=2`, its first chapter (2010, uploaded again in 2020) | 15:48:41 | 200, 512,693 bytes, 5 pictures | 48, 16485 to 16522, 16555 to 16583 of 16,614 |
| `omniscient-reader-314.html` | Omniscient Reader `no=314`, whose list row says `bgm: true` | 16:55:29 | 200, 294,084 bytes (32,573 sent compressed), 99 pictures | 48, 111 to 115, 8098 to 8417, 8450 to 8478 of 8,509 |
| `tower-of-god-654.html` | Tower of God `no=654`, its newest | 16:55:50 | 200, 532,590 bytes (42,575 sent compressed), 110 pictures | 48, 16485 to 16837, 16870 to 16898 of 16,929 |
| `true-beauty-19.html` | True Beauty (703846) `no=19`, the last free chapter of a daily pass title | 16:56:24 | 200, 38,469 bytes (5,836 sent compressed), 61 pictures | 48, 662 to 867, 900 to 928 of 959 |
| `tower-of-god-100.html` | Tower of God `no=100` (`2부 19화`, between its list's windows) | 16:57:37 | 200, 517,767 bytes (42,457 sent compressed), 29 pictures | 48, 16485 to 16594, 16627 to 16655 of 16,686 |

`omniscient-reader-314.html` also keeps a fourth part, lines 111 to 115: the chapter's music, an `<audio id="bgmPlayer">`
whose `<source>` is an mp3 on `image-comic.pstatic.net`. `the-greatest-estate-developer-1.html`'s viewer also holds
the age rating Naver shows above the pictures, an `<img>` with no `content_image_` id.

Every picture of these pages is on `https://image-comic.pstatic.net/webtoon/`, which answered `no=316`'s picture 1 with
403 with no Referer, and with 200 with Naver's own. The same path under `https://shared-comic.pstatic.net/thumb/`
answered the same bytes with no Referer, and these pictures there with no Referer or another site's, each 690 wide:
`no=316`'s 1 (1600 tall) and 100 (648), The Greatest Estate Developer's 50 (1600), Tower of God `no=2`'s 1, 2 and 5
(8280, 6348 and 11,500), `no=654`'s 50 (1600) and `no=100`'s 1, 2 and 29 (1703, 805 and 1174), and True Beauty's 30
(1600).

## The phone page

`omniscient-reader-316-phone.html` is `https://m.comic.naver.com/webtoon/detail?titleId=747269&no=316` (15:47:43): 200,
95,497 bytes, another markup with 100 lazy pictures on `image-comic.pstatic.net/mobilewebimg/` and no `content_image_`,
cut to its `<title>` (line 78), its pictures' `<ul>` element (lines 171 to 990, the lines that hold only tabs and spaces
removed) and its `<script>` with `window.__state__ = {` through the end of its `nextArticle` object (lines 2040 to 2086
of 2,222). The reader never asks this host; the tests answer the chapter's own address with it.

## The redirects

Each answered 302 with no body, and is in `answers.json` with its `location` as recorded:

- Omniscient Reader `no=321`, a paid early chapter, free in 32 days (15:48:11), to `/webtoon/list?titleId=747269`;
- The Greatest Estate Developer `no=8`, charged on a daily pass title (15:48:15), to `/webtoon/list?titleId=777767`;
- Omniscient Reader `no=99999`, which does not exist (15:48:18), to the same list as `no=321`;
- a work for adults (846109) `no=1` (16:55:18), to Naver's log in, `https://nid.naver.com/nidlogin.login?...`.

## Asked again with a throwaway parameter

Omniscient Reader `no=316` with `&_=r1` answered 200 with the same 100 picture addresses (16:57:27). Its page is not
kept; it is why the tests answer an address carrying `_` as the one without it.

## Hand-made in the tests, and never answered by Naver

No page here is made: each case below is a recorded page changed in the test itself.

- `no=316`'s address answering `no=314`'s page, True Beauty's page, the phone page, and its own page with another
  `titleId`, without its `article` line, or with its pictures removed.
- `no=316`'s page with its first picture's `src` removed, on `http://`, on another host (`shared-comic.pstatic.net`,
  `image-comic.pstatic.net.example`), under another path (`/mobilewebimg/`), or with a name before the host.
- `no=316`'s address answering a 301 to itself, a 404 (Naver answered none for a chapter), a 500, a 503, and a fetch
  that fails.
