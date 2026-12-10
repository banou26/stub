# The shared reader's episode pages and lists

Recorded signed out on 2026-12-08 (Look Back on 2026-12-10) from Japan, with a plain client and no cookie, from the
sites' own hosts:

- an episode page, `https://<site>/episode/<id>`, which names its series in
  `<script id='episode-json' type='text/json' data-value='{&quot;readableProduct&quot;:...}'>`;
- a list window, `https://<site>/api/viewer/pagination_readable_products?type=episode&aggregate_id=<series>&sort_order=desc|asc&offset=0`,
  50 rows at most, newest first or oldest first.

## The trimming

- **Episode pages** (`*-episode-<id>.html`): the 52 to 170 KB page is cut to its `episode-json` element, and its JSON
  to `readableProduct`'s `id`, `typeName`, `number`, `title` and `series` (`id`, `title`), encoded as the site encodes
  it. Every value is as recorded.
- **List windows** (`*-list-<series>-<order>.json`): only rows are removed, and they were compact JSON indented here.
  Every field of a kept row is as recorded.

| File | Series | Rows recorded | Rows kept |
| --- | --- | --- | --- |
| `jumpplus-episode-10834108156650024834.html` | Chainsaw Man part 1, `10834108156650024830` | | the page of `[第1話]` |
| `jumpplus-episode-3270375685341574016.html` | Chainsaw Man part 2, `3270375685341574005` | | the page of `[第98話]` |
| `jumpplus-list-10834108156650024830-desc.json` | part 1, newest | 50 (97 to 48) | 97, 96, 50, 49, 48 |
| `jumpplus-list-10834108156650024830-asc.json` | part 1, first | 50 (1 to 50) | 1, 2, 3 (free), 4, 48, 49, 50 |
| `jumpplus-list-3270375685341574005-desc.json` | part 2, newest | 50 (232 to 183) | 232, 231, 183 |
| `jumpplus-list-3270375685341574005-asc.json` | part 2, first | 50 (98 to 147) | 98, 99 (free), 100, 147 |
| `comicdays-episode-13933686331689344668.html` | Comic Days `13933686331689337750` | | the page of `第一話` |
| `comicdays-list-13933686331689337750-asc.json` | first | 50 (`第一話` to `【第二十七話(2)】`) | 1, 2, 15, 16 (1), (2), (3), 17 (1) |
| `comicdays-list-13933686331689337750-desc.json` | newest | 50 (`【第六十二話(3)】` to `【第四十六話(2)】`) | 62 (1 to 3, for sale), 59 (1 to 3, free) |
| `sundaywebry-episode-12207421983745504350.html` | Sunday Webry `12207421983745469823` | | the page of `第1話` |
| `sundaywebry-list-12207421983745469823-desc.json` | newest | 14, the whole series | all, byte for byte |
| `sundaywebry-list-12207421983745469823-asc.json` | first | 14, the whole series | all, byte for byte |
| `jumpplus-episode-3269754496401369355.html` | Look Back, a one-shot, `3269754496401369347` (2026-12-10) | | the page of `ルックバック` |
| `jumpplus-list-3269754496401369347-desc.json` | newest (2026-12-10) | 1, the whole series | all |
| `jumpplus-list-3269754496401369347-asc.json` | first (2026-12-10) | 1, the whole series | all |

Sunday Webry marks chapters 4 to 11 `unavailable` with the status `unpublished`. Comic Days' `【第六十二話】` is
`purchasable` and nothing else.

Hand-made in the tests, and never answered by a site: a 404 on an episode page (Shonen Jump+ did answer 404 for
`/episode/1` when measured, a 20 KB page not kept here), a 404 and a 500 on a list window, a 500 on an episode page, a
row made `rentable_via_ticket`, a second episode of part 1 answered with the first one's page, and Look Back's page
with its series made null (its recorded page names one).

A row's `thumbnail_uri` is on `cdn-scissors.gigaviewer.com` in every recorded window, and one of them (Chainsaw Man's
first chapter) answered its JPEG (280 by 140) with no `Referer` and with another site's (2026-12-10).
