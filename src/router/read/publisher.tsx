import type { Frame } from '@fkn/lib'
import type { ChapterRow } from '../home/units'
import type { Tracked } from '../title/facts'

import { css } from '@emotion/react'
import { attachFrame, isExtensionExposed } from '@fkn/lib'
import { useEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { READING_SITES } from '../../sources/reading/sites'
import { issueKey, listedIssues, MANGA_PLUS, PAGE_UNITS, viewerPlace } from '../../sources/reading/manga-plus'
import { firstPermissions } from '../../tracking/permission-batch'
import { positions, readPositions, READER_POSITIONS_KEY, savePosition } from '../../utils/watch-positions'
import { issueList, openIssue } from './publisher-steps'

export type Publication = { name: string, url: string, title?: string, selected?: string, style?: string, nativeSession?: boolean }

// Keep the canvas, page-turn targets, login modals and any purchase screen in the
// publisher document. Only an active reader can lose its duplicate controls.
const GIGA_STYLE = `
  body#page-viewer:not(.private):has(.js-viewer canvas) > .header.js-header,
  body#page-viewer:not(.private):has(.js-viewer canvas) .viewer-controller:not(.trial),
  body#page-viewer:not(.private):has(.js-viewer canvas) > .smartapp-android {
    display: none !important;
  }
  body#page-viewer:not(.private) > .viewer.js-viewer:has(canvas) {
    height: 100dvh !important;
    min-height: 0 !important;
    max-height: none !important;
  }
`

// The publisher's scroll surface, page counter and display mode stay functional.
const PLUS_STYLE = `
  body:has([class*="Viewer-module_pageNumber_"]) [class*="Viewer-module_leaveBtn_"],
  body:has([class*="Viewer-module_pageNumber_"]) [class*="Viewer-module_nextChapterBtn_"],
  body:has([class*="Viewer-module_pageNumber_"]) [class*="Viewer-module_appBannerWrapper_"] {
    display: none !important;
  }
`

/** Only a listed chapter of this book on the corresponding publisher's own site can be framed. */
export const publisherChapter = (uri: string, rows: readonly ChapterRow[], disabled: readonly string[]): Publication | undefined => {
  const edition = rows.flatMap(row => row.platforms).find(item => item.uri === uri)
  if (!edition || disabled.includes(edition.origin)) return
  const publisher = edition.publisher
  if (publisher) {
    const page = edition.url && URL.parse(edition.url)
    if (disabled.includes('anilist') || publisher.origin !== edition.origin || !uri.startsWith(publisher.origin + ':')
      || !/^[0-9a-f]{64}$/.test(uri.slice(publisher.origin.length + 1)) || !page || !publisher.chapter(page)) return
    return { name: publisher.name, url: page.href, nativeSession: true }
  }
  const site = READING_SITES.find(site => site.origin === edition.origin)
  if (site?.family !== 'gigaviewer' || edition.language !== 'ja') return
  const [, origin, chapter] = /^([a-z0-9]+):ja\.e[1-9]\d*-([1-9]\d*)$/.exec(uri) ?? []
  if (!chapter || origin !== site.origin || edition.url !== `https://${site.host}/episode/${chapter}`) return
  return { name: site.name, url: edition.url, style: edition.access === 'NONE' ? GIGA_STYLE : undefined }
}

/** The publisher or an installed reader fills the area between Stub's chapter controls. */
export const stage = css`
  position: fixed;
  inset: calc(var(--fkn-inset-top, 0px) + var(--top)) 0 0;
  .publisher-reader & { bottom: calc(var(--bottom) + env(safe-area-inset-bottom, 0px)); }
  background: #111;
  iframe { width: 100%; height: 100%; display: block; border: none; }
  .waiting { position: absolute; inset: 0; height: auto; pointer-events: none; }
`

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

// Keep the saved page through the publisher's initial layout changes. Seeing
// that page once does not mean the viewer has finished laying out its images.
const follow = async (frame: Frame, title: string, id: string, page: number, listed: Set<string>, signal: AbortSignal, changed: (id: string) => void) => {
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
        changed(chapter)
        restoring = false
        previous = -1
      }
      if (place.interacted || current > page || Date.now() >= deadline) restoring = false
      if (!restoring && current !== previous && (previous || current > 1)) {
        savePosition(issueKey(title, chapter), { time: current * PAGE_UNITS, ended: current === total }, [], READER_POSITIONS_KEY)
      }
      previous = current
    }
    await wait(restoring && previous < page ? 300 : 1000)
  }
}

/** Own a single publisher frame for one explicit press of Read. Never attach from a preview or a hover. */
export const Publisher = ({ publication, summary, failed, onIssue }: {
  publication: Publication
  summary: Tracked
  failed: () => void
  onIssue: (issue: { title: string, uri: string, rows: ChapterRow[] }) => void
}) => {
  const intl = useIntl()
  const host = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const { name, url, title, selected, style, nativeSession } = publication
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const iframe = document.createElement('iframe')
    iframe.title = name
    if (nativeSession) iframe.referrerPolicy = 'no-referrer'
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
      if (title && await firstPermissions.before('mangaplus') === false) return fail()
      if (signal.aborted) return
      const frame = await attachFrame({
        iframe, cookies: nativeSession && isExtensionExposed() ? 'native' : 'persistent', domains: [new URL(url).hostname],
        permissions: title ? [{ category: 'evaluation', reason: 'Open the selected chapter and remember the page you reached' }] : undefined,
        onClose: fail,
      })
      if (signal.aborted) return
      await frame.goto(url, { waitUntil: 'commit' })
      if (signal.aborted) return
      const fit = (content?: string) => {
        if (!content) return
        // The next document loses the stylesheet. If styling is declined the
        // chapter still opens with its own controls.
        const apply = () => { void frame.addStyleTag({ content }).catch(() => {}) }
        frame.on('document', apply, { signal })
        apply()
      }
      if (!title) {
        fit(style)
        return setReady(true)
      }
      const until = Date.now() + 20_000
      while (!signal.aborted && Date.now() < until) {
        const issues = await frame.evaluate(listedIssues, title)
        if (signal.aborted) return
        if (issues.length) {
          const issue = openIssue(title, issues, summary, readPositions(READER_POSITIONS_KEY), selected)
          if (!issue) return fail()
          await frame.goto(`${MANGA_PLUS}/viewer/${issue.id}`, { waitUntil: 'commit' })
          if (signal.aborted) return
          const rows = issueList(title, issues, summary?.progress ?? 0)
          const changed = (id: string) => onIssue({ title, uri: issueKey(title, id), rows })
          changed(issue.id)
          fit(PLUS_STYLE)
          setReady(true)
          void follow(frame, title, issue.id, issue.page, new Set(issues.map(item => item.id)), signal, changed).catch(() => {})
          return
        }
        await wait(350)
      }
      fail()
    }
    void open().catch(fail)
    return close
  }, [url, title, selected, style, nativeSession])
  return (
    <div css={stage}>
      <div ref={host} style={{ height: '100%' }}/>
      {!ready && <div className="waiting" role="status" aria-label={intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })} aria-busy="true"/>}
    </div>
  )
}
