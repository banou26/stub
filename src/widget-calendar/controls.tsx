import type { IntlShape, MessageDescriptor } from 'react-intl'
import type { Preferences, WidgetCategory, WidgetStatus } from './preferences'

import { CalendarDays, List, SlidersHorizontal, X } from 'lucide-react'
import { useState } from 'preact/hooks'
import { defineMessages, useIntl } from 'react-intl'

import { joinFacts, NAME_LIST } from '../i18n'
import { addDays, dateOf } from '../router/calendar/model'
import { EITHER, TERMS } from '../tracking/terms'
import { CATEGORIES, MAX_DAYS, savePreferences, STATUSES, validCustom, windowOf } from './preferences'
import { barStyle, editorStyle } from './style'

const categories = defineMessages({
  ANIME: { id: 'Anime#category', defaultMessage: 'Anime', description: 'category' },
  MANGA: { id: 'Manga#category', defaultMessage: 'Manga', description: 'category' },
  WEBTOONS: { id: 'Webtoons#category', defaultMessage: 'Webtoons', description: 'category' },
  MOVIE: { id: 'Movies#category', defaultMessage: 'Movies', description: 'category' },
  SERIES: { id: 'Series#category', defaultMessage: 'Series', description: 'category' },
})

const ranges = defineMessages({
  today: { id: 'Today', defaultMessage: 'Today' },
  days: { id: '7 days', defaultMessage: '7 days' },
  week: { id: 'This week', defaultMessage: 'This week' },
  month: { id: 'This month', defaultMessage: 'This month' },
  custom: { id: 'Custom', defaultMessage: 'Custom' },
})

const words = defineMessages({
  all: { id: 'All#list status', defaultMessage: 'All', description: 'list status' },
  listed: { id: 'My list', defaultMessage: 'My list' },
  category: { id: 'Category', defaultMessage: 'Category' },
  status: { id: 'Status', defaultMessage: 'Status' },
  settings: { id: 'Settings', defaultMessage: 'Settings' },
  view: { id: 'View', defaultMessage: 'View' },
  rows: { id: 'Rows', defaultMessage: 'Rows' },
  calendar: { id: 'Calendar', defaultMessage: 'Calendar' },
})

const LAYOUTS = ['rows', 'calendar'] as const

const statusWords = (selected: readonly WidgetCategory[]) => {
  const books = selected.some(value => value === 'MANGA' || value === 'WEBTOONS')
  const videos = selected.some(value => value !== 'MANGA' && value !== 'WEBTOONS')
  const terms = books && videos ? EITHER : TERMS[books ? 'BOOK' : 'VIDEO'].statuses
  return (value: WidgetStatus): MessageDescriptor =>
    value === 'ALL' ? words.all : value === 'LISTED' ? words.listed : terms[value]!
}

const toggle = <T,>(selected: readonly T[], value: T) =>
  selected.includes(value) ? selected.filter(item => item !== value) : [...selected, value]

const summary = (intl: IntlShape, { statuses, categories: selected }: Preferences) => {
  const label = statusWords(selected)
  return joinFacts([
    intl.formatList(selected.map(value => intl.formatMessage(categories[value])), NAME_LIST),
    intl.formatList(statuses.map(value => intl.formatMessage(label(value))), NAME_LIST),
  ])
}

/**
 * The range as the bar names it: a preset by its own name, a custom range by its two dates. Intl's own range format
 * puts an en dash between them in English, so the two ends are written apart.
 */
const rangeText = (intl: IntlShape, { range }: Preferences, now: number) => {
  if (typeof range !== 'object') return intl.formatMessage(ranges[range])
  const { start, end } = windowOf(range, now)
  const year = new Date(start).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric'
  const date = (day: number) => intl.formatDate(day, { month: 'short', day: 'numeric', year })
  return `${date(start)} - ${date(addDays(end, -1))}`
}

type Props = { value: Preferences, now: number, edit: (open: boolean) => void, views: boolean }

/**
 * The settings, as a draft so that changing several filters or typing a date starts one round of lookups. Rows or
 * Calendar is offered with `views`, where the small month fits: elsewhere the choice would change nothing drawn.
 */
export const Editor = ({ value, now, edit, views }: Props) => {
  const intl = useIntl()
  const [draft, setDraft] = useState(value)
  const { range, categories: selected, statuses } = draft
  const label = statusWords(selected)
  const custom = typeof range === 'object'
  const valid = !custom || validCustom(range)
  const choose = (status: WidgetStatus) => {
    const tabs = statuses.filter(value => value !== 'ALL' && value !== 'LISTED')
    setDraft({ ...draft, statuses: status === 'ALL' || status === 'LISTED' ? [status] : toggle<WidgetStatus>(tabs, status) })
  }
  const finish = (next?: Preferences) => {
    savePreferences(next)
    edit(false)
  }
  return (
    <div className="editor" css={editorStyle} onKeyDown={event => { if (event.key === 'Escape') edit(false) }}>
      <div className="actions">
        <button type="button" className="cancel" onClick={() => edit(false)} aria-label={intl.formatMessage({ id: 'Cancel', defaultMessage: 'Cancel' })}><X size={18} aria-hidden="true"/></button>
        <button type="button" onClick={() => finish()}>{intl.formatMessage({ id: 'Reset', defaultMessage: 'Reset' })}</button>
        <button type="button" className="save" onClick={() => finish(draft)} disabled={!selected.length || !statuses.length || !valid}>
          {intl.formatMessage({ id: 'Save', defaultMessage: 'Save' })}
        </button>
      </div>
      <div className="fields">
        <fieldset>
          <legend>{intl.formatMessage(words.category)}</legend>
          <div className="options">
            {CATEGORIES.map(item => (
              <button type="button" key={item} aria-pressed={selected.includes(item)}
                onClick={() => setDraft({ ...draft, categories: toggle(selected, item) })}>
                {intl.formatMessage(categories[item])}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>{intl.formatMessage(words.status)}</legend>
          <div className="options">
            {STATUSES.map(item => (
              <button key={item} type="button" aria-pressed={statuses.includes(item)} onClick={() => choose(item)}>
                {intl.formatMessage(label(item))}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>{intl.formatMessage({ id: 'Date range', defaultMessage: 'Date range' })}</legend>
          <div className="options">
            {(['today', 'days', 'week', 'month', 'custom'] as const).map(item => (
              <button key={item} type="button" aria-pressed={item === 'custom' ? custom : item === range} onClick={() => {
                if (item !== 'custom') setDraft({ ...draft, range: item })
                else if (!custom) {
                  const { start, end } = windowOf(range, now)
                  setDraft({ ...draft, range: { from: dateOf(start), to: dateOf(addDays(end, -1)) } })
                }
              }}>{intl.formatMessage(ranges[item])}</button>
            ))}
          </div>
          {custom && (
            <div className="dates">
              <label>
                {intl.formatMessage({ id: 'Start date', defaultMessage: 'Start date' })}
                <input type="date" required min="1902-01-01" max="2037-12-31" value={range.from}
                  onInput={event => setDraft({ ...draft, range: { ...range, from: event.currentTarget.value } })}/>
              </label>
              <label>
                {intl.formatMessage({ id: 'End date', defaultMessage: 'End date' })}
                <input type="date" required min={range.from || '1902-01-01'} max="2037-12-31" value={range.to}
                  onInput={event => setDraft({ ...draft, range: { ...range, to: event.currentTarget.value } })}/>
              </label>
              {!valid && <span role="alert">{intl.formatMessage({ id: 'Choose 1 to {max} days.', defaultMessage: 'Choose 1 to {max} days.' }, { max: MAX_DAYS })}</span>}
            </div>
          )}
        </fieldset>
        {views && (
          <fieldset>
            <legend>{intl.formatMessage(words.view)}</legend>
            <div className="options">
              {LAYOUTS.map(layout => (
                <button key={layout} type="button" aria-pressed={draft.layout === layout} onClick={() => setDraft({ ...draft, layout })}>
                  {intl.formatMessage(words[layout])}
                </button>
              ))}
            </div>
          </fieldset>
        )}
      </div>
    </div>
  )
}

/**
 * The bar over the list: the settings button, named by the range and the filters, and with `views` the Rows and
 * Calendar switch, which saves at once.
 */
export const Bar = ({ value, now, edit, views }: Props) => {
  const intl = useIntl()
  const label = summary(intl, value)
  const name = intl.formatMessage(words.settings)
  return (
    <div className="bar" css={barStyle}>
      <button type="button" className="settings" aria-label={name} aria-describedby="selection" title={name} onClick={() => edit(true)}>
        <SlidersHorizontal size={18} aria-hidden="true"/>
        <span id="selection">
          <strong>{rangeText(intl, value, now)}</strong>
          <small title={label}>{label}</small>
        </span>
      </button>
      {views && (
        <div className="views" role="group" aria-label={intl.formatMessage(words.view)}>
          {LAYOUTS.map(layout => {
            const Icon = layout === 'rows' ? List : CalendarDays
            const text = intl.formatMessage(words[layout])
            return (
              <button key={layout} type="button" title={text} aria-label={text} aria-pressed={layout === value.layout}
                onClick={() => { if (value.layout !== layout) savePreferences({ ...value, layout }) }}>
                <Icon size={17} aria-hidden="true"/><span>{text}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
