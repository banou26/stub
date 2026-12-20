import '../../components/dom'
import { expect, test } from 'vite-plus/test'

import { providers } from '../../../../src/sources/publishers/providers'

const site = (origin: string) => providers.find(provider => provider.origin === origin)!
const address = (origin: string, path: string) => new URL('https://' + site(origin).host + path)
const list = (origin: string, path: string, html: string) => {
  const provider = site(origin)
  const url = address(origin, path)
  expect(provider.series(url)).toBe(true)
  const page = provider.catalogue?.(url) ?? url
  expect(provider.series(page)).toBe(true)
  const rows = provider.parse(html, page)
  expect(rows.every(item => provider.chapter(new URL(item.url)))).toBe(true)
  return rows
}

const comici = [
  ['bigcomics', '/series/ed6abb572575e', '/episodes/2b6f5f32e6cbb'],
  ['championcross', '/series/54da5cc996b67', '/episodes/05bfd14552600'],
  ['younganimal', '/series/f68f676b354d4/', '/episodes/72580590ae53a'],
  ['youngchampion', '/series/17b22001a83f7/', '/episodes/2e366e3f2313f'],
  ['hanayume', '/series/63acd7ad766f6', '/episodes/98310df5b64a5'],
  ['takecomic', '/series/3f846451aff2d/new', '/episodes/7378d6775b9a3'],
  ['rimacomiplus', '/cookie/series/5c0218016964e?s=0', '/cookie/episodes/fec907e086b46'],
]

const tile = (href: string, title = '第１話', access = 'text mode-free') =>
  `<a class="series-eplist-item-link" href="${href}">
     <span class="series-eplist-item-h-text">${title}</span>
     <div class="series-eplist-item-meta-date">2026/5/6</div>
     <span class="series-eplist-item-access-${access}"></span>
   </a>`

test.each(comici)('%s matches only chapter tiles on the publisher and preserves the paid label', (origin, path, href) => {
  const paid = href.replace(/[a-f0-9]{13}$/, '0123456789abc')
  const html = tile(href) + tile(href) + tile(paid, '最終話', 'paid') + tile('/betsuma/episodes/0123456789abc')
    + tile('https://different.example' + href) + tile(href + '?ad=1') + tile('https://[') + tile(paid + '1')
  expect(list(origin, path, html)).toEqual([
    { title: '第１話', number: 1, url: address(origin, href).href, releaseDate: '2026-05-06', access: 'none' },
    { title: '最終話', url: address(origin, paid).href, releaseDate: '2026-05-06', access: 'paid' },
  ])
})

test('a canonical address for another work does not supply chapters, but a sorting suffix is harmless', () => {
  const canonical = (series: string) => `<link rel="canonical" href="https://bigcomics.jp/series/${series}/new">`
  const link = tile('/episodes/2b6f5f32e6cbb')
  expect(list('bigcomics', '/series/ed6abb572575e', canonical('ed6abb572575e') + link)).toHaveLength(1)
  expect(list('bigcomics', '/series/ed6abb572575e', canonical('ed6abb572575f') + link)).toEqual([])
  expect(list('bigcomics', '/series/ed6abb572575e', '<base href="https://bad.example">' + link)[0]!.url)
    .toBe('https://bigcomics.jp/episodes/2b6f5f32e6cbb')
})

test('Omoi reads chapter cards, their free or premium badges and ISO dates, excluding comments and other series', () => {
  const id = 'ffc78700-79ec-45d8-834f-82a3d8cc1384'
  const path = '/series/bird'
  const row = (uuid: string, title: string, badge: string, series = path) =>
    `<div class="m-chapter-row">
      <a class="a-card-link" data-ga-item-id="chapter-${uuid}" href="${series}/read/${uuid}"><span class="m-chapter-row__title-cluster">${title}</span></a>
      <span class="m-chapter-row__date"><time datetime="2021-06-29T05:00:00.000Z"></time></span>
      <span class="m-chapter-row__${badge}"></span>
    </div>`
  const next = id.replace(/^f/, 'a')
  const results = list('omoi', path, row(id, 'Chapter 1 &amp; you', 'free') + row(next, 'Chapter 2', 'premium-badge')
    + row(id, 'Extra', 'free', '/series/bird-of-prey') + row(id + '#comments', 'Comments', 'free') + row('x', 'Missing', 'free'))
  expect(results).toEqual([
    { title: 'Chapter 1 & you', url: 'https://www.omoi.com/series/bird/read/' + id, number: 1, access: 'none', releaseDate: '2021-06-29' },
    { title: 'Chapter 2', url: 'https://www.omoi.com/series/bird/read/' + next, number: 2, access: 'paid', releaseDate: '2021-06-29' },
  ])
  expect(site('omoi').aliases).toContain('www.azuki.co')
})

test('Manga Park combines both ids and leaves split chapters unnumbered', () => {
  const html = `<meta property="og:url" content="https://manga-park.com/title/151/7044"><ul>
     <li data-url="/chapter/7044" data-chapter-id="7044" data-chapter-name="1">
       <div class="free-badge"><img src="/assets/img/mangadetail_badge_free.svg"></div>
       <p class="chapterTitle">第1話 黒い剣士①</p><div class="date">2017/8/1</div>
     </li>
     <li data-url="/chapter/7045" data-chapter-id="7045"><p class="chapterTitle">第1話 黒い剣士②</p><div class="date">2026/2/31</div></li>
     <li data-url="/chapter/1" data-chapter-id="2"><p class="chapterTitle">Wrong target</p></li>
   </ul>`
  expect(list('mangapark', '/title/151', html)).toEqual([
    { title: '第1話 黒い剣士①', url: 'https://manga-park.com/title/151/7044', releaseDate: '2017-08-01', access: 'none' },
    { title: '第1話 黒い剣士②', url: 'https://manga-park.com/title/151/7045' },
  ])
  expect(list('mangapark', '/title/15', html)).toEqual([])
  expect(site('mangapark').chapter(address('mangapark', '/chapter/7044'))).toBe(false)
})

test('Manga UP! Japan omits the call to action and unrelated suggestions', () => {
  const html = `<a href="/titles/395/chapters/72664">Read now</a>
    <a class="w-full" href="https://www.manga-up.com/titles/395/chapters/72664"><div class="line-clamp-2">第1話（前編）- ①</div><span>560</span></a>
    <a class="w-full" href="/titles/3950/chapters/99"><div class="line-clamp-2">第2話</div></a>`
  expect(list('mangaupjp', '/titles/395', html)).toEqual([
    { url: 'https://www.manga-up.com/titles/395/chapters/72664', title: '第1話（前編）- ①' },
  ])
})

test('Kadocomi checks both parts of each work id and takes only the episode title', () => {
  const path = '/detail/KC_002450_S/episodes/KC_0024500000100012_E?co=true'
  const row = (href: string) => `<a href="${href}"><div lang="ja">第1話 私は星に届かない</div><div>試し読み</div></a>`
  const html = row(path) + row(path.replace('2450', '0192')) + row(path.replaceAll('2450', '0133'))
  expect(list('kadocomi', '/detail/KC_002450_S', html)).toEqual([
    { url: 'https://comic-walker.com' + path, title: '第1話 私は星に届かない', number: 1 },
  ])
})

test('Niconico uses the title link, not a thumbnail page count or a recommendation', () => {
  const html = `<div id="episode_list"><div class="episode" data-number="42">
    <a href="/watch/mg46709">26 ページ</a>
    <div class="description"><div class="title"><a href="/watch/mg46709">1撃目[一撃]</a></div></div>
    </div></div><a href="/watch/mg108">Different work</a>`
  expect(list('nicomanga', '/comic/3580', html)).toEqual([
    { url: 'https://manga.nicovideo.jp/watch/mg46709', title: '1撃目[一撃]', number: 1 },
  ])
})

test('Jump Toon uses the list page and does not invent chapters for parts', () => {
  const html = `<a href="/series/JT00067/episodes/20547/"><h3>第1話-1</h3></a>
    <a href="/series/JT00067/episodes/20548/"><h3>第1話-2</h3></a>
    <a href="/series/JT00068/episodes/20549/"><h3>第3話</h3></a>`
  const path = '/series/JT00067/?type=episodes'
  expect(site('jumptoon').catalogue?.(address('jumptoon', path)).href).toBe('https://jumptoon.com/series/JT00067/episodes/')
  expect(list('jumptoon', path, html)).toEqual([
    { url: 'https://jumptoon.com/series/JT00067/episodes/20547/', title: '第1話-1' },
    { url: 'https://jumptoon.com/series/JT00067/episodes/20548/', title: '第1話-2' },
  ])
})

test('Dongman Manhua requires the same work and uses the printed number instead of the site sequence', () => {
  const row = (params: string, slug = 'chapter') =>
    `<a data-sc-name="PC_detail-page_related-title-list-item" href="//www.dongmanmanhua.cn/BOY/shaonianyongbing/${slug}/viewer?${params}"><span class="subj"><span>第9话</span></span><span class="date">2026-3-28</span></a>`
  const query = 'title_no=1575&amp;episode_no=10'
  const slug = encodeURIComponent('第9话')
  const html = row(query, slug) + row('title_no=121&amp;episode_no=10') + row(query + '&amp;title_no=1')
  expect(list('dongman', '/BOY/shaonianyongbing/list?title_no=1575', html)).toEqual([
    { url: `https://www.dongmanmanhua.cn/BOY/shaonianyongbing/${slug}/viewer?title_no=1575&episode_no=10`,
      title: '第9话', number: 9, releaseDate: '2026-03-28' },
  ])
})

test('no provider accepts an arbitrary page, a foreign series, credentials, or an unsafe chapter scheme', () => {
  for (const provider of providers) {
    for (const url of [new URL('https://' + provider.host + '/'), new URL('https://other.test/series/ed6abb572575e'),
      new URL('https://user@' + provider.host + '/series/ed6abb572575e'), new URL('http://' + provider.host + '/episodes/2b6f5f32e6cbb')]) {
      expect(provider.series(url)).toBe(false)
      expect(provider.chapter(url)).toBe(false)
    }
  }
})

test('legacy Kadocomi URLs require a current work id on the publisher’s page', () => {
  const legacy = '/contents/detail/KDCW_AM05000042010000_68/'
  const canonical = '<link rel="canonical" href="https://comic-walker.com/detail/KC_003331_S">'
  const link = '<a href="/detail/KC_003331_S/episodes/KC_0033310000100011_E?co=true"><span lang="ja">第1話</span></a>'
  const unrelated = link.replaceAll('003331', '123456')
  expect(list('kadocomi', legacy, canonical + link + unrelated)).toHaveLength(1)
  expect(list('kadocomi', legacy, link)).toEqual([])
  expect(list('kadocomi', legacy, canonical.replace('comic-walker.com', 'other.example') + link)).toEqual([])
  expect(list('kadocomi', legacy, canonical + unrelated)).toEqual([])
})

test.each([
  ['mangaupjp', '/titles/520/chapters/103796', '/titles/520'],
  ['kadocomi', '/detail/KC_001571_S/episodes/KC_0015710000100011_E?episodeType=first', '/detail/KC_001571_S'],
  ['dongman', '/SUSPENSE/jia/list?title_no=1256&isChineseMainland=true&subGenreName=少年', '/SUSPENSE/jia/list?title_no=1256'],
])('%s reduces a known catalogue link to the title page before fetching it', (origin, link, page) => {
  const provider = site(origin)
  const url = address(origin, link)
  expect(provider.series(url)).toBe(true)
  const canonical = provider.catalogue!(url)
  expect(canonical.href).toBe(address(origin, page).href)
  expect(provider.series(canonical)).toBe(true)
})

test('Tappytoon uses only listed, free and currently accessible chapters belonging to the linked book', () => {
  const row = (id: number, extra = {}) => ({
    id, comicId: 187, title: 'Episode ' + id, isPublished: true, isFree: true, isAccessible: true,
    isContractExpired: false, isRestrictedToMe: false, willAccessibleAt: '2020-06-04T04:00:00Z', ...extra,
  })
  const chapters = {
    1: row(1), 2: row(2, { comicId: 999 }), 3: row(3, { isPublished: false }), 4: row(4, { isFree: false }),
    5: row(5, { isAccessible: false }), 6: row(6, { isContractExpired: true }), 7: row(7, { isRestrictedToMe: true }),
    8: row(8), 9: row(10), 10: row(10, { title: 'Episode 0' }),
  }
  const props = {
    initialProps: { pageProps: { comic: { id: 187, slug: 'solo-leveling-official' } } },
    initialState: {
      apis: { 'get-chapters-by-comic-id-187-asc': { response: { data: { result: [10, 1, 2, 3, 4, 5, 6, 7, 9, 1, -5] } } } },
      entities: { chapters },
    },
  }
  const script = (value: string) => `<script type="application/json" id="__NEXT_DATA__">${value}</script>`
  const html = script(JSON.stringify({ props }))
  const path = '/en/book/solo-leveling-official'
  expect(list('tappytoon', path, html)).toEqual([
    { url: 'https://www.tappytoon.com/en/chapters/10', title: 'Episode 0', number: 0, language: 'en', access: 'none', releaseDate: '2020-06-04' },
    { url: 'https://www.tappytoon.com/en/chapters/1', title: 'Episode 1', number: 1, language: 'en', access: 'none', releaseDate: '2020-06-04' },
  ])
  expect(list('tappytoon', '/en/book/another-work', html)).toEqual([])
  for (const [language, name] of [['fr', 'Épisode'], ['de', 'Kapitel']] as const) {
    const edition = list('tappytoon', '/' + language + '/comics/solo-leveling-official', html.replaceAll('Episode', name))
    expect(edition[0]).toMatchObject({ url: 'https://www.tappytoon.com/' + language + '/chapters/10', number: 0, language })
  }
  expect(list('tappytoon', path, script('not JSON'))).toEqual([])
  expect(list('tappytoon', path, script('{}'))).toEqual([])
})

test('WebComics uses the chapter catalogue, independent of genre, and matches both slug and id', () => {
  const path = '/comic/Solo-Leveling/6887312562661d31bc3c2952'
  const href = '/en/fantasy/solo-leveling/2/6887312562661d31bc3c2952'
  const card = (target: string) => `<a href="${target}"><span class="text-fg-regular truncate">Ch. 1</span><span class="truncate">2025-08-04 01:30</span></a>`
  const siteUrl = address('webcomics', path)
  expect(site('webcomics').catalogue!(siteUrl).pathname).toBe('/en/chapters/solo-leveling/6887312562661d31bc3c2952')
  expect(list('webcomics', path, card(href) + card(href.replace('6887', '1111')) + card(href.replace('solo-leveling', 'another')))).toEqual([
    { url: 'https://www.webcomicsapp.com' + href, title: 'Ch. 1', number: 1, releaseDate: '2025-08-04' },
  ])
})

test('Tencent Comics uses the visible chapter number and badge even when the internal sequence differs', () => {
  const row = (work: number, cid: number, title: string, access: string) =>
    `<span class="works-chapter-item"><a href="/ComicView/index/id/${work}/cid/${cid}">${title}</a><i class="ui-icon-${access}"></i></span>`
  const html = `<ol class="works-chapter-list"><li>${row(648162, 1, '序章', 'free')}${row(648162, 75666, '202.终章', 'pay')}${row(3, 7, 'Other', 'free')}</li></ol>`
  expect(list('tencentcomics', '/Comic/comicInfo/id/648162', html)).toEqual([
    { url: 'https://ac.qq.com/ComicView/index/id/648162/cid/1', title: '序章', access: 'none' },
    { url: 'https://ac.qq.com/ComicView/index/id/648162/cid/75666', title: '202.终章', number: 202, access: 'paid' },
  ])
})

test('MangaToon matches a renamed catalogue by content id and de-duplicates its repeated episode list', () => {
  const page = '<link rel="canonical" href="https://mangatoon.mobi/en/tales-demons-gods?content_id=5">'
  const item = '<a class="episode-item-new" href="/en/watch/5/2921"><div class="episode-title-new episode-number">1</div><div class="episode-title-new">Episode 1</div><span class="open-date">2018-09-28</span></a>'
  const html = page + item + item + item.replace('/5/', '/51/')
  expect(list('mangatoon', '/en/detail/5', html)).toEqual([
    { url: 'https://mangatoon.mobi/en/watch/5/2921', title: 'Episode 1', number: 1, language: 'en', releaseDate: '2018-09-28' },
  ])
  expect(list('mangatoon', '/en/detail/6', html)).toEqual([])
  const spanish = item.replace('/en/', '/es/').replace('Episode', 'Capítulo')
  expect(list('mangatoon', '/es/historias-de-dioses-y-demonios?content_id=5', item + spanish))
    .toEqual([{ url: 'https://mangatoon.mobi/es/watch/5/2921', title: 'Capítulo 1', number: 1, language: 'es', releaseDate: '2018-09-28' }])
})

test('LaLatoon only accepts the explicit free episode path and never runs the click handler', () => {
  const string = "Webtoon.chkec(this);location.href='/en/webtoon/detail/code/181903/ep/1/toon/6907'"
  const row = (handler: string, badge = 'price-free') =>
    `<li class="ep__list__con"><a href="javascript:;" onclick="${handler}"><div class="ep__turning"> 1 </div><span class="${badge}"></span></a></li>`
  const path = '/en/webtoon/episode/toon/6907'
  expect(list('lalatoon', path, row(string))).toEqual([
    { url: 'https://global.lalatoon.com/en/webtoon/detail/code/181903/ep/1/toon/6907', title: '1', number: 1, access: 'none' },
  ])
  expect(list('lalatoon', path, row(string + ';more()') + row(string, 'paid') + row(string.replace('/1/', '/2/'))
    + row(string.replace('6907', '6908')) + row('Webtoon.chkec(this);Base.popup()'))).toEqual([])
})
