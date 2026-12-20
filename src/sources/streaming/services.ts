/** A service and the title-specific web paths its public JustWatch offers use. */
export type Service = {
  code: string
  name: string
  host: string
  film?: RegExp
  episode?: RegExp
  account?: boolean
}

const channel4 = /^\/programmes\/[\w-]+\/on-demand\/[\d-]+$/
const roku = /^\/details\/[0-9a-f]{32}\/[\w-]+$/
const slug = '[a-zA-Z0-9_%.-]+'
const programme = new RegExp('^/watch/' + slug + '/[a-zA-Z0-9]+$')
const programmeEpisode = new RegExp('^/watch/' + slug + '/[a-z0-9]+/[a-z0-9]+$')

/** Only service-owned sites with a measured movie or episode destination. Series landing pages are excluded. */
export const services: Service[] = [
  { code: 'plx', name: 'Plex', host: 'watch.plex.tv', film: /^\/movie\/[\w-]+$/, episode: /^\/show\/[\w-]+\/season\/(?<season>\d+)\/episode\/(?<number>\d+)$/ },
  { code: 'ptv', name: 'Pluto TV', host: 'pluto.tv', film: /^\/on-demand\/movies\/[\w-]+$/, episode: /^\/on-demand\/series\/[\w-]+\/season\/(?<season>\d+)\/episode\/[\w-]+$/ },
  { code: 'tbv', name: 'Tubi', host: 'tubitv.com', film: /^\/movies\/\d+(?:\/[\w-]+)?$/, episode: /^\/tv-shows\/\d+(?:\/[\w-]+)?$/ },
  { code: 'rkc', name: 'The Roku Channel', host: 'app.roku.com', film: roku, episode: roku },
  { code: 'xum', name: 'Xumo Play', host: 'play.xumo.com', film: /^\/free-movies\/[\w-]+\/XM[A-Z0-9]+$/ },
  { code: 'faw', name: 'Fawesome', host: 'fawesome.tv', film: /^\/movies\/\d+\/[\w-]+$/, episode: /^\/tv-shows\/\d+\/s(?<season>\d+)-e(?<number>\d+)-[\w-]+$/ },
  { code: 'fuj', name: 'FOD', host: 'fod.fujitv.co.jp', episode: /^\/title\/([a-z0-9]{4})\/\1[0-9]{6}\/$/ },
  { code: 'tog', name: 'TOGGO', host: 'www.toggo.de', episode: /^\/[\w-]+-pty\d+\/folge\/[\w-]+-vep\d+$/ },
  { code: 'lin', name: 'LINE TV', host: 'www.linetv.tw', episode: /^\/drama\/\d+\/eps\/(?<number>\d+)$/ },
  { code: 'vdo', name: 'Vidio', host: 'www.vidio.com', episode: /^\/watch\/\d+-ep(?:isode)?-(?<number>\d+)(?:-[\w-]+)?$/ },
  { code: 'rtc', name: 'RetroCrush', host: 'www.retrocrush.tv', episode: /^\/watch\/DMR\d{8}\/[\w-]+$/ },
  { code: 'tgl', name: 'ToonGoggles', host: 'www.toongoggles.com', episode: /^\/shows\/[\w-]+\/season\/(?<season>\d+)\/episode\/(?<number>\d+)$/ },
  { code: 'tf1', name: 'TF1+', host: 'www.tf1.fr', episode: /^\/(?:tf1|tfx)\/[\w-]+\/videos\/[\w-]+-\d+\.html$/, account: true },
  { code: 'fmz', name: 'Filmzie', host: 'filmzie.com', film: /^\/content\/[\w-]+$/ },
  { code: 'hop', name: 'Hoopla', host: 'www.hoopladigital.com', film: /^\/title\/\d+$/, account: true },
  { code: 'knp', name: 'Kanopy', host: 'www.kanopy.com', film: /^\/product\/justwatch-\d+$/, account: true },
  { code: 'byu', name: 'BYUtv', host: 'www.byutv.org', episode: /^\/[a-f\d-]{36}\/[\w%,-]+$/ },
  { code: 'teq', name: 'Télé-Québec', host: 'telequebec.tv', film: /^\/contenu\/[\w-]+$/ },
  { code: 'itv', name: 'ITVX', host: 'www.itv.com', film: programme, episode: programmeEpisode, account: true },
  { code: 'al4', name: 'Channel 4', host: 'www.channel4.com', film: channel4, episode: channel4, account: true },
  { code: 'ukt', name: 'U', host: 'u.co.uk', episode: /^\/shows\/[\w-]+\/watch-online\/\d+$/, account: true },
  { code: 'wki', name: 'Rakuten TV', host: 'www.rakuten.tv', film: /^\/[a-z]{2}\/movies\/[\w-]+$/ },
  { code: 'ntz', name: 'Netzkino', host: 'www.netzkino.de', film: /^\/details\/[\w-]+$/ },
  { code: 'jyn', name: 'Joyn', host: 'www.joyn.de', film: /^\/filme\/[\w-]+$/ },
  { code: 'ffr', name: 'filmfriend', host: 'www.filmfriend.de', film: /^\/movies\/[a-f\d-]{36}$/, account: true },
  { code: 'zdf', name: 'ZDF', host: 'www.zdf.de', episode: /^\/video\/serien\/[\w-]+\/[\w-]+$/ },
  { code: 'rtv', name: 'RTVE Play', host: 'www.rtve.es', film: /^\/play\/videos\/[\w-]+\/[\w-]+\/\d+\/?$/ },
  { code: 'sbs', name: 'SBS On Demand', host: 'www.sbs.com.au', film: /^\/ondemand\/movie\/[\w-]+\/\d+$/, episode: /^\/ondemand\/tv-series\/[\w-]+\/season-(?<season>\d+)\/[\w-]+\/\d+$/, account: true },
  { code: 'ivw', name: 'ABC iview', host: 'iview.abc.net.au', film: /^\/show\/[\w-]+\/video\/[A-Z\d]+$/, account: true },
  { code: 'spl', name: '7plus', host: '7plus.com.au', episode: /^\/[\w-]+\?episode-id=[A-Za-z0-9-]+$/, account: true },
  { code: 'tpl', name: '10', host: '10.com.au', episode: /^\/[\w-]+\/episodes\/season-(?<season>\d+)\/episode-(?<number>\d+)\/[\w-]+$/, account: true },
  { code: 'mxp', name: 'MX Player', host: 'www.mxplayer.in', episode: /^\/show\/[\w-]+\/season-(?<season>\d+)\/(?:(?:episode-|[\w-]+-ep-)(?<number>\d+)|[\w-]+)-online-[a-f0-9]{32}$/ },
  { code: 'jhs', name: 'JioHotstar', host: 'www.hotstar.com', film: /^\/in\/movies\/[\w-]+\/\d+$/, episode: /^\/in\/\d+$/ },
]

/** Drop unrelated query strings and referral tags. Only 7plus identifies the selected episode by query. */
export const destination = (service: Service, link: unknown, film: boolean, position?: { season: number, number: number }) => {
  if (typeof link !== 'string') return
  try {
    const url = new URL(link)
    if (url.origin !== 'https://' + service.host || url.username || url.password) return
    const episode = url.searchParams.get('episode-id')
    url.search = service.code === 'spl' && episode ? '?episode-id=' + encodeURIComponent(episode) : ''
    url.hash = ''
    const match = (film ? service.film : service.episode)?.exec(url.pathname + url.search)
    if (!match) return
    // Only compare numbers explicitly identified by this service's URL grammar. A slug can contain unrelated digits.
    const { season, number } = match.groups ?? {}
    if (position && ((season && +season !== position.season) || (number && +number !== position.number))) return
    return url.href
  } catch {}
}

// Reuse the five origins that already carried availability from JustWatch and Watchmode.
const existing: Readonly<Record<string, string>> = { tbv: 'tubi', rkc: 'roku', ptv: 'pluto', plx: 'plex', hop: 'hoopla' }
export const originOf = (service: Service) => existing[service.code] ?? 'stream-' + service.code
export const regionalServices = new Map(services.map(service => [originOf(service), service]))

export const films = [
  { origin: 'wikicommons', name: 'Wikimedia Commons', host: 'commons.wikimedia.org', bit: 1, property: 'P10' },
  { origin: 'nfb', name: 'National Film Board of Canada', host: 'www.nfb.ca', bit: 2, property: 'P4606' },
] as const

/** The same registry drives the embed, Settings, source access, and player selection. */
export const STREAMING_ORIGINS: ReadonlySet<string> = new Set([...films.map(film => film.origin), ...regionalServices.keys()])
export const newSites = [
  ...films,
  ...services.filter(service => !existing[service.code]).map(service => ({ ...service, origin: originOf(service) })),
].map(({ origin, name, host }) => ({ origin, name, url: 'https://' + host }))

/** Accept only canonical service addresses. An ordinary availability link is not a playable edition. */
export const streamingUrl = (origin: string, url: URL) => {
  if (url.username || url.password || url.protocol !== 'https:' || url.port || url.hash) return false
  if (origin === 'wikicommons') return url.hostname === 'commons.wikimedia.org' && !url.search && /^\/wiki\/File:[^/]+\.(?:webm|ogv|ogg)$/i.test(url.pathname)
  if (origin === 'nfb') return ['www.nfb.ca', 'www.onf.ca'].includes(url.hostname) && !url.search && /^\/film\/[a-zA-Z0-9_-]+\/embed\/player\/$/.test(url.pathname)
  const service = regionalServices.get(origin)
  return !!service && (destination(service, url.href, true) === url.href || destination(service, url.href, false) === url.href)
}
