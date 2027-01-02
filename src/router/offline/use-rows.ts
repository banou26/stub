import type { OfflineRow } from '../../sources/stub/offline-list'

import { useLayoutEffect, useState } from 'preact/hooks'

import { listsBooks } from '../../site'
import { openOfflineList } from '../../worker'
import { useOffline } from './store'

type Connection = Awaited<ReturnType<typeof openOfflineList>>

/** Invalidate both the displayed journal and any answer still crossing the worker port. */
export function useOfflineRows() {
  const session = useOffline()
  const [result, setResult] = useState<{ session: typeof session, rows: OfflineRow[] | null }>()
  useLayoutEffect(() => {
    if (!session.offline || session.blocked) return
    let connection: Connection | undefined
    let active = true
    let revision = 0
    const read = async () => {
      const request = ++revision
      if (!active || !connection) return
      setResult(undefined)
      const rows = await connection.read(listsBooks()).catch(() => null)
      if (active && request === revision) setResult({ session, rows })
    }
    const start = async () => {
      const opened = await openOfflineList(read)
      if (!active) return opened.close()
      connection = opened
      await read()
    }
    void start().catch(() => { if (active) setResult({ session, rows: null }) })
    return () => { active = false; void connection?.close() }
  }, [session])
  return session.blocked ? null : result?.session === session ? result.rows : undefined
}
