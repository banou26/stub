import type { Client } from 'urql'
import type { websiteAlerts } from './website-alerts'

import { VIEWER_LISTS } from '../../components/viewer-lists-query'
import { settled } from '../../utils/settled-subscription'
import { listedIn } from './continue-watching'
import { followsSeries } from './episode-alerts'
import { RELEASES } from './listed-store'
import { askedOfStore } from './new-episodes'

/** No router or animation frame in a scheduled page. Check releases already known
 * to the trackers first, then the titles whose release needs the catalogue. */
export const checkEpisodes = async (client: Client, alerts: ReturnType<typeof websiteAlerts>, signal: AbortSignal) => {
  const source = client.subscription(VIEWER_LISTS, {})
  const data = await settled(source, result => !!result.viewerLists && !result.viewerLists.lists.some(list =>
    list.state === 'LOADING'), signal, 35_000)
  if (!data?.viewerLists) return
  const rows = data.viewerLists.rows.filter(followsSeries)
  await alerts.update(rows.filter(row => listedIn(row, undefined, null)), {}, Date.now(), true)
  // Keep requests bounded in the two-minute window. An incomplete pass must
  // not erase reminders learned in a tab that could reach more trackers.
  const missing = askedOfStore(rows, new Date())
  for (let index = 0; index < missing.length; index += 2) {
    const pair = missing.slice(index, index + 2)
    const releases = await Promise.all(pair.map(({ uri }) => settled(client.subscription(RELEASES, { input: { uri } }),
      answer => answer.media === null || !!answer.media?.settled, signal, 12_000)))
    for (const [i, row] of pair.entries()) {
      const media = releases[i]?.media
      if (media && listedIn(row, media, null)) await alerts.update([row], { [row.uri]: media }, Date.now(), true)
    }
  }
}
