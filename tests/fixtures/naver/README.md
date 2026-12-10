# Naver Webtoon's episode lists

Recorded signed out from Japan on 2026-12-11, with a plain client and no cookie, from
`https://comic.naver.com/api/article/list?titleId=<titleId>&page=1&sort=DESC|ASC`: a window of 20 rows, newest first or
oldest first. Each answer is JSON: the title's `dailyPass` and `finished`, `pageInfo`, `articleList` (the window's rows)
and `chargeFolderArticleList` (the paid early rows, newest first, which only the newest window held).

## The trimming

The answers were compact JSON. Here they are indented, and the trimming only removes rows from `articleList` and
`chargeFolderArticleList`. Every field of a kept row, and every other field of the answer, is as Naver sent it.

| File | Request | Rows recorded | Rows kept |
| --- | --- | --- | --- |
| `list-747269-desc.json` | Omniscient Reader (AniList 119257 links `/webtoon/list.nhn?titleId=747269`), `DESC` | `no` 316 to 297 (`314. Ep.51 거대 설화 (3)` to `296. ...`, `시즌1 후기 만화` at 313), and 5 paid early rows, `no` 321 to 317 (`319. ...` to `315. ...`) | `no` 316, 315, 314, 313 (the afterword), 312, 309, 308, and the 5 paid early rows |
| `list-747269-asc.json` | 747269, `ASC` | `no` 1 to 20 (`000. 프롤로그` to `019. ...`), no paid early row | `no` 1 to 4 and 12 (`011. Ep.02 주인공 (5)`) |
| `list-777767-desc.json` | The Greatest Estate Developer, `DESC` | `no` 228 to 209 (`후기`, then `222화 - 하비엘과 로이드下 - 완` to `204화`) | `no` 228, 227, 226, 215 (`210화 - 최종화`) and 209 |
| `list-777767-asc.json` | 777767, `ASC` | `no` 1 to 20 (`1화` to `20화`) | `no` 1, 7, 8 and 20 |
| `list-703846-desc.json` | True Beauty, `DESC` | `no` 261 to 242 (`외전 마지막화+후기`, then `외전-32화[서준수호ep]` to `외전-14화 [주영ep]`), no paid early row | `no` 261, 260, 259, 257, 248 (`외전-20화[희연ep]`), 247, 245 and 242 |
| `list-703846-asc.json` | 703846, `ASC` | `no` 1 to 20 (`프롤로그`, then `1화` to `19화`) | `no` 1, 2, 3, 10, 11, 19 and 20 |
| `list-183559-asc.json` | Tower of God, `ASC` | `no` 1 to 20 (`예고편`, its trailer, then `1화` to `19화`) | `no` 1, 2, 3 and 20 |

True Beauty's two windows and Tower of God's first were recorded later the same day, at 08:03 JST, the same way. Tower
of God's newest window (`no` 654 to 635, `3부 235화` to `3부 216화`) is not kept: the tests read its first alone.

Title 744081, which the design read as a rotted link on 2026-12-08, answered `DESC` with HTTP 404 and an empty body
(no file: the tests answer it as a bare 404).

## What the rows say

- `no` is Naver's own count. The shown number is in `subtitle`, in two forms: a leading count (`313. Ep.51 ...`, whose
  `Ep.51` is the story's arc) on Omniscient Reader, and `222화 - ...` (`no` 227) on The Greatest Estate Developer and
  True Beauty. Each afterword shows no number. True Beauty's side stories, `외전-14화 [주영ep]` to `외전-32화[서준수호ep]`,
  carry a count of their own, and its prologue, `프롤로그`, shows no number; nor does Tower of God's trailer, `예고편`.
- Access, signed out: `charge` is false on Omniscient Reader's free rows, on The Greatest Estate Developer's `1화` to
  `7화` and on True Beauty's `프롤로그` to `18화`; true on every paid early row, on The Greatest Estate Developer's `8화`
  and later, and on True Beauty's `19화` and every side story. No row carries a `dailyPass` of its own: the title does,
  true on The Greatest Estate Developer and True Beauty (`dailyPassDuration` 24 on both) and false on Omniscient Reader.
- `serviceDateDescription` is the day a row came out (`26.12.08`), but on a paid early row the days until it is free
  (`32일 후 무료`).

## Pictures, measured 2026-12-11

A row's `thumbnailUrl` is on `image-comic.pstatic.net`. Omniscient Reader's `no` 316 there answered 403 with no
`Referer` and with another site's, and its JPEG (202 by 120) with Naver's own (`https://comic.naver.com/`).
`https://shared-comic.pstatic.net/thumb/<the same path>` answered the same bytes with no `Referer` and with another
site's, and the paid early row `no` 321's picture with no `Referer`, so a row's picture is drawn from there.
