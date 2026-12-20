import type { Entry, ReaderSite } from './types'

type Site = Pick<ReaderSite, 'origin' | 'name' | 'host' | 'aliases' | 'catalogue'> & {
  language?: string
  series: RegExp
  chapter: RegExp
  rows: string
  title: string
  date?: string
  access?: (row: Element) => Entry['access']
  href?: (row: Element, series: URL) => string | undefined
  belongs?: (chapter: URL, series: URL) => boolean
  canonical?: (url: URL) => string
  movedFrom?: RegExp
  movedTo?: RegExp
  edition?: (url: URL) => string
}

const dayOf = (text?: string) => {
  const parts = text?.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ]\d{2}:\d{2}|$)/)
  if (!parts) return
  const day = `${parts[1]}-${parts[2]!.padStart(2, '0')}-${parts[3]!.padStart(2, '0')}`
  const at = new Date(day)
  if (Number.isFinite(at.getTime()) && at.toISOString().slice(0, 10) === day) return day
}

// Publisher sequence numbers need not match the book. Manga Park splits a chapter across several rows.
// Keep parts and bonuses separate rather than joining them all to one chapter.
const chapterNumber = (title: string) => {
  if (/[①-⑳㉑-㊿]|前編|中編|後編|分割|\bpart\s*\d/i.test(title)) return
  const label = title.normalize('NFKC').replace(/^【免费】\s*/, '')
  const value = /^(?:第\s*)?(\d+(?:\.\d+)?)\s*(?:話|话|撃目)(?!\s*[-(])/u.exec(label)?.[1]
    ?? /^(?:(?:chapter|episode|épisode|kapitel|capítulo|ch\.)\s+|karte\.)(\d+(?:\.\d+)?)(?=\s|$)/i.exec(label)?.[1]
    ?? /^(\d+)(?:$|\.(?=\p{Script=Han}))/u.exec(label)?.[1]
  if (value && Number(value) < 1_000_000) return Number(value)
}

const path = (url: URL) => url.pathname.replace(/\/$/, '')

const allowed = (host: string, url: URL, pattern: RegExp) =>
  url.origin === 'https://' + host && !url.username && !url.password && !url.hash &&
  pattern.test(url.pathname + url.search)

const publisher = (site: Site): ReaderSite => {
  const series = (url: URL) => allowed(site.host, url, site.series) || (!!site.movedFrom && allowed(site.host, url, site.movedFrom))
  const chapter = (url: URL) => allowed(site.host, url, site.chapter)

  return {
    origin: site.origin, name: site.name, host: site.host, language: site.language ?? 'ja',
    aliases: site.aliases, catalogue: site.catalogue, series, chapter,
    parse(html, url) {
      if (!series(url)) return []
      // Template contents stay inert. No images, embedded frames or scripts from the catalogue load here.
      const template = document.createElement('template')
      template.innerHTML = html
      const root = template.content
      const identity = site.canonical ?? path
      const declared = root.querySelector('link[rel="canonical"]')?.getAttribute('href')
        ?? root.querySelector('meta[property="og:url"]')?.getAttribute('content')
      if (declared && !URL.canParse(declared, url)) return []
      const canonical = declared && new URL(declared, url)
      let work = url
      if (site.movedFrom?.test(url.pathname)) {
        // A legacy Kadocomi id redirects to a new, unrelated id. A title suggestion on that page can name a third.
        if (!canonical || !site.movedTo || !allowed(site.host, canonical, site.movedTo)) return []
        work = canonical
      } else if (canonical && (canonical.host !== site.host || identity(canonical) !== identity(url))) return []

      const found = new Map<string, Entry>()
      for (const row of root.querySelectorAll(site.rows)) {
        const href = site.href ? site.href(row, work) : row.getAttribute('href')
        if (!href || !URL.canParse(href, work)) continue
        const target = new URL(href, work)
        if (!chapter(target) || found.has(target.href) || (site.belongs && !site.belongs(target, work))) continue
        const title = (site.title ? row.querySelector(site.title) : row)?.textContent?.replace(/\s+/g, ' ').trim()
        if (!title) continue
        const date = site.date ? row.querySelector(site.date) : null
        const releaseDate = dayOf(date?.getAttribute('datetime') ?? date?.textContent ?? undefined)
        const number = chapterNumber(title)
        const access = site.access?.(row)
        found.set(target.href, {
          url: target.href, title,
          ...(site.edition ? { language: site.edition(work) } : {}),
          ...(number !== undefined ? { number } : {}),
          ...(releaseDate ? { releaseDate } : {}),
          ...(access ? { access } : {}),
        })
      }
      return [...found.values()]
    },
  }
}

const comici = (origin: string, name: string, host: string): ReaderSite => {
  const magazines = host === 'rimacomiplus.jp'
  return publisher({
    origin, name, host,
    series: magazines ? /^\/(?:betsuma|cookie)\/series\/[a-f0-9]{13}\/?(?:\?s=0)?$/ : /^\/series\/[a-f0-9]{13}(?:\/new)?\/?$/,
    chapter: magazines ? /^\/(?:betsuma|cookie)\/episodes\/[a-f0-9]{13}$/ : /^\/episodes\/[a-f0-9]{13}$/,
    canonical: url => path(url).replace(/\/new$/, ''),
    catalogue: url => new URL(path(url), url),
    belongs: (chapter, series) => !magazines || chapter.pathname.split('/')[1] === series.pathname.split('/')[1],
    rows: 'a.series-eplist-item-link[href]',
    title: '.series-eplist-item-h-text',
    date: '.series-eplist-item-meta-date',
    access: row => row.querySelector('.series-eplist-item-access-text.mode-free') ? 'none'
      : row.querySelector('.series-eplist-item-access-paid') ? 'paid' : undefined,
  })
}

const titlePage = (url: URL) => new URL(url.pathname.split('/').slice(0, 3).join('/'), url)
const underSeries = (chapter: URL, series: URL) => chapter.pathname.startsWith(path(series) + '/')
const jumpPath = (url: URL) => path(url).replace(/\/episodes$/, '')
const kadocomiLegacy = /^\/contents\/detail\/KDCW_[A-Z]{2}\d{14}_68\/?$/
const mangaToonId = (url: URL) => url.searchParams.get('content_id') ?? path(url).split('/').at(-1)!

// Tappytoon publishes the ordered chapter ids separately from the chapters themselves. Only take
// public, free chapters from the requested comic. Other entities can belong to recommendations.
const tappytoon: ReaderSite = {
  origin: 'tappytoon', name: 'Tappytoon', host: 'www.tappytoon.com', language: 'en',
  series: url => allowed('www.tappytoon.com', url, /^\/(?:en|fr|de)\/(?:book|comics)\/[a-z0-9-]+\/?$/),
  catalogue: url => new URL(path(url).replace('/comics/', '/book/'), url),
  chapter: url => allowed('www.tappytoon.com', url, /^\/(?:en|fr|de)\/chapters\/[1-9]\d*$/),
  parse(html, url) {
    if (!tappytoon.series(url)) return []
    const template = document.createElement('template')
    template.innerHTML = html
    const data = template.content.querySelector('script#__NEXT_DATA__[type="application/json"]')?.textContent
    if (!data) return []
    try {
      const { initialProps, initialState } = JSON.parse(data).props
      const book = initialProps.pageProps.comic
      if (!Number.isSafeInteger(book.id) || book.id < 1 || book.slug !== path(url).split('/').at(-1)) return []
      const language = url.pathname.split('/')[1]
      const ids = initialState.apis['get-chapters-by-comic-id-' + book.id + '-asc'].response.data.result
      if (!Array.isArray(ids)) return []
      const result: Entry[] = []
      for (const id of new Set(ids)) {
        if (!Number.isSafeInteger(id) || id < 1) continue
        const item = initialState.entities.chapters[id]
        if (item?.id !== id || item.comicId !== book.id || item.isPublished !== true || item.isAccessible !== true ||
            item.isFree !== true || item.isContractExpired !== false || item.isRestrictedToMe !== false) continue
        const title = typeof item.title === 'string' && item.title.trim()
        if (!title) continue
        result.push({
          title, number: chapterNumber(title), url: new URL('/' + language + '/chapters/' + id, url).href, access: 'none', language,
          releaseDate: typeof item.willAccessibleAt === 'string' ? dayOf(item.willAccessibleAt) : undefined,
        })
      }
      return result
    } catch {
      return []
    }
  },
}

/** Official publisher catalogues. Only links from the series page are returned, never the chapter artwork. */
export const providers: ReaderSite[] = [
  comici('bigcomics', 'Big Comics', 'bigcomics.jp'),
  comici('championcross', 'Champion Cross', 'championcross.jp'),
  comici('younganimal', 'Young Animal', 'younganimal.com'),
  comici('youngchampion', 'Young Champion Web', 'youngchampion.jp'),
  comici('hanayume', 'Hana to Yume+', 'hanayume.com'),
  comici('takecomic', 'Takecomic', 'takecomic.jp'),
  comici('rimacomiplus', 'Rimacomi+', 'rimacomiplus.jp'),
  publisher({
    origin: 'omoi', name: 'Omoi', host: 'www.omoi.com', aliases: ['www.azuki.co'], language: 'en',
    series: /^\/series\/[a-z0-9-]+\/?$/,
    chapter: /^\/series\/[a-z0-9-]+\/read\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,
    belongs: underSeries,
    rows: '.m-chapter-row',
    href: row => row.querySelector('a.a-card-link[data-ga-item-id^="chapter-"]')?.getAttribute('href') ?? undefined,
    title: '.m-chapter-row__title-cluster',
    date: '.m-chapter-row__date time',
    access: row => row.querySelector('.m-chapter-row__free') ? 'none'
      : row.querySelector('.m-chapter-row__premium-badge') ? 'paid' : undefined,
  }),
  publisher({
    origin: 'mangapark', name: 'Manga Park', host: 'manga-park.com',
    series: /^\/title\/[1-9]\d*\/?$/,
    chapter: /^\/title\/[1-9]\d*\/[1-9]\d*$/,
    canonical: url => path(url).split('/').slice(0, 3).join('/'),
    rows: 'li[data-chapter-id][data-url]',
    // The list uses /chapter/id as an internal action. Its navigable reader URL also needs the title id.
    href: (row, series) => {
      const id = row.getAttribute('data-chapter-id')
      if (id && /^[1-9]\d*$/.test(id) && row.getAttribute('data-url') === '/chapter/' + id) return path(series) + '/' + id
    },
    title: '.chapterTitle',
    date: '.date',
    access: row => row.querySelector('.free-badge img[src$="/mangadetail_badge_free.svg"]') ? 'none' : undefined,
  }),
  publisher({
    origin: 'mangaupjp', name: 'Manga UP! Japan', host: 'www.manga-up.com',
    series: /^\/titles\/[1-9]\d*(?:\/chapters\/[1-9]\d*)?\/?$/,
    catalogue: titlePage,
    chapter: /^\/titles\/[1-9]\d*\/chapters\/[1-9]\d*$/,
    belongs: underSeries,
    rows: 'a.w-full[href*="/chapters/"]',
    title: '.line-clamp-2',
  }),
  publisher({
    origin: 'kadocomi', name: 'Kadocomi', host: 'comic-walker.com',
    series: /^\/detail\/KC_(\d{6})_S(?:\/episodes\/KC_\1\d{10}_E(?:\?episodeType=first)?)?\/?$/,
    movedFrom: kadocomiLegacy,
    movedTo: /^\/detail\/KC_\d{6}_S$/,
    catalogue: url => kadocomiLegacy.test(url.pathname) ? new URL(path(url), url) : titlePage(url),
    chapter: /^\/detail\/KC_(\d{6})_S\/episodes\/KC_\1\d{10}_E(?:\?co=true)?$/,
    belongs: underSeries,
    rows: 'a[href*="/episodes/"]',
    title: '[lang="ja"]',
    date: 'time',
  }),
  publisher({
    origin: 'nicomanga', name: 'Niconico Manga', host: 'manga.nicovideo.jp',
    series: /^\/comic\/[1-9]\d*\/?(?:\?track=[a-z0-9_]+)?$/,
    catalogue: url => new URL(path(url), url),
    chapter: /^\/watch\/mg[1-9]\d*$/,
    rows: '#episode_list .episode[data-number] .description .title a[href]',
    title: '',
  }),
  publisher({
    origin: 'jumptoon', name: 'Jump Toon', host: 'jumptoon.com',
    series: /^\/series\/JT\d{5}(?:\/episodes)?\/?(?:\?type=episodes)?$/,
    catalogue: url => new URL(jumpPath(url) + '/episodes/', url),
    canonical: jumpPath,
    chapter: /^\/series\/JT\d{5}\/episodes\/[1-9]\d*\/$/,
    belongs: (chapter, series) => chapter.pathname.startsWith(jumpPath(series) + '/episodes/'),
    rows: 'a[href*="/episodes/"]',
    title: 'h3',
  }),
  publisher({
    origin: 'dongman', name: 'Dongman Manhua', host: 'www.dongmanmanhua.cn', language: 'zh-Hans',
    series: /^\/[A-Z]+\/[a-z0-9-]+\/list\?title_no=[1-9]\d*(?:&(?:isChineseMainland|subGenreName|subGenre|updateDay|readerGender|isEpisodeUpdateDay)=[^&]*)*$/,
    catalogue: url => new URL(url.pathname + '?title_no=' + url.searchParams.get('title_no'), url),
    chapter: /^\/[A-Z]+\/[a-z0-9-]+\/(?:[a-zA-Z0-9._~-]|%[\da-fA-F]{2})+\/viewer\?title_no=[1-9]\d*&episode_no=[1-9]\d*$/,
    canonical: url => path(url) + '?' + url.searchParams.get('title_no'),
    belongs: (chapter, series) => chapter.pathname.startsWith(path(series).slice(0, -4))
      && chapter.searchParams.get('title_no') === series.searchParams.get('title_no'),
    rows: 'a[data-sc-name$="list-item"][href*="/viewer?"]',
    title: '.subj',
    date: '.date',
  }),
  tappytoon,
  publisher({
    origin: 'webcomics', name: 'WebComics', host: 'www.webcomicsapp.com', aliases: ['webcomicsapp.com'], language: 'en',
    series: /^\/(?:comic|en\/[a-z-]+)\/[a-zA-Z0-9-]+\/[a-f0-9]{24}\/?$/,
    catalogue: url => new URL('/en/chapters/' + path(url).split('/').slice(-2).join('/').toLowerCase(), url),
    chapter: /^\/en\/[a-z-]+\/[a-z0-9-]+\/[1-9]\d*\/[a-f0-9]{24}$/,
    belongs: (chapter, series) => {
      const [, , , slug, , id] = chapter.pathname.split('/')
      return series.pathname === '/en/chapters/' + slug + '/' + id
    },
    rows: 'a[href^="/en/"]',
    title: 'span.text-fg-regular',
    date: 'span.truncate:not(.text-fg-regular)',
  }),
  publisher({
    origin: 'tencentcomics', name: 'Tencent Comics', host: 'ac.qq.com', language: 'zh-Hans',
    series: /^\/Comic\/[cC]omicInfo\/id\/[1-9]\d*\/?$/,
    catalogue: url => new URL(path(url).replace('/ComicInfo/', '/comicInfo/'), url),
    chapter: /^\/ComicView\/index\/id\/[1-9]\d*\/cid\/[1-9]\d*$/,
    belongs: (chapter, series) => chapter.pathname.split('/')[4] === path(series).split('/')[4],
    rows: '.works-chapter-list .works-chapter-item',
    href: row => row.querySelector('a[href]')?.getAttribute('href') ?? undefined,
    title: 'a',
    access: row => row.querySelector('.ui-icon-free') ? 'none' : row.querySelector('.ui-icon-pay') ? 'paid' : undefined,
  }),
  publisher({
    origin: 'mangatoon', name: 'MangaToon', host: 'mangatoon.mobi', language: 'en',
    series: /^\/(?:en|es)\/(?:detail\/[1-9]\d*|[a-z0-9-]+\?content_id=[1-9]\d*)$/,
    canonical: url => url.pathname.split('/')[1] + '/' + mangaToonId(url),
    edition: url => url.pathname.split('/')[1]!,
    chapter: /^\/(?:en|es)\/watch\/[1-9]\d*\/[1-9]\d*$/,
    belongs: (chapter, series) => chapter.pathname.startsWith('/' + series.pathname.split('/')[1] + '/watch/' + mangaToonId(series) + '/'),
    rows: 'a.episode-item-new[href]',
    title: '.episode-title-new:not(.episode-number)',
    date: '.open-date',
  }),
  publisher({
    origin: 'lalatoon', name: 'LaLatoon', host: 'global.lalatoon.com', aliases: ['www.lalatoon.com'], language: 'en',
    series: /^\/en\/webtoon\/episode\/toon\/[1-9]\d*$/,
    chapter: /^\/en\/webtoon\/detail\/code\/[1-9]\d*\/ep\/[1-9]\d*\/toon\/[1-9]\d*$/,
    rows: 'li.ep__list__con a[onclick]',
    // Read only the site's literal free-episode destination. No handler is evaluated.
    href: (row, series) => {
      if (!row.querySelector('.price-free')) return
      const match = /^Webtoon\.chkec\(this\);location\.href='(\/en\/webtoon\/detail\/code\/\d+\/ep\/(\d+)\/toon\/(\d+))'$/.exec(row.getAttribute('onclick') ?? '')
      if (match && match[2] === row.querySelector('.ep__turning')?.textContent?.trim() && match[3] === series.pathname.split('/').at(-1)) return match[1]
    },
    title: '.ep__turning',
    access: () => 'none',
  }),
]
