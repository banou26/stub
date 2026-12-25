import { css } from '@emotion/react'
import { onChange } from '@fkn/lib/account'
import { useEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import OriginIcon from '../../components/origin-icon'
import { sourceCheckBackend, watchSourceCheck } from '../../sources/source-check'
import { finishSourceCheck, remoteCheck } from '../../worker'

const style = css`
  margin-bottom: 1.6rem;
  border-radius: 1rem;
  overflow: hidden;
  background: rgb(28, 28, 30);
  border: 1px solid rgba(255, 255, 255, 0.08);

  header {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.8rem;
    padding: 0.8rem 1.1rem;
  }

  .icon {
    display: grid;
    place-items: center;
    width: 3.2rem;
    height: 3.2rem;
    border-radius: 0.7rem;
    background: rgba(255, 255, 255, 0.06);
    font-size: 1.6rem;
    font-weight: 700;
    text-transform: uppercase;
    overflow: hidden;

    img { width: 100%; height: 100%; object-fit: contain; padding: 0.45rem; box-sizing: border-box; }
  }

  .name {
    flex: 1;
    min-width: 6rem;
    overflow-wrap: anywhere;
    font-size: 1.45rem;
    font-weight: 600;

    small { display: block; font-weight: 400; color: #ccc; }
  }

  button {
    padding: 0.8rem 1.2rem;
    border: none;
    border-radius: 0.6rem;
    background: rgba(255, 255, 255, 0.1);
    color: inherit;
    font-family: inherit;
    font-size: 1.3rem;
    font-weight: 600;
    cursor: pointer;

    &:hover { background: rgba(255, 255, 255, 0.18); }
  }

  iframe {
    display: block;
    width: 100%;
    height: clamp(280px, 48vh, 480px);
    border: 0;
  }
`

type Source = { origin: string, name: string, icon?: string | null }
type Check = NonNullable<Awaited<ReturnType<typeof remoteCheck>>>

const InlineCheck = ({ source, check, finish }: {
  source: Source
  check: Check
  finish: (outcome: 'passed' | 'dismissed', backend?: Check['backend']) => void
}) => {
  const intl = useIntl()
  const iframe = useRef<HTMLIFrameElement>(null)
  const [failed, setFailed] = useState(false)
  const [backend, setBackend] = useState(() => sourceCheckBackend(check))
  const { origin, name, icon } = source
  const host = new URL(check.url).host
  useEffect(() => {
    if (failed) return
    return watchSourceCheck(iframe.current!, { ...check, backend }, () => finish('passed', backend), retryInCloud => {
      if (retryInCloud) setBackend('cloud')
      else setFailed(true)
    })
  }, [check, failed, backend])

  return (
    <section css={style} data-check={origin} aria-label={intl.formatMessage({ id: 'Verify', defaultMessage: 'Verify' })}>
      <header>
        <span className="icon"><OriginIcon icon={icon} name={name}/></span>
        <span className="name" id={`check-${origin}`}>{name}{host !== name && <small dir="ltr">{host}</small>}</span>
        {failed && <button type="button" onClick={() => setFailed(false)}>{intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}</button>}
        <button type="button" aria-describedby={`check-${origin}`} onClick={() => finish('dismissed', backend)}>{intl.formatMessage({ id: 'Close', defaultMessage: 'Close' })}</button>
      </header>
      {!failed && <iframe key={backend} ref={iframe} title={name}/>}
    </section>
  )
}

/** Show one requested check at a time. A new watch request remounts this queue. */
const SourceChecks = ({ sources, settled }: { sources: readonly Source[], settled: (origin: string) => boolean }) => {
  const [queue, setQueue] = useState<{ origin: string, check: Check }[]>([])
  const handled = useRef(new Set<string>())
  const expired = useRef(false)
  useEffect(() => {
    const stop = onChange(change => {
      if (change?.switched === false) return
      expired.current = true
      setQueue([])
    }).catch(() => undefined)
    return () => { void stop.then(off => off?.()) }
  }, [])
  const enabled = sources.map(source => source.origin)
  const ready = enabled.filter(settled)
  useEffect(() => {
    if (expired.current) return
    let cancelled = false
    // Another package joining can temporarily unsettle every source. Keep the visible frame and its session.
    setQueue(current => current.filter(item => enabled.includes(item.origin)))
    for (const origin of ready) {
      if (handled.current.has(origin) || queue.some(item => item.origin === origin)) continue
      void remoteCheck(origin).then(check => {
        if (!cancelled && !expired.current && check) setQueue(current => [...current, { origin, check }])
      }).catch(() => {})
    }
    return () => { cancelled = true }
  }, [enabled.join(','), ready.join(',')])

  const active = queue[0]
  const source = sources.find(item => item.origin === active?.origin)
  if (!active || !source) return null
  const { origin, check } = active
  const finish = (outcome: 'passed' | 'dismissed', backend?: Check['backend']) => {
    if (expired.current || handled.current.has(origin)) return
    handled.current.add(origin)
    setQueue(current => current.filter(item => item.origin !== origin))
    void finishSourceCheck(origin, check.id, outcome, backend).catch(() => {})
  }
  return <InlineCheck key={origin} source={source} check={check} finish={finish}/>
}

export default SourceChecks
