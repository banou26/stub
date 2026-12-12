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
 * - `icon` is AniList's icon for its links to the site, on a host stub already reaches, so drawing it asks the site
 *   nothing. AniList has none for four of them (its link sites, read 2026-12-10).
 * - `reads` is the form stub's own reader shows the site's chapters in, `strip` for one long strip of pictures. A site
 *   without it is read on its own pages.
 */
export type ReadingSite = {
  origin: string
  name: string
  host: string
  linkHosts?: readonly string[]
  icon?: string
  family: 'webtoon' | 'tapas' | 'naver' | 'gigaviewer'
  reads?: 'strip'
  types: readonly string[]
  idPattern: RegExp
}

const COMICS = ['MANGA', 'ONE_SHOT']
const ICONS = 'https://s4.anilist.co/file/anilistcdn/link/icon'

// Tapas names a series by its slug (`/series/solo-leveling-comic/info`), letters, digits and dashes in every one read
// (2026-12-11). A slug holding anything else names none, an `_` included, which an id writes for each `-`.
const TAPAS_SERIES = /^\/series\/([a-z\d-]+)(?:[/?]|$)/i

// AniList links a Naver Webtoon work by its list page, `/webtoon/list.nhn?titleId=747269` (2026-12-11). Only a list
// under `/webtoon/` names one, so an amateur work's (`/challenge/`, `/bestChallenge/`), never read, names none.
const NAVER_TITLE = /^\/webtoon\/list(?:\.nhn)?\?(?:.*&)?titleId=(\d+)(?:&|$)/

// The shared reader finds a series from one of its episode pages, so a `/volume/` or `detail.php` link names none.
const GIGAVIEWER_EPISODE = /^\/episode\/(\d+)/

export const READING_SITES: readonly ReadingSite[] = [
  { origin: 'webtoon', name: 'WEBTOON', host: 'm.webtoons.com', linkHosts: ['www.webtoons.com', 'm.webtoons.com'], icon: `${ICONS}/43-f1oFn5e8vxCy.png`, family: 'webtoon', reads: 'strip', types: COMICS, idPattern: /[?&]title_no=(\d+)/ },
  { origin: 'tapas', name: 'Tapas', host: 'tapas.io', icon: `${ICONS}/75-RqhaL2l9Eya2.png`, family: 'tapas', reads: 'strip', types: COMICS, idPattern: TAPAS_SERIES },
  { origin: 'naver', name: 'Naver Webtoon', host: 'comic.naver.com', linkHosts: ['comic.naver.com', 'm.comic.naver.com'], icon: `${ICONS}/54-FPynaUEnWNJx.png`, family: 'naver', reads: 'strip', types: COMICS, idPattern: NAVER_TITLE },
  { origin: 'jumpplus', name: 'Shonen Jump+', host: 'shonenjumpplus.com', icon: `${ICONS}/71-gLQoSWwO6bsG.png`, family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'comicdays', name: 'Comic Days', host: 'comic-days.com', icon: `${ICONS}/89-rNfLQ69KiESo.png`, family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'sundaywebry', name: 'Sunday Webry', host: 'www.sunday-webry.com', icon: `${ICONS}/83-RQF7TyS4WJbb.png`, family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'tonarinoyj', name: 'Tonari no Young Jump', host: 'tonarinoyj.jp', family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'comicaction', name: 'Comic Action', host: 'comic-action.com', icon: `${ICONS}/111-x32AVBGXVBe8.png`, family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'kuragebunch', name: 'Kurage Bunch', host: 'kuragebunch.com', family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'comiczenon', name: 'Comic Zenon', host: 'comic-zenon.com', icon: `${ICONS}/90-jWBOrKe3pcOx.png`, family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'magcomi', name: 'MAGCOMI', host: 'magcomi.com', family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'comictrail', name: 'Comic Trail', host: 'comic-trail.com', family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'feelweb', name: 'FEEL web', host: 'feelweb.jp', icon: `${ICONS}/258-lQVlDenSGLVM.png`, family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
  { origin: 'ichicomi', name: 'Ichijin Plus', host: 'ichicomi.com', icon: `${ICONS}/256-wV4ynsGzpELb.png`, family: 'gigaviewer', types: COMICS, idPattern: GIGAVIEWER_EPISODE },
]
