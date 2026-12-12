// Stands in for src/utils/fetch.ts in tests/read-continue.spec.ts's build: the rig's relay (./fake-fetch.ts), with
// WEBTOON's episode lists held while the page's `specWebtoonLists.held` is true, and the title numbers in its `none`
// answered as WEBTOON answers a title it lacks, so a spec says when WEBTOON's rows come and which edition has none.
import { fetch as relayed } from './fake-fetch'
import UNKNOWN_TITLE from './fixtures/webtoon/unknown-title.json'

type Lists = { held?: boolean, none?: string[], holdNaver?: boolean, naverPending?: boolean }

const lists = (): Lists => (globalThis as { specWebtoonLists?: Lists }).specWebtoonLists ?? {}

export const fetch: typeof relayed = async (input, init) => {
  // A book no longer waits on video sources. Hold a reading source explicitly while testing partial lists.
  const url = input instanceof Request ? input.url : String(input)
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
