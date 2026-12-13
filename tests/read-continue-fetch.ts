// Stands in for src/utils/fetch.ts in tests/read-continue.spec.ts's build: the rig's relay (./fake-fetch.ts), with
// WEBTOON's episode lists held while the page's `specWebtoonLists.held` is true, and the title numbers in its `none`
// answered as WEBTOON answers a title it lacks, so a spec says when WEBTOON's rows come and which edition has none.
// The reading platforms' pictures, which "Pages, cut at gaps" reads through the relay, answer as the specs' routes answer
// them for the strip's own: a box of one colour, or the PNG a spec gives by address in the page's `specPictures.bytes`
// (base64); with `specPictures.fail` the relay fails them all, and those in `specPictures.held` wait while listed. Each
// is kept in `specRelayed` as any address asked, and what was asked with it in `specPictures.asked`.
import { fetch as relayed } from './fake-fetch'
import UNKNOWN_TITLE from './fixtures/webtoon/unknown-title.json'

type Lists = { held?: boolean, none?: string[], holdNaver?: boolean, naverPending?: boolean }
type Pictures = { bytes?: Record<string, string>, fail?: boolean, held?: string[], asked?: { headers: string[], credentials?: string, referrer?: string }[] }

const lists = (): Lists => (globalThis as { specWebtoonLists?: Lists }).specWebtoonLists ?? {}
const pictures = (): Pictures => (globalThis as { specPictures?: Pictures }).specPictures ?? {}

const PICTURE_HOSTS = /^https:\/\/(swebtoon-phinf\.pstatic\.net|us-a\.tapas\.io|shared-comic\.pstatic\.net)\//

// the box tests/read-page.spec.ts's routes draw for a picture's address
const boxSvg = (url: string) => {
  const hue = url.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" preserveAspectRatio="none"><rect width="300" height="200" fill="hsl(${hue} 35% 45%)"/></svg>`
}

export const fetch: typeof relayed = async (input, init) => {
  // A book no longer waits on video sources. Hold a reading source explicitly while testing partial lists.
  const url = input instanceof Request ? input.url : String(input)
  if (PICTURE_HOSTS.test(url)) {
    ((globalThis as { specRelayed?: string[] }).specRelayed ??= []).push(url)
    const kept = (globalThis as { specPictures?: Pictures }).specPictures ??= {}
    const asked = kept.asked ??= []
    asked.push({ headers: [...new Headers(init?.headers).keys()], credentials: init?.credentials, referrer: init?.referrer })
    while (pictures().held?.includes(url)) await new Promise(resolve => setTimeout(resolve, 50))
    if (pictures().fail) throw new TypeError('the relay did not answer')
    const made = pictures().bytes?.[url]
    return made
      ? new Response(Uint8Array.from(atob(made), char => char.charCodeAt(0)), { headers: { 'content-type': 'image/png' } })
      : new Response(boxSvg(url), { headers: { 'content-type': 'image/svg+xml' } })
  }
  if (url.startsWith('https://comic.naver.com/api/article/list?') && lists().holdNaver) {
    lists().naverPending = true
    while (lists().holdNaver) await new Promise(resolve => setTimeout(resolve, 50))
  }
  const title = /^https:\/\/m\.webtoons\.com\/api\/v1\/webtoon\/(\d+)\/episodes\?/.exec(url)?.[1]
  if (title !== undefined) {
    while (lists().held) await new Promise(resolve => setTimeout(resolve, 50))
    if (lists().none?.includes(title)) return Response.json(UNKNOWN_TITLE)
  }
  return await relayed(input, init)
}
