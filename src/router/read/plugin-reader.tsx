import type { ChapterReader } from '../home/plugin-chapters'

import { packages } from '@fkn/lib'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { STUB_SOURCE_PROTOCOL, type StubPlugin } from '../../plugin-api'
import { mountPluginSource } from '../../plugin-mount'
import { loadPluginValues } from '../../plugin-list'
import { handValues } from '../../worker/plugin-sources'
import { viewerLanguages } from '../../viewer-languages'
import { stage } from './publisher'

/** Only a selected chapter returned by this book's catalogue can mount its package. A chapter key is never a URL. */
export const PluginReader = ({ reader, uri, failed }: { reader: ChapterReader, uri: string, failed: () => void }) => {
  const intl = useIntl()
  const iframe = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)
  const { pluginUri, origin, bookUri } = reader
  useLayoutEffect(() => {
    let closed = false
    setReady(false)
    const fail = () => { if (!closed) failed() }
    const timer = setTimeout(fail, 60_000)
    const mount = mountPluginSource(signal =>
      packages.mount<StubPlugin>(pluginUri, { iframe: iframe.current!, protocol: STUB_SOURCE_PROTOCOL, signal }))
    const open = async () => {
      const { remote, closed: disconnected } = await mount.ready
      if (closed) return
      void disconnected.then(fail, fail)
      if (remote.configure) await handValues(remote.configure, loadPluginValues(pluginUri))
      if (closed) return
      const source = 'sources' in remote ? remote.sources.find(source => source.origin === origin) : remote
      if (!source || source.origin !== origin || typeof source.read !== 'function') return fail()
      const ok = await source.read({ uri, bookUri, languages: viewerLanguages() })
      if (closed) return
      clearTimeout(timer)
      if (ok === true) setReady(true)
      else fail()
    }
    void open().catch(fail)
    return () => {
      closed = true
      clearTimeout(timer)
      mount.unmount()
    }
  }, [pluginUri, origin, bookUri, uri])
  return (
    <div css={stage}>
      <iframe ref={iframe} title={reader.name} sandbox="allow-scripts allow-same-origin allow-forms" allow="fullscreen; cross-origin-isolated"/>
      {!ready && <div className="waiting" role="status" aria-label={intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })} aria-busy="true"/>}
    </div>
  )
}
