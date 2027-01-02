import type { HomeTab } from '../../components/category-tabs'
import type { useListedStore } from './listed-store'

import { useEffect, useMemo, useState } from 'preact/hooks'

import { ACCOUNT_SETTINGS_KEY, parseValues, settings } from '../../settings-store'
import { SETTINGS_PATH } from '../../settings-sync'
import { siteAsks } from '../../site'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { joinedPath } from '../../tracking/account-link'
import { onTrackerAccountChange, trackerCloud } from '../../tracking/fkn-cloud-live'
import { useSetting } from '../../utils/use-setting'
import { browserFetch } from '../../worker/browser-fetch'
import { askSequels, listsComplete, sequelLookup, unlistedSequels } from './sequels'
import { MISSED_SEQUELS_KEY, missedSequels } from './sequels-setting'

type Lists = Pick<ReturnType<typeof useListedStore>, 'lists' | 'rows'>
type Answer = { key: string, cards: Awaited<ReturnType<typeof askSequels>> }

// Another tracker can refresh the joined rows before Stub has switched journals.
// Match the snapshot to both the worker's active device and the page's current account.
const mayUseList = async (device: string, signal: AbortSignal) => {
  const { trackingDevice } = await import('../../worker')
  if (signal.aborted) return false
  // A device-only choice can authorize only a device-only journal, even during sign-in.
  const local = () => settings.internal.raw(ACCOUNT_SETTINGS_KEY) === null && settings.internal.raw(MISSED_SEQUELS_KEY) === 'on'
  if (local()) {
    return await trackingDevice({ deviceOnly: true }) === device && local()
  }
  if (await trackerCloud.availability() !== 'connected' || signal.aborted) return false
  if (await trackingDevice({ accountOnly: true }) !== device || signal.aborted) return false
  if (!await trackerCloud.unlocked() || signal.aborted) return false
  const [files, prefs] = await Promise.all([trackerCloud.list(), trackerCloud.read(SETTINGS_PATH)])
  return 'ok' in files && files.ok.some(file => file.path === joinedPath(device))
    && 'ok' in prefs && parseValues(prefs.ok)[MISSED_SEQUELS_KEY] === 'on'
}

/** The row shares Continue watching's lists. Nothing is saved across Home visits or viewer changes. */
export const useSequels = (category: HomeTab, { rows, lists }: Lists) => {
  const optIn = useSetting(missedSequels.read, missedSequels.watch)
  const disabled = useSetting(readDisabledSources, watchDisabledSources)
  const enabled = optIn && siteAsks('anilist') && !disabled.includes('anilist') && (!category || category === 'ANIME')
  const [answer, setAnswer] = useState<Answer>()
  const device = enabled && lists && listsComplete(lists, disabled)
    ? lists.find(list => list.tracker.id === 'stub')?.stubDevice : undefined
  const lookup = useMemo(() => device ? sequelLookup(rows) : undefined, [device, rows])
  // Updating progress can reorder the same titles. Reuse the response while the set stays the same.
  const key = lookup?.seeds.length ? JSON.stringify([device, lookup.seeds.toSorted(), lists?.map(({ tracker }) => [tracker.id, tracker.account])]) : ''
  useEffect(() => {
    setAnswer(undefined)
    if (!key || !lookup || !device) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)])
    const watch = onTrackerAccountChange(change => {
      if (controller.signal.aborted || change?.switched === false) return
      controller.abort()
      setAnswer(undefined)
    })
    void watch.then(async () => {
      if (!await mayUseList(device, signal) || signal.aborted || !missedSequels.read()) return
      const cards = await askSequels(lookup.seeds, browserFetch, signal)
      if (!signal.aborted) setAnswer({ key, cards })
    }).catch(() => { /* An unavailable account or catalogue leaves the rest of Home alone. */ })
    return () => {
      controller.abort()
      void watch.then(stop => stop(), () => {})
    }
  }, [key])
  return useMemo(() => lookup && answer?.key === key ? unlistedSequels(answer.cards, lookup.listed) : [], [lookup, answer, key])
}
