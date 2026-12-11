# Tapas's series pages and episode lists

Recorded signed out from Japan on 2026-12-11, with a plain client and no cookie, from `tapas.io`:

- a series page, `https://tapas.io/series/<slug>`, which names its numeric id in its app links
  (`<meta property="al:ios:url" content="tapastic://series/202473" />`);
- a list window, `https://tapas.io/series/<id>/episodes?page=1&sort=NEWEST|OLDEST&max_limit=20`, 20 rows at most,
  newest first or oldest first. Each answer is JSON: `data.pagination`, `data.episodes` and `data.body`, the same rows
  as an HTML fragment.

## The trimming

- **Series pages** (`series-<slug>.html`): the 153 KB, 191 KB and 31 KB pages are cut to their ten lines of app links,
  lines 49 to 58 as recorded, which hold the id, and the line of their script naming the series' kind (line 2640 of
  Solo Leveling's, 3113 of Villains' and 2417 of the novel's).
- **Pages answering 404** (`series-sss-class-revival-hunter.html`, `series-unknown.html`): the 3 KB pages are cut to
  their message, the `<div class="section error">` element as recorded.
- **List windows** (`episodes-<id>-newest.json`, `episodes-<id>-oldest.json`): `data.body` is removed and rows are
  removed from `data.episodes`. Every field of a kept row, `code`, `msg`, `type`, `error_details` and
  `data.pagination` are as recorded. The answers were compact JSON, indented here.

| File | Request | Rows recorded | Rows kept |
| --- | --- | --- | --- |
| `series-solo-leveling-comic.html` | Solo Leveling's comic, the slug AniList 105398 links (`/series/solo-leveling-comic/info`) | | its id, 202473, and its kind |
| `episodes-202473-newest.json` | 202473, `NEWEST` | 20 of 202 (`scene` 202 to 183): `Special Episode 21 (Series Finale)` to `Special Episode 2` | `scene` 202, 201, 187, 186, 183 |
| `episodes-202473-oldest.json` | 202473, `OLDEST` | 20 (`scene` 1 to 20): `Episode 0` to `Episode 19` | `scene` 1 to 5 and 20 |
| `series-villains-are-destined-to-die.html` | Villains Are Destined to Die, a comic a Solo Leveling page recommends | | its id, 186414, and its kind |
| `episodes-186414-newest.json` | 186414, `NEWEST` | 20 of 226 (`scene` 226 to 207): `214. The Ending` to `195. Unspeakable Feelings` | `scene` 226, 225, 207 |
| `episodes-186414-oldest.json` | 186414, `OLDEST` | 20 (`scene` 1 to 20): `Prologue`, `1. Normal Mode Cleared!` to `19. A Treasured Gift` | `scene` 1 to 4 and 20 |
| `series-sss-class-revival-hunter.html` | `sss-class-revival-hunter` | HTTP 404 | the message: "Sorry, this content is not available in your country." |
| `series-unknown.html` | `zz-no-such-series-2026-12-11`, a slug no series has | HTTP 404 | the message: "We couldn't find the page you're looking for." |
| `series-that-time-i-got-reincarnated-as-a-slime-novel.html` | That Time I Got Reincarnated as a Slime's novel, the slug AniList's NOVEL 86355 linked when the design was reviewed (2026-12-08), recorded at 08:37 JST | | its id, 298658, and its kind |

## A series' kind

A series page's script names its kind: `seriesType: 'COMICS',` and `comic: true,` on Solo Leveling's and Villains', and
`seriesType: 'BOOKS',` and `comic: false,` on the novel's, whose title reads "Tapas Web Novels". The novels listing,
`https://tapas.io/novels`, answered a redirect to `/menu/3`, whose answer names no series (its list is drawn in the
browser), so the novel was taken from AniList's link.

## What the rows say

- `scene` is Tapas's own count, one ahead of the shown number: `Episode 0` is scene 1, `1. Normal Mode Cleared!` scene 2.
- Access, signed out: `free` true on Solo Leveling's episodes 0 to 3 and Villains' prologue to chapter 2; `must_pay`
  true on Solo Leveling's specials 6 to 21 and on every row of Villains' newest window; neither on the rows between,
  which the series page calls "wait or pay" (`waitOrPay: true`, `isWuf: true`). No recorded row is `early_access`,
  `free_access` or `unlocked`.
- `thumb_url` is on `us-a.tapas.io` in every recorded window. Solo Leveling's `Episode 0` picture answered its PNG
  (300 by 300) with no `Referer` and with another site's, the same bytes (2026-12-11).

## What answered 404

`sss-class-revival-hunter`, which the design read as a rotted link on 2026-12-08, answered 404 with the region page
above, as `overgeared` (Overgeared, recommended on the same Solo Leveling page) did. So it is a series Tapas refuses to
an address in Japan, not a slug gone; whether it answers through FKN's relays was not measured. A slug no series has
answers 404 with the other page. Both settle with no unit.

Hand-made in the tests, and never answered by Tapas: a series page with no app link, one naming no kind, a 404 and a
500 on a list window, and a second slug answered with Solo Leveling's page.
