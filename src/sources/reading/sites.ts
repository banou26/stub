/**
 * The reading platforms a book's units are listed from, one row per site.
 *
 * THE ONE TABLE everything about a reading site is derived from, the engine's origins included. Data only and no
 * imports, so the engine, the sources and the build checks can all read it.
 *
 * - `origin` is the token a site's uris carry, one per site, so a viewer knows Shonen Jump+ rather than the viewer
 *   it shares with ten other publishers.
 * - `host` is the host stub asks, the one `fkn.network` names.
 * - `linkHosts` are the hosts AniList's links to the site are on, where they are not `host` alone (WEBTOON's `www`).
 * - `types` are the AniList formats a link to the site counts for.
 * - `idPattern` reads the site's id out of a link's path and query, as its first group.
 */
export type ReadingSite = {
  origin: string
  name: string
  host: string
  linkHosts?: readonly string[]
  family: 'webtoon' | 'gigaviewer'
  types: readonly string[]
  idPattern: RegExp
}

const COMICS = ['MANGA', 'ONE_SHOT']

// The shared reader finds a series from one of its episode pages, so a `/volume/` or `detail.php` link names none.
const GIGAVIEWER_EPISODE = /^\/episode\/(\d+)/

export const READING_SITES: readonly ReadingSite[] = [
  { origin: 'webtoon', name: 'WEBTOON', host: 'm.webtoons.com', linkHosts: ['www.webtoons.com', 'm.webtoons.com'], family: 'webtoon', types: COMICS, idPattern: /[?&]title_no=(\d+)/ },
  { origin: 'jumpplus', name: 'Shonen Jump+', host: 'shonenjumpplus.com', family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'comicdays', name: 'Comic Days', host: 'comic-days.com', family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'sundaywebry', name: 'Sunday Webry', host: 'www.sunday-webry.com', family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'tonarinoyj', name: 'Tonari no Young Jump', host: 'tonarinoyj.jp', family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'comicaction', name: 'Comic Action', host: 'comic-action.com', family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'kuragebunch', name: 'Kurage Bunch', host: 'kuragebunch.com', family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'comiczenon', name: 'Comic Zenon', host: 'comic-zenon.com', family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'magcomi', name: 'MAGCOMI', host: 'magcomi.com', family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'comictrail', name: 'Comic Trail', host: 'comic-trail.com', family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'feelweb', name: 'FEEL web', host: 'feelweb.jp', family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'ichicomi', name: 'Ichijin Plus', host: 'ichicomi.com', family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
]
