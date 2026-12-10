# WEBTOON's episode lists

Recorded signed out on 2026-12-08 from Japan, with a plain client and no cookie, from
`https://m.webtoons.com/api/v1/webtoon/<title_no>/episodes?pageSize=500[&cursor=<n>]`. The answers were compact JSON.
Here they are indented, and the trimming below only removes rows from `result.episodeList`. Every field of a kept row,
`nextCursor` and `success` are as WEBTOON sent them.

| File | Request | Rows recorded | Rows kept |
| --- | --- | --- | --- |
| `omniscient-reader-en.json` | title 2154 (English) | 315, `nextCursor` 0 | `episodeNo` 1 to 4 (the prologue, `Episode 0 - Prologue`, then 1 to 3) and 312 to 315 (311, `Season 1 Afterword`, 312, 313) |
| `omniscient-reader-fr.json` | title 2175 (French) | 315, `nextCursor` 0 | `episodeNo` 1, 2, 313, 314, 315 (`Prologue`, `Ep.1`, the season's special, `Ep.312`, `Ep.313`) |
| `tower-of-god-1.json` | title 95 (English), first page | 500, `nextCursor` 501 | `episodeNo` 1, 2, 79, 80, 81 (season 2 starts again at `Ep. 0` on row 80) and 501 |
| `tower-of-god-2.json` | title 95, `cursor=501` | 152, `nextCursor` 0 | `episodeNo` 502 and 653 (the newest) |
| `unknown-title.json` | title 999999999 | none: HTTP 200 with `{"result":null,"message":null,"success":false}` | whole |

Hand-made in the test, and never answered by WEBTOON: a 404, and a 500 on a second page.

## Canvas, measured 2026-12-10

Signed out, from Japan, with a plain client. Canvas work 1122791 (`/en/canvas/charlotte-and-dribs/list?title_no=1122791`,
found on `https://www.webtoons.com/en/canvas/list?genreTab=ALL&sortOrder=UPDATE`) asked of the list above answered
HTTP 200 with the bytes of `unknown-title.json`, and asked of `https://m.webtoons.com/api/v1/canvas/1122791/episodes?pageSize=500`
answered its episodes. Canvas numbers its works apart, so a Canvas link mints no handle
(`tests/unit/sources/reading/links.test.ts`).

## Pictures, measured 2026-12-10

A row's `thumbnail` is a path on WEBTOON's picture hosts. `https://webtoon-phinf.pstatic.net/<path>` answered 403 with
no `Referer` and the PNG with WEBTOON's own, and `https://swebtoon-phinf.pstatic.net/<path>` answered the same PNG
(202 by 142) with no `Referer` and with another site's, so a row's picture is drawn from the second.
