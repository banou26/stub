import type { Frame } from '@fkn/lib'
import type { ChapterRow } from '../home/units'
import type { Tracked } from '../title/facts'

import { css } from '@emotion/react'
import { attachFrame } from '@fkn/lib'
import { useEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { READING_SITES } from '../../sources/reading/sites'
import { chooseIssue, issueKey, listedIssues, MANGA_PLUS, MANGA_PLUS_HOSTS, PAGE_UNITS, viewerPlace } from '../../sources/reading/manga-plus'
import { positions, readPositions, READER_POSITIONS_KEY, savePosition } from '../../utils/watch-positions'

export type Publication = { name: string, url: string, title?: string }

/** Only a listed chapter of this book on the corresponding publisher's own site can be framed. */
export const publisherChapter = (uri: string, rows: readonly ChapterRow[], disabled: readonly string[]): Publication | undefined => {
  const edition = rows.flatMap(row => row.platforms).find(item => item.uri === uri)
  if (!edition || disabled.includes(edition.origin)) return
  const site = READING_SITES.find(site => site.origin === edition.origin)
  if (site?.family !== 'gigaviewer' || edition.language !== 'ja') return
  const [, origin, chapter] = /^([a-z0-9]+):ja\.e[1-9]\d*-([1-9]\d*)$/.exec(uri) ?? []
  if (!chapter || origin !== site.origin || edition.url !== `https://${site.host}/episode/${chapter}`) return
  return { name: site.name, url: edition.url }
}

const stage = css`
  position: fixed;
  inset: calc(var(--fkn-inset-top, 0px) + var(--top)) 0 0;
  background: #111;
  iframe { width: 100%; height: 100%; display: block; border: none; }
  .waiting { position: absolute; inset: 0; }
`

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

// The publisher adds further pages while scrolling. Stop seeking on the first manual move
// backwards, or if loading stalls. Never save the intermediate positions during restoration.
const follow = async (frame: Frame, title: string, id: string, page: number, listed: Set<string>, signal: AbortSignal) => {
  let active = id
  let previous = 0
  let restoring = page > 1
  const deadline = Date.now() + 30_000
  while (!signal.aborted) {
    const place = await frame.evaluate(viewerPlace, { id, page: restoring ? page : undefined })
    if (signal.aborted) return
    if (place && listed.has(place.chapter)) {
      const { current, total, chapter } = place
      if (chapter !== active) {
        active = chapter
        restoring = false
        previous = -1
      }
      if (restoring) {
        if (current >= page || current < previous || Date.now() >= deadline) restoring = false
      } else if (current !== previous && (previous || current > 1)) {
        savePosition(issueKey(title, chapter), { time: current * PAGE_UNITS, ended: current === total }, [], READER_POSITIONS_KEY)
      }
      previous = current
    }
    await wait(restoring ? 300 : 1000)
  }
}

/** Own a single publisher frame for one explicit press of Read. Never attach from a preview or a hover. */
export const Publisher = ({ publication, summary, failed }: {
  publication: Publication
  summary: Tracked
  failed: () => void
}) => {
  const intl = useIntl()
  const host = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const { name, url, title } = publication
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const iframe = document.createElement('iframe')
    iframe.title = name
    iframe.allowFullscreen = true
    host.current!.appendChild(iframe)
    const close = () => {
      controller.abort()
      iframe.remove()
      positions.flush()
    }
    const fail = () => {
      if (signal.aborted) return
      close()
      failed()
    }
    const open = async () => {
      const frame = await attachFrame({
        iframe, cookies: 'persistent', domains: title ? MANGA_PLUS_HOSTS : [new URL(url).hostname],
        permissions: title ? [{ category: 'evaluation', reason: 'Open the selected chapter and remember the page you reached' }] : undefined,
        onClose: fail,
      })
      if (signal.aborted) return
      await frame.goto(url, { waitUntil: 'commit' })
      if (signal.aborted) return
      if (!title) return setReady(true)
      const until = Date.now() + 20_000
      while (!signal.aborted && Date.now() < until) {
        const issues = await frame.evaluate(listedIssues, title)
        if (signal.aborted) return
        if (issues.length) {
          const issue = chooseIssue(title, issues, summary, readPositions(READER_POSITIONS_KEY))
          if (!issue) return fail()
          await frame.goto(`${MANGA_PLUS}/viewer/${issue.id}`, { waitUntil: 'commit' })
          if (signal.aborted) return
          setReady(true)
          void follow(frame, title, issue.id, issue.page, new Set(issues.map(item => item.id)), signal).catch(() => {})
          return
        }
        await wait(350)
      }
      fail()
    }
    void open().catch(fail)
    return close
  }, [url, title])
  return (
    <div css={stage}>
      <div ref={host} style={{ height: '100%' }}/>
      {!ready && <div className="waiting" role="status" aria-label={intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })} aria-busy="true"/>}
    </div>
  )
}
