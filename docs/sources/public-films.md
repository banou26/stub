# Public films

Wikimedia Commons and the National Film Board of Canada appear as separate video sources.
A film gets a row only when its source confirms a matching edition. Nothing is installed on the provider.

## How a film matches

The app includes [an index of numeric identifiers](../../src/sources/streaming/public-films.json) from
[Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing). The December 20, 2026 snapshot contains
3,089 Commons and 1,605 NFB **candidates**. Permissions, territorial availability, removed titles,
changed metadata and missing renditions can reduce those numbers.

Each row carries the IMDb title ID, TMDB movie ID (0 if missing), Wikidata item number and provider
flags (1 for Commons, 2 for NFB). Stub's `imdb:` and `omdb:` use the same title ID. Only
`tmdb:movie-<id>` names a film. A bare TMDB ID may name an unrelated series. A movie resolved by JustWatch can supply its IMDb film identifier.
Conflicting film identifiers are skipped.

Refresh the index with `node scripts/public-films.mjs` from the repository root. The script runs two
public Wikidata queries, filters by film classes, drops ambiguous identifiers, sorts by IMDb ID and
refuses to replace the index on markedly incomplete responses. Review the changes and run
`npm run type-check` and `npm run test:unit -- tests/unit/sources/streaming` before shipping a refresh.

## What the viewer contacts

The index is local. Only after a match, the browser asks `www.wikidata.org` for the corresponding
provider statements. It prefers English or French where available and checks up to three candidates.
The mounted player resolves the selected edition again by its ID. It ignores addresses supplied by
a caller. A removed edition cannot silently become a different film or language.

- **Wikimedia Commons.** [P10](https://www.wikidata.org/wiki/Property:P10) includes trailers.
  Stub requires the explicit [full video](https://www.wikidata.org/wiki/Q89347362) qualifier,
  then asks `commons.wikimedia.org` for matching file metadata. It checks the published license,
  excludes marked restrictions and requires a creator for CC BY and CC BY-SA. The player credits
  the work and links to the Commons file page. Playback uses the highest available progressive WebM
  up to 1080 pixels high, streamed from `upload.wikimedia.org`. These three Wikimedia hosts support
  direct requests. Public-domain status can depend on the viewer's jurisdiction.
- **National Film Board of Canada.** [P4606](https://www.wikidata.org/wiki/Property:P4606)
  identifies NFB and ONF pages. Stub reads the matching public page on `www.nfb.ca` or
  `www.onf.ca` through FKN. It requires a full-film watch button, an available title and an exact
  embedded player URL from the provider's Movie and VideoObject metadata. Playback opens that
  provider's own player. The provider controls availability and access.

## Live checks

On December 20, 2026, four examples for a signed-out lookup on Stub were:

| Film | Stub address | Result |
| --- | --- | --- |
| Big Buck Bunny | `/title/ag:(omdb:tt1254207,tmdb:movie-10378)` | Commons 1080p, CC BY 3.0 |
| Nosferatu (1922) | `/title/ag:(omdb:tt0013442,tmdb:movie-653)` | Commons 1080p, public domain |
| Night of the Living Dead (1968) | `/title/ag:(omdb:tt0063350,tmdb:movie-10331)` | Commons full film, separate trailer excluded |
| Neighbours (1952) | `/title/ag:(omdb:tt0044958,tmdb:movie-51406)` | NFB Neighbours and ONF Voisins |

The checks read public metadata and requested bytes 0 through 11 of the Commons editions above,
Sintel and Kansas City Confidential. All five responses were HTTP 206 with open CORS. The NFB and
ONF player pages for Neighbours and the NFB page for Never a Backward Step answered HTTP 200.
An unavailable NFB page for Pompeii returned 410 and supplied no release. These checks establish
matching and delivery of the stated resources, not complete playback in every browser or territory.

A separate signed-out Chromium check played *Big Buck Bunny* through the built player at 1920 by
1080. It confirmed the picture was visible with the controls open, read the credit, paused and
sought to 12 seconds and back to 2. The NFB check played *Neighbours* through FKN at 960 by 720.
On the NFB and ONF film embeds, the viewer starts playback on the provider's own page.
If the playing video exposes no subtitle or caption tracks and the viewer allows the handoff,
Stub shows its controls. Declining keeps the provider's toolbar, as do films with captions.
The NFB check confirmed that Stub could pause the video and seek to 19 seconds.
