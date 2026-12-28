import type { ExportResult, ExportSelection } from '../tracking/list-export'

import { openTrackingView } from '../sources/stub/tracker'
import { collectLists, stubLists } from '../tracking/list-export'
import { askable } from './disabled-origins'
import { trackers } from './trackers'

/** Keep the account check and the raw lists inside the worker. A change to the
 * journal or its owner retires the whole download, even while another site loads. */
export async function exportList(selection: ExportSelection, signal: AbortSignal): Promise<ExportResult> {
  let changed = new AbortController()
  const view = await openTrackingView(async () => changed.abort())
  try {
    const own = await view.snapshot(journal =>
      selection.trackers.includes('stub') ? stubLists(journal, selection.history) : undefined)
    if (own.state !== 'ready') return own
    // The snapshot waits for the account check of the start, so it holds what that one changed. Only later changes count.
    changed = new AbortController()
    if (!view.current(own.revision) || signal.aborted) return { state: 'stale' }
    const scope = AbortSignal.any([signal, changed.signal, AbortSignal.timeout(120_000)])
    const result = await collectLists(selection, own.data, askable(trackers), scope)
    return view.current(own.revision) && !signal.aborted ? result : { state: 'stale' }
  } finally {
    view.close()
  }
}
