import type { Fetch } from './types'

type Metadata = Record<string, { value?: string }>
type Derivative = { src: string, type: string, height: number }
type Video = {
  url: string
  mime: string
  height: number
  duration: number
  derivatives?: Derivative[]
  extmetadata: Metadata
}

type Page = { pageid?: number, title: string, videoinfo?: Video[] }

// Metadata may contain formatted links and credits. Keep only text, never render that HTML.
const plain = (html = '') => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
  .replace(/&#(?:39|x27);/g, "'").replace(/\s+/g, ' ').trim()

const credits = (meta: Metadata) => {
  if (meta.Restrictions?.value) return
  const license = meta.License?.value
  const artist = plain(meta.Artist?.value)
  const label = plain(meta.LicenseShortName?.value)
  if (!label) return
  if (license === 'pd' && meta.Copyrighted?.value === 'False' || license === 'cc-zero') {
    return [artist, label].filter(Boolean).join(' · ')
  }
  const kind = /^cc-(by(?:-sa)?)-(1\.0|2\.0|2\.5|3\.0|4\.0)$/.exec(license ?? '')
  if (!kind || !artist) return
  return `${artist} · ${label} · https://creativecommons.org/licenses/${kind[1]}/${kind[2]}/`
}

// Use only a progressive rendition of this exact file on the Commons file host. A redirect,
// a filename in a different bucket and provider-supplied markup are never playback instructions.
const rendition = (src: string, file: string, derived: boolean) => {
  const url = new URL(src)
  if (url.origin !== 'https://upload.wikimedia.org' || url.username || url.password || url.hash) return
  const path = decodeURIComponent(url.pathname)
  const prefix = derived ? '/wikipedia/commons/transcoded/' : '/wikipedia/commons/'
  if (!path.startsWith(prefix)) return
  const [first, hash, name, version, ...rest] = path.slice(prefix.length).split('/')
  if (!hash || !/^[a-f0-9]{2}$/.test(hash) || first !== hash[0] || name !== file || rest.length) return
  if (derived ? !version?.startsWith(file + '.') || !version.endsWith('.webm') : version !== undefined) return
  return url.href
}

/** Public, freely licensed full films with a matching Commons file and a progressive WebM rendition. */
export const commonsFilm = async (direct: Fetch, name: string) => {
  if (!/^.{1,245}\.(?:webm|ogv|ogg)$/i.test(name) || /[\\/#?&|\p{Cc}]/u.test(name) || /\b(?:trailer|teaser)\b/i.test(name)) return
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*', prop: 'videoinfo',
    viprop: 'url|mime|size|derivatives|extmetadata', titles: 'File:' + name,
  })
  const response = await direct('https://commons.wikimedia.org/w/api.php?' + params, { credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!response.ok) return
  const { query } = await response.json() as { query?: { pages: Page[] } }
  const page = query?.pages?.[0]
  const video = page?.videoinfo?.[0]
  if (!video || !page?.pageid || page.title !== 'File:' + name || !(video.duration > 0)) return
  const file = name.replaceAll(' ', '_')
  if (!rendition(video.url, file, false)) return
  const attribution = credits(video.extmetadata)
  if (!attribution) return
  const title = plain(video.extmetadata.ObjectName?.value) || name.replace(/\.[^.]+$/, '')
  const creditUrl = 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(file)
  const sources = (video.derivatives ?? []).filter(item => item.type.split(';')[0] === 'video/webm')
    .map(item => ({ height: item.height, url: rendition(item.src, file, true) }))
  if (video.mime === 'video/webm' && /\.webm$/i.test(file)) sources.push({ height: video.height, url: video.url })
  const best = sources.filter(item => item.url && item.height > 0 && item.height <= 1080).sort((a, b) => b.height - a.height)[0]
  if (!best?.url) return
  return { key: String(page.pageid), title, url: best.url, creditUrl, attribution, height: best.height }
}
