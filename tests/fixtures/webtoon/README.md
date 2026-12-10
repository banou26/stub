# WEBTOON's episode lists

Recorded signed out from Japan, with a plain client and no cookie, on 2026-12-08 and, for the five Omniscient Reader
editions marked so, on 2026-12-10, from
`https://m.webtoons.com/api/v1/webtoon/<title_no>/episodes?pageSize=500[&cursor=<n>]`. The answers were compact JSON.
Here they are indented, and the trimming below only removes rows from `result.episodeList`. Every field of a kept row,
`nextCursor` and `success` are as WEBTOON sent them.

| File | Request | Rows recorded | Rows kept |
| --- | --- | --- | --- |
| `omniscient-reader-en.json` | title 2154 (English) | 315, `nextCursor` 0 | `episodeNo` 1 to 4 (the prologue, `Episode 0 - Prologue`, then 1 to 3) and 312 to 315 (311, `Season 1 Afterword`, 312, 313) |
| `omniscient-reader-fr.json` | title 2175 (French) | 315, `nextCursor` 0 | `episodeNo` 1, 2, 313, 314, 315 (`Prologue`, `Ep.1`, the season's special, `Ep.312`, `Ep.313`) |
| `omniscient-reader-de.json` | title 2582 (German), 2026-12-10 | 309, `nextCursor` 0 | `episodeNo` 1 to 4 (`Ep.0` to `Ep.3`) and 308, 309 (`Ep.307`, `Ep.308`, the newest: no afterword yet) |
| `omniscient-reader-es.json` | title 2208 (Spanish), 2026-12-10 | 316, `nextCursor` 0 | `episodeNo` 1 to 4 (`EP 0 - Prólogo` to `EP 3`) and 312 to 315 (`EP 311`, `Epílogo de T1`, `EP 312`, `EP 313`) |
| `omniscient-reader-id.json` | title 2109 (Indonesian), 2026-12-10 | 316, `nextCursor` 0 | `episodeNo` 1 to 4 (`000. PROLOG` to `003. Ep.01 ...`) and 312 to 315 (`311. Ep. 50 ...`, `Penutup Season 1`, `312. Ep. 51 ...`, `313. Ep. 51 ...`) |
| `omniscient-reader-th.json` | title 2106 (Thai), 2026-12-10 | 316, `nextCursor` 0 | `episodeNo` 1 to 4 (`000. บทนำ` to `003. Ep.01 ...`) and 312 to 315 (`311 Ep.50 ...`, `311.5 บทส่งท้าย ซีซัน 1`, `312 Ep.51 ...`, `313 Ep.51 ...`) |
| `omniscient-reader-zh.json` | title 2089 (Traditional Chinese), 2026-12-10 | 316, `nextCursor` 0 | `episodeNo` 1 to 4 (`000. 序幕` to `003. Ep.01 ...`), 12 (` 011. Ep.02 ...`, with its leading space) and 312 to 315 (`311. Ep.50 ...`, `第一季後記`, `312. Ep.51 ...`, `313. Ep.51 ...`) |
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
