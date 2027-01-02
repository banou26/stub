import type { ExtractorServerContext } from '../../worker/extractor'

export type EpisodeGuide = Record<number, 'filler' | 'recap'>

const PAGE_SIZE = 100
const MAX_EPISODES = 4000

// A badge belongs to a numbered row of this run. The words in a title or synopsis have no meaning here.
const parseMalEpisodePage = (html: string, id: number, offset: number) => {
  const labels: EpisodeGuide = {}
  const seen = new Set<number>()
  for (const [row] of html.matchAll(/<tr class="episode-list-data">[\s\S]*?<\/tr>/g)) {
    const number = Number(/<td class="episode-number[^"]*" data-raw="(\d+)"/.exec(row)?.[1])
    const link = /href="https:\/\/myanimelist\.net\/anime\/(\d+)\/[^"/]+\/episode\/(\d+)"/.exec(row)
    if (!link || Number(link[1]) !== id || Number(link[2]) !== number || number <= offset || number > offset + PAGE_SIZE) continue

    const badges = [...row.matchAll(/<span class="[^"]*\bicon-episode-type-bg\b[^"]*">([^<]*)<\/span>/g)]
    const badge = badges.length === 1 ? badges[0]?.[1]?.trim() : undefined
    const label = badge === 'Filler' ? 'filler' : badge === 'Recap' ? 'recap' : undefined
    // Once two rows disagree, even a third matching row cannot make this episode safe to skip.
    if (seen.has(number)) {
      if (labels[number] !== label) delete labels[number]
    } else if (label) labels[number] = label
    seen.add(number)
  }
  if (!seen.size) return
  const more = [...html.matchAll(/href="https:\/\/myanimelist\.net\/anime\/(\d+)\/[^"/]+\/episode\?offset=(\d+)"/g)]
    .some(([, anime, start]) => Number(anime) === id && Number(start) === offset + PAGE_SIZE)
  return { labels, more }
}

/** MAL lists 100 episodes per page. Follow only its next numbered link, even when the run has no final count yet. */
export async function* malEpisodeGuide(id: number, count: number | null | undefined, context: ExtractorServerContext) {
  let guide: EpisodeGuide = {}
  const url = `https://myanimelist.net/anime/${id}/_/episode`
  const limit = Math.min(count ?? MAX_EPISODES, MAX_EPISODES)
  for (let offset = 0; offset < limit; offset += PAGE_SIZE) {
    if (context.request?.signal?.aborted) return
    try {
      const response = await context.fetch(offset ? `${url}?offset=${offset}` : url)
      if (!response.ok) return
      const page = parseMalEpisodePage(await response.text(), id, offset)
      if (!page) return
      // A valid, unmarked first page clears a previous guide. An unreadable response leaves it alone.
      if (!offset || Object.keys(page.labels).length) {
        guide = { ...guide, ...page.labels }
        yield guide
      }
      if (!page.more) return
    } catch {
      // A guide is optional. Keep the pages that already arrived.
      return
    }
  }
}
