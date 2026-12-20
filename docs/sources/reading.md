# Manga and webtoon catalogues

Stub uses the publisher links on the book’s AniList record. It requests only a matching catalogue
on a supported host. The chapter list can be a selection, especially where a publisher initially shows
the first and most recent chapters. A missing chapter can still be on the publisher’s site.

Each link opens the publisher’s reader. The publisher controls sign-in, region, purchases, language and
availability. Stub does not retrieve or redistribute chapter artwork. Free and paid indicators
come from the publisher’s list. An unmarked entry has unknown access.

## Checked catalogues

These examples are from signed-out public title pages on December 20, 2026. Counts are the number of
distinct chapter links on that page, including parts and extras. They can change.

| Site | Language | Sample catalogue | Links |
| --- | --- | --- | ---: |
| Big Comics | Japanese | [Goodnight Punpun](https://bigcomics.jp/series/ed6abb572575e) | 10 |
| Champion Cross | Japanese | [BEASTARS](https://championcross.jp/series/54da5cc996b67) | 10 |
| Young Animal | Japanese | [Berserk](https://younganimal.com/series/f68f676b354d4) | 10 |
| Young Champion Web | Japanese | [The Dangers in My Heart](https://youngchampion.jp/series/17b22001a83f7) | 10 |
| Hana to Yume+ | Japanese | [Yona of the Dawn](https://hanayume.com/series/63acd7ad766f6) | 10 |
| Takecomic | Japanese | [Made in Abyss](https://takecomic.jp/series/3f846451aff2d/new) | 10 |
| Rimacomi+ | Japanese | [NANA](https://rimacomiplus.jp/cookie/series/5c0218016964e) | 10 |
| Omoi | English | [Attack on Titan](https://www.omoi.com/series/attack-on-titan) | 37 |
| Manga Park | Japanese | [Berserk](https://manga-park.com/title/151) | 420 |
| Manga UP! Japan | Japanese | [My Dress-Up Darling](https://www.manga-up.com/titles/395) | 10 |
| Kadocomi | Japanese | [Bloom Into You](https://comic-walker.com/detail/KC_002450_S) | 1 |
| Niconico Manga | Japanese | [One-Punch Man](https://manga.nicovideo.jp/comic/3580) | 7 |
| Jump Toon | Japanese | [Kaiju No. 8](https://jumptoon.com/series/JT00067/episodes/) | 30 |
| Dongman Manhua | Simplified Chinese | [The Greatest Estate Developer](https://www.dongmanmanhua.cn/BOY/shishijilingdishejishi/list?title_no=1922) | 10 |
| Tappytoon | English, French, German | [Solo Leveling](https://www.tappytoon.com/en/book/solo-leveling-official) | 4 |
| WebComics | English | [Solo Leveling](https://www.webcomicsapp.com/en/chapters/solo-leveling/6887312562661d31bc3c2952) | 201 |
| Tencent Comics | Simplified Chinese | [The Legend of the Northern Blade](https://ac.qq.com/Comic/comicInfo/id/648162) | 207 |
| MangaToon | English, Spanish | [Tales of Demons and Gods](https://mangatoon.mobi/en/tales-demons-gods?content_id=5) | 987 |
| LaLatoon | English | [Lout of Count’s Family](https://global.lalatoon.com/en/webtoon/episode/toon/6907) | 3 |

## Matching and verification

- The first seven publishers share Comici’s catalogue layout. Their manga series ids and episode ids
  are independent. The adapter reads only episode tiles from the named series. Rimacomi+ also scopes
  both paths to the same magazine. Links straight to a Comici episode lack a series id and are skipped.
- Omoi’s historic Azuki links keep the series slug. Only chapter cards carry a chapter id and title.
  Reader shortcuts and comment links can repeat the same chapter. Omoi answered an ordinary reader GET
  with 200 but answered HEAD with 404 on the two works checked.
- Manga Park’s list has an internal action such as `/chapter/7044`. Its reader uses
  `/title/151/7044`, matching the public Open Graph URL. The first path returned 404, the second 200.
  The site can split one printed chapter into several entries. Each part keeps its own link and title.
- Manga UP! Japan and Kadocomi title ids can be read from a first-episode link. Kadocomi’s older
  `KDCW_` addresses redirect to `KC_` addresses. The adapter checks the canonical work id before
  accepting an episode and ignores recommendations for other works.
- Niconico Manga exposes title links alongside repeated thumbnail links. Jump Toon’s episodes page
  lists more chapters than the series landing page. Dongman Manhua’s sequence can differ from its
  printed chapter number, so only the displayed title supplies a number.
- Tappytoon publishes its initial chapter list as JSON in the title page. The adapter checks the book
  slug and comic id, preserves the language and only offers published, freely accessible episodes.
  The French and German editions of The Legend of the Northern Blade each returned three such links.
- WebComics can redirect a title to a different genre. The chapter catalogue matches the work by
  its slug and 24-character id. Solo Leveling has a prologue at sequence 1 and Chapter 1 at sequence 2.
- Tencent Comics marks free and paid rows separately. Availability varies by region. MangaToon uses
  one numeric work id across languages. The adapter matches both the id and the requested language.
- LaLatoon’s free entries carry a literal reader path in their button markup. Only exact paths for
  the same title and episode number are accepted. Stub runs no publisher script to obtain these
  links and omits login actions, notices and paid entries.
- These catalogue pages did not advertise cross-origin reads. Stub uses its FKN transport for
  them. The public AniList query uses the browser directly.

The parser checks in `tests/unit/sources/publishers/providers.test.ts` use small HTML examples. A separate integration
check exercised all nineteen adapters with public HTML captures across 40 catalogue cases. The book
response was simulated, and a test callback verified the exact URL selected by Stub after
revalidation. The check did not sign in, buy chapters or verify rendering inside the publisher frames.

In a separate signed-out Chromium check, the built package looked up AniList manga 53390,
found 37 Omoi chapters and opened the selected *Attack on Titan* chapter in an FKN frame.

Other candidates need different support. In the signed-out samples, Comikey provided an empty
chapter template, Lezhin did not provide chapter links, and INKR’s title page linked to individual
commented chapters while its chapter catalogue had no matching links. Kuaikan’s catalogue did
not expose stable chapter anchors. None of those pages supplied a verified chapter list here.
