// A wouter Link keeps the worker and its ingested answers alive on the way to the trace page.

import { css } from '@emotion/react'
import { Link, useSearch } from 'wouter'

import { debugTracePath, sessionSearch } from './trace'
import { readTraceFlag } from '../../utils/export-flag'

const style = css`
  font-size: 1.2rem;
  padding: 0.15rem 0.6rem;
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 0.3rem;
  white-space: nowrap;

  &:hover { border-color: rgba(255, 255, 255, 0.5); }
`

/**
 * A link to the trace of one uri, drawn only in a session opened with `?trace=1`.
 *
 * Renders nothing at all without the flag or without a uri, so a caller can hand it whatever it has
 * while the store is still answering.
 *
 * The tab's opening query still counts after a navigation. The current route can override it.
 */
export const TraceLink = ({ uri }: { uri?: string | null }) => {
  const search = sessionSearch(useSearch())
  if (!uri || !readTraceFlag(`?${search}`, 'http://d/')) return null
  return (
    <Link css={style} data-trace-link={uri} href={debugTracePath(uri)} title="what the graph holds for this uri">
      graph trace
    </Link>
  )
}

export default TraceLink
