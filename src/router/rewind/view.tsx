import type { IntlShape, MessageDescriptor } from 'react-intl'
import type { RewindRecord, RewindYear } from '../../tracking/rewind'

import { BookMarked, BookOpen, ChevronRight, Film, History, LockKeyhole, Rewind, RotateCw, SquarePlay, X } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { defineMessages, useIntl } from 'react-intl'
import { Link } from 'wouter'

import Paged from '../../components/paged'
import { getRoutePath, Route } from '../path'
import { CachedCover } from './cached-cover'
import { style } from './style'

type Kind = RewindRecord['kind']
type Props = { data: RewindYear, onYear: (year: number) => void }

const labels = defineMessages({
  episode: { id: 'Episodes', defaultMessage: 'Episodes' },
  film: { id: 'Films', defaultMessage: 'Films' },
  chapter: { id: 'Chapters#yearly reading', defaultMessage: 'Chapters', description: 'yearly reading' },
  rewatch: { id: 'Rewatches', defaultMessage: 'Rewatches' },
  reread: { id: 'Rereads', defaultMessage: 'Rereads' },
  update: { id: 'Progress updates', defaultMessage: 'Progress updates' },
})
const counts: Record<Kind, MessageDescriptor> = defineMessages({
  episode: { id: '{count, plural, one {{count} episode} other {{count} episodes}}', defaultMessage: '{count, plural, one {{count} episode} other {{count} episodes}}' },
  film: { id: '{count, plural, one {{count} film} other {{count} films}}', defaultMessage: '{count, plural, one {{count} film} other {{count} films}}' },
  chapter: { id: '{progress, plural, one {{progress} chapter} other {{progress} chapters}}', defaultMessage: '{progress, plural, one {{progress} chapter} other {{progress} chapters}}' },
  rewatch: { id: '{count, plural, one {{count} rewatch} other {{count} rewatches}}', defaultMessage: '{count, plural, one {{count} rewatch} other {{count} rewatches}}' },
  reread: { id: '{count, plural, one {{count} reread} other {{count} rereads}}', defaultMessage: '{count, plural, one {{count} reread} other {{count} rereads}}' },
  update: { id: '{count, plural, one {{count} update} other {{count} updates}}', defaultMessage: '{count, plural, one {{count} update} other {{count} updates}}' },
})
const icons = { episode: SquarePlay, film: Film, chapter: BookOpen, rewatch: RotateCw, reread: BookMarked, update: History }
const kinds = Object.keys(labels) as Kind[]

const amount = (intl: IntlShape, kind: Kind, count: number) => intl.formatMessage(counts[kind], { count, progress: count })
const titleOf = (intl: IntlShape, record: RewindRecord) => record.title || intl.formatMessage({ id: 'Unknown title', defaultMessage: 'Unknown title' })
const join = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' · ')
const yearText = (intl: IntlShape, year: number) => intl.formatNumber(year, { useGrouping: false })
const titleKey = (row: RewindRecord) => row.uri ?? row.entry
const monthOf = (row: RewindRecord) => new Date(row.at).getMonth()

function unitName(intl: IntlShape, { kind, unit, number }: RewindRecord) {
  switch (unit ?? kind) {
    case 'film': return intl.formatMessage({ id: 'Movie', defaultMessage: 'Movie' })
    case 'episode': return number == null ? intl.formatMessage({ id: 'Episode', defaultMessage: 'Episode' })
      : intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number })
    case 'chapter': return number == null ? intl.formatMessage({ id: 'Chapter#jump to', defaultMessage: 'Chapter', description: 'jump to' })
      : intl.formatMessage({ id: 'Chapter {number}', defaultMessage: 'Chapter {number}' }, { number })
    case 'volume': return number == null ? intl.formatMessage({ id: 'Volume', defaultMessage: 'Volume' })
      : intl.formatMessage({ id: 'Volume {number}', defaultMessage: 'Volume {number}' }, { number })
    default: return number == null ? undefined : intl.formatNumber(number)
  }
}

function Records({ rows, showTitles = false }: { rows: RewindRecord[], showTitles?: boolean }) {
  const intl = useIntl()
  return (
    <Paged items={rows} size={40} label={intl.formatMessage(labels[rows[0]!.kind])}>
      {items => <ol className="records">{items.map(row => {
        const name = titleOf(intl, row)
        const event = join(
          row.kind === 'update' && intl.formatMessage({ id: 'Progress update', defaultMessage: 'Progress update' }),
          unitName(intl, row),
          row.imported && intl.formatMessage({ id: 'Imported', defaultMessage: 'Imported' }),
        )
        return (
          <li>
            <div>
              {showTitles && (row.uri
                ? <Link href={getRoutePath(Route.TITLE, { uri: row.uri, name: row.title })}><bdi>{name}</bdi></Link>
                : <strong><bdi>{name}</bdi></strong>)}
              <span>{event || amount(intl, row.kind, 1)}</span>
            </div>
            <time dateTime={new Date(row.at).toISOString()}>{intl.formatDate(row.at, { dateStyle: 'medium', timeStyle: 'short', calendar: 'gregory' })}</time>
          </li>
        )
      })}</ol>}
    </Paged>
  )
}

function Details({ rows, close }: { rows: RewindRecord[], close: () => void }) {
  const intl = useIntl()
  const first = rows[0]!
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog ref={dialog} aria-labelledby="rewind-title" onCancel={close} onClick={e => { if (e.target === e.currentTarget) close() }}>
      <div className="dialog-body">
        <div className="line">
          <h2 id="rewind-title"><bdi>{titleOf(intl, first)}</bdi></h2>
          <button className="close" aria-label={intl.formatMessage({ id: 'Close', defaultMessage: 'Close' })} onClick={close}><X aria-hidden="true"/></button>
        </div>
        <div className="line">
          <span>{amount(intl, first.kind, rows.length)}</span>
          {first.uri && <Link href={getRoutePath(Route.TITLE, { uri: first.uri, name: first.title })}>
            {intl.formatMessage({ id: 'More details', defaultMessage: 'More details' })}<ChevronRight aria-hidden="true" size={16}/>
          </Link>}
        </div>
        <Records rows={rows}/>
      </div>
    </dialog>
  )
}

function Year({ data: { year, records, firstAt } }: Pick<Props, 'data'>) {
  const intl = useIntl()
  const [picked, setPicked] = useState<Kind>()
  const [month, setMonth] = useState<number>()
  const [opened, setOpened] = useState<string>()
  const chart = useRef<HTMLDivElement>(null)
  const byKind = useMemo(() => Object.groupBy(records, r => r.kind), [records])
  const shown = kinds.filter(kind => (kind !== 'reread' && kind !== 'update') || byKind[kind])
  const kind = picked && shown.includes(picked) ? picked : shown.find(k => byKind[k])!
  const rows = byKind[kind] ?? []
  const months = Array.from({ length: 12 }, () => 0)
  const groups = new Map<string, RewindRecord[]>()
  for (const row of rows) {
    const index = monthOf(row)
    months[index] = months[index]! + 1
    if (month != null && month !== index) continue
    const key = titleKey(row)
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  const titles = [...groups.values()].sort((a, b) => b.length - a.length || b[0]!.at - a[0]!.at)
  const detail = opened == null ? undefined : groups.get(opened)
  const high = Math.max(...months)
  const peak = high && months.indexOf(high) === months.lastIndexOf(high) ? months.indexOf(high) : undefined
  const monthName = (index: number, format: 'short' | 'long' = 'long') =>
    intl.formatDate(new Date(year, index, 1), { month: format, calendar: 'gregory' })
  const short = months.map((_, i) => monthName(i, 'short'))
  const yours = intl.formatMessage({ id: 'Your titles', defaultMessage: 'Your titles' })
  const now = Date.now()

  if (byKind.update?.length === records.length) return (
    <div className="body">
      <h2>{intl.formatMessage(labels.update)}</h2>
      <Records rows={records} showTitles/>
    </div>
  )

  return (
    <div className="body">
      <div className="filters" data-extra={shown.length > 4}>
        {shown.map(key => {
          const Icon = icons[key]
          return (
            <button key={key} aria-pressed={key === kind} onClick={() => { setPicked(key); setMonth(undefined) }}>
              <strong>{intl.formatNumber(byKind[key]?.length ?? 0)}</strong>
              <span><Icon aria-hidden="true" size={16}/>{intl.formatMessage(labels[key])}</span>
            </button>
          )
        })}
      </div>
      <div className="line" aria-live="polite">
        <h2>{join(intl.formatMessage(labels[kind]), intl.formatMessage({ id: 'By month', defaultMessage: 'By month' }))}</h2>
        <span>{peak != null ? join(intl.formatMessage({ id: 'Peak', defaultMessage: 'Peak' }), `${monthName(peak)} (${intl.formatNumber(high)})`)
          : amount(intl, kind, rows.length)}</span>
      </div>
      <div className="months" data-compact={high < 1000 && short.every(name => name.length <= 3)} role="group" aria-label={intl.formatMessage({ id: 'Month', defaultMessage: 'Month' })} ref={chart}>
        {months.map((count, i) => {
          const before = firstAt != null && new Date(year, i + 1, 1).getTime() <= firstAt
          const future = !count && new Date(year, i, 1).getTime() > now
          const value = before ? intl.formatMessage({ id: 'Before first record', defaultMessage: 'Before first record' })
            : future ? undefined : amount(intl, kind, count)
          const label = join(monthName(i), value)
          return (
            <button key={i} disabled={before || future} aria-pressed={month === i}
              aria-label={label} title={label} className={peak === i ? 'peak' : before ? 'unknown' : undefined}
              onClick={() => setMonth(i === month ? undefined : i)}>
              <span className="axis">
                <span className="bar" style={{ height: high ? `${count * 100 / high}%` : '0%' }}>
                  {!before && !future && <b>{intl.formatNumber(count)}</b>}
                </span>
              </span>
              <span className="month">{short[i]}</span>
            </button>
          )
        })}
      </div>
      <div className="line" aria-live="polite">
        {month == null ? <>
          <h2>{yours}</h2>
          <span>{intl.formatMessage({ id: '{count, plural, one {{count} title} other {{count} titles}}', defaultMessage: '{count, plural, one {{count} title} other {{count} titles}}' }, { count: titles.length })}</span>
        </> : <>
          <h2>{join(monthName(month), amount(intl, kind, months[month]!))}</h2>
          <button className="all" onClick={() => { chart.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus(); setMonth(undefined) }}>
            {intl.formatMessage({ id: 'All months', defaultMessage: 'All months' })}
          </button>
        </>}
      </div>
      {!titles.length ? <p>{intl.formatMessage({ id: 'No items match these filters.', defaultMessage: 'No items match these filters.' })}</p>
        : <Paged key={`${kind}:${month}`} items={titles} size={40} label={yours}>
          {items => <div className="titles">{items.map(group => {
            const row = group[0]!
            const name = titleOf(intl, row)
            const unit = kind === 'rewatch' && row.unit && unitName(intl, { ...row, number: undefined })
            return (
              <button key={titleKey(row)} aria-haspopup="dialog" onClick={() => setOpened(titleKey(row))}>
                <CachedCover url={row.cover} title={name}/>
                <strong><bdi>{name}</bdi></strong>
                <span>{join(unit, amount(intl, kind, group.length))}</span>
              </button>
            )
          })}</div>}
        </Paged>}
      {detail && <Details rows={detail} close={() => setOpened(undefined)}/>}
    </div>
  )
}

export function RewindView({ data, onYear }: Props) {
  const intl = useIntl()
  const { years, year, records, firstAt } = data
  const rows = useMemo(() => [...records].sort((a, b) => b.at - a.at), [records])
  const first = rows.at(-1)
  const latest = rows[0]
  const start = firstAt != null && new Date(firstAt).getFullYear() === year ? firstAt : first?.at
  const other = years.find(y => y !== year)
  const art = rows.find(row => row.cover)
  const date = (at: number) => intl.formatDate(at, { month: 'short', day: 'numeric', calendar: 'gregory' })
  const picker = (
    <select aria-label={intl.formatMessage({ id: 'Year', defaultMessage: 'Year' })} value={year} onChange={event => onYear(Number(event.currentTarget.value))}>
      {years.map(y => <option key={y} value={y}>{yearText(intl, y)}</option>)}
    </select>
  )
  return (
    <section css={style}>
      {start != null && latest ? <>
        <div className="hero">
          {art && <div aria-hidden="true" className="art"><CachedCover url={art.cover} title={titleOf(intl, art)}/></div>}
          <div className="line">
            <span className="private"><LockKeyhole aria-hidden="true" size={15}/>{intl.formatMessage({ id: 'Only you', defaultMessage: 'Only you' })}</span>
            {picker}
          </div>
          <h2><Rewind aria-hidden="true" fill="currentColor"/>{yearText(intl, year)}</h2>
          <p>{join(
            intl.formatMessage({ id: 'First record {date}', defaultMessage: 'First record {date}' }, { date: date(start) }),
            date(latest.at) !== date(start) && intl.formatMessage({ id: 'Through {date}', defaultMessage: 'Through {date}' }, { date: date(latest.at) }),
          )}</p>
        </div>
        <Year key={year} data={{ years, year, firstAt: firstAt ?? start, records: rows }}/>
      </> : <>
        <div className="picker">{picker}</div>
        <div className="empty">
          <Rewind aria-hidden="true" fill="currentColor"/>
          <h2>{intl.formatMessage({ id: 'No saved activity for {year}', defaultMessage: 'No saved activity for {year}' }, { year: yearText(intl, year) })}</h2>
          {other != null && <button onClick={() => onYear(other)}>
            {intl.formatMessage({ id: 'View {year}', defaultMessage: 'View {year}' }, { year: yearText(intl, other) })}<ChevronRight size={18} aria-hidden="true"/>
          </button>}
        </div>
      </>}
    </section>
  )
}
