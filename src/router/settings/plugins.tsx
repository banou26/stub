import type { PluginSettingField, PluginValues } from '../../plugin-api'

import { css } from '@emotion/react'
import { useEffect, useId, useState } from 'preact/hooks'
import { defineMessages, useIntl } from 'react-intl'

import { joinFacts, NAME_LIST } from '../../i18n'
import { loadPluginValues } from '../../plugin-list'
import { addPlugins, configurePlugin, disablePlugin, installPlugin, onPluginsChange, pluginStatuses, type PluginStatus } from '../../plugins'
import { typedPluginUri } from '../../utils/plugin-links'
import { pluginName } from '../../utils/use-plugin-statuses'
import { PluginPanel } from './plugin-panel'

const style = css`
  container: plugins / inline-size;

  .row.plugin {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 0.6rem 1.2rem;
  }

  .row.plugin + .row.plugin { border-block-start: 1px solid var(--settings-line); }
  .plugin-actions { display: flex; flex-wrap: wrap; gap: 0.8rem; justify-content: flex-end; }
  .plugin-actions button { overflow-wrap: anywhere; }
  @container plugins (max-width: 52rem) {
    .row.plugin:has(.plugin-actions) { grid-template-columns: minmax(0, 1fr) auto; }
    .row.plugin .plugin-actions { grid-column: 1 / -1; }
  }

  .plugin .info {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    min-width: 0;
  }

  .plugin .name { font-size: 1.4rem; font-weight: 600; color: var(--stub-text, #fff); overflow-wrap: anywhere; }
  .plugin .meta { font-size: 1.25rem; color: var(--settings-muted); overflow-wrap: anywhere; }
  .plugin .uri { font-family: monospace; }

  .pill {
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    font-size: 1.2rem;
    font-weight: 500;
    overflow-wrap: anywhere;
    color: var(--tone);
  }

  .pill[data-state='connected'] { --tone: #4ade80; }
  .pill[data-state='connecting'] { --tone: #fbbf24; }
  .pill[data-state='error'] { --tone: #f87171; }

  .dot {
    flex: none;
    width: 0.6rem;
    height: 0.6rem;
    border-radius: 50%;
    background: var(--tone);
  }

  button.small { padding: 0.4rem 1rem; font-size: 1.3rem; }

  .row.plugin p.failure {
    grid-column: 1 / -1;
    color: var(--stub-error, #f87171);
    font-size: 1.3rem;
  }

  .plugin form {
    grid-column: 1 / -1;
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
    max-width: 52rem;
  }

  .plugin form label {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    font-size: 1.3rem;
    font-weight: 500;
    color: var(--settings-muted);
    overflow-wrap: anywhere;
  }

  .plugin form input {
    min-width: 0;
    height: 3.6rem;
    padding: 0 0.8rem;
    border: 1px solid var(--stub-line, rgba(255, 255, 255, 0.15));
    border-radius: 0.6rem;
    background: var(--stub-control, rgba(255, 255, 255, 0.04));
    color: var(--stub-text, #fff);
    font: inherit;
    font-size: 1.4rem;
    outline: none;
  }

  .plugin form input:focus { border-color: var(--stub-muted, rgba(255, 255, 255, 0.5)); }
  .plugin form button { align-self: flex-start; }
  .plugin form button[aria-disabled='true'] { opacity: 0.6; cursor: default; }

  /* on a phone the pill goes under the address, so Remove stays at the end of every row */
  @container plugins (max-width: 44rem) {
    .row.plugin { grid-template-columns: minmax(0, 1fr) auto; }
    .row.plugin .pill { grid-column: 1; grid-row: 2; justify-self: start; }
    .row.plugin > button { grid-column: 2; grid-row: 1 / span 2; }
  }

  .row.empty {
    font-size: 1.3rem;
    color: var(--settings-muted);
  }

  .row.add {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    gap: 1.2rem var(--settings-pad);
    border-block-start: 1px solid var(--settings-line);
  }

  .by-address { flex: 1 1 32rem; min-width: 0; display: flex; flex-direction: column; gap: 0.6rem; }
  .by-address label { font-size: 1.3rem; font-weight: 500; color: var(--settings-muted); }

  .group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    padding: 0.4rem;
    border: 1px solid var(--stub-line, rgba(255, 255, 255, 0.15));
    border-radius: 0.6rem;
    background: var(--stub-control, rgba(255, 255, 255, 0.04));
    transition: border-color 0.15s;
  }

  .group:focus-within { border-color: var(--stub-muted, rgba(255, 255, 255, 0.5)); }
  .group.invalid, .group.invalid:focus-within { border-color: #f87171; }

  /* the input takes the row and the button only its width; once wrapped, alone on its row, the button takes all of it */
  .group input {
    flex: 1000 1 18rem;
    min-width: 0;
    height: 3.2rem;
    padding: 0 0.8rem;
    border: none;
    background: none;
    color: var(--stub-text, #fff);
    font-family: ui-monospace, monospace;
    font-size: 1.4rem;
    outline: none;
  }

  .group input::placeholder { color: var(--settings-muted); }

  /* a minimum width, so Adding... does not widen it under the pointer */
  .group button {
    flex: 1 0 auto;
    height: 3.2rem;
    min-width: 9.6rem;
    padding: 0 1.4rem;
    border-radius: 0.4rem;
    background: var(--stub-hover, rgba(255, 255, 255, 0.12));
    color: var(--stub-text, #fff);
  }

  .group button:hover:not(:disabled) { background: var(--stub-hover, rgba(255, 255, 255, 0.2)); }
  .group button:focus-visible { outline: 2px solid var(--stub-text, rgba(255, 255, 255, 0.8)); outline-offset: 0; }

  .by-address .note { font-size: 1.35rem; overflow-wrap: anywhere; }
`

const STATE_LABEL = defineMessages<PluginStatus['state']>({
  connected: { id: 'Connected#state of an added source', defaultMessage: 'Connected', description: 'state of an added source' },
  connecting: { id: 'Connecting#state of an added source', defaultMessage: 'Connecting', description: 'state of an added source' },
  error: { id: 'Error#state of an added source', defaultMessage: 'Error', description: 'state of an added source' },
})

// an address's own form, the same in every language
const ADDRESS_EXAMPLE = 'npm:@scope/package'

// Preact's types tell its input apart by a literal `type`, so a union of them only checks through a cast
const INPUT_TYPE = { text: 'text', url: 'url', secret: 'password' }

/** What a package asks the viewer for. A field left empty is not kept, which is how a required one reads as missing. */
const PluginForm = ({ uri, name, fields }: { uri: string, name: string, fields: PluginSettingField[] }) => {
  const intl = useIntl()
  const [saved, setSaved] = useState(() => loadPluginValues(uri))
  // what was typed since the last save alone, so a value another site saved reaches every other field
  const [draft, setDraft] = useState<PluginValues>({})
  const shown = { ...saved, ...draft }
  const entered = Object.fromEntries(fields.flatMap(({ key }) => shown[key]?.trim() ? [[key, shown[key].trim()]] : []))
  const changed = fields.some(({ key }) => entered[key] !== saved[key])
  const missing = fields.filter(field => field.required && !saved[field.key]).map(field => field.label)

  // re-read on subscribe, as the section does: what arrived since the first render told nobody here
  useEffect(() => {
    const follow = () => setSaved(loadPluginValues(uri))
    follow()
    return onPluginsChange(follow)
  }, [uri])

  const onSave = (event: Event) => {
    event.preventDefault()
    if (!changed) return
    setSaved(entered)
    setDraft({})
    // what differs from what this form shows, and no more: its other fields may be behind this browser's copy
    void configurePlugin(uri, Object.fromEntries(Object.keys({ ...saved, ...entered }).filter(key => entered[key] !== saved[key]).map(key => [key, entered[key] ?? null])))
  }

  // aria-disabled, so the press that saves leaves the focus on the button
  return (
    <form onSubmit={onSave}>
      {fields.map(({ key, label, kind, required }) => (
        <label key={key}>
          {label}
          <input
            type={INPUT_TYPE[kind] as 'text'}
            autoComplete={kind === 'secret' ? 'new-password' : 'off'}
            spellcheck={false}
            aria-required={required ? true : undefined}
            value={shown[key] ?? ''}
            onInput={event => setDraft({ ...draft, [key]: (event.target as HTMLInputElement).value })}
          />
        </label>
      ))}
      {missing.length ? <p className="failure">{intl.formatMessage({ id: 'Required: {fields}', defaultMessage: 'Required: {fields}' }, { fields: intl.formatList(missing, NAME_LIST) })}</p> : undefined}
      <button type="submit" className="secondary small" aria-label={intl.formatMessage({ id: 'Save {name} settings', defaultMessage: 'Save {name} settings' }, { name })} aria-disabled={changed ? undefined : true}>
        {intl.formatMessage({ id: 'Save', defaultMessage: 'Save' })}
      </button>
    </form>
  )
}

const PluginRow = ({ plugin, onRemove }: { plugin: PluginStatus, onRemove: () => void }) => {
  const intl = useIntl()
  const [retrying, setRetrying] = useState(false)
  const retry = async () => {
    setRetrying(true)
    try { await installPlugin(plugin.uri) } catch { /* keep the existing error and Retry available */ }
    finally { setRetrying(false) }
  }
  const sources = plugin.sources ?? []
  const name = pluginName(intl, plugin)
  const temporary = plugin.temporary ? intl.formatMessage({ id: 'Temporary', defaultMessage: 'Temporary' }) : undefined
  // a package may register a family of sources, and some of them and not others
  const facts = joinFacts([
    temporary,
    sources.length > 1 ? intl.formatMessage({ id: '{count, plural, one {{count} source} other {{count} sources}}', defaultMessage: '{count, plural, one {{count} source} other {{count} sources}}' }, { count: sources.length }) : undefined,
    plugin.rejected?.length ? intl.formatMessage({ id: '{count, plural, one {{count} unavailable} other {{count} unavailable}}', defaultMessage: '{count, plural, one {{count} unavailable} other {{count} unavailable}}' }, { count: plugin.rejected.length }) : undefined,
  ])
  const counts = facts && ` · ${facts}`
  const remove = (
    <button type="button" className="secondary small" aria-label={intl.formatMessage({ id: 'Remove {name}', defaultMessage: 'Remove {name}' }, { name })} onClick={onRemove}>
      {intl.formatMessage({ id: 'Remove', defaultMessage: 'Remove' })}
    </button>
  )
  return (
    <li className="row plugin" data-plugin={plugin.uri}>
      <div className="info">
        <span className="name">{name}</span>
        {/* until it registers, the name above is the address already */}
        {sources.length
          ? (
            <span className="meta">
              <span className="uri">{plugin.uri}</span>
              {counts}
            </span>
          )
          : temporary && <span className="meta">{temporary}</span>}
      </div>
      <span className="pill" data-state={plugin.state}><span className="dot" aria-hidden="true"/>{intl.formatMessage(STATE_LABEL[plugin.state])}</span>
      {plugin.state === 'error' && !plugin.temporary ? (
        <div className="plugin-actions">
          <button type="button" className="secondary small" disabled={retrying} onClick={() => void retry()}>
            {intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}
          </button>
          {remove}
        </div>
      ) : plugin.state === 'connected' && plugin.hasSettingsPanel ? (
        <div className="plugin-actions">
          <PluginPanel uri={plugin.uri} name={name}/>
          {remove}
        </div>
      ) : remove}
      {plugin.state === 'error' ? <p className="failure">{intl.formatMessage({ id: 'Could not connect to this source.', defaultMessage: 'Could not connect to this source.' })}</p> : undefined}
      {plugin.settings?.length ? <PluginForm uri={plugin.uri} name={name} fields={plugin.settings}/> : undefined}
    </li>
  )
}

/** The packages the viewer added, each with its state and settings, and the two ways to add more. */
export const PluginsSection = () => {
  const intl = useIntl()
  const [plugins, setPlugins] = useState<PluginStatus[]>(pluginStatuses)
  const [uri, setUri] = useState('')
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState('')
  const id = useId()
  const refresh = () => setPlugins(pluginStatuses())

  // Re-read on subscribe, not just on notify: a plugin whose frame is already warm connects before the effect subscribes, leaving a connected source stuck reading "connecting"
  useEffect(() => {
    refresh()
    return onPluginsChange(refresh)
  }, [])

  const onAdd = (event: Event) => {
    event.preventDefault()
    const address = typedPluginUri(uri)
    if (!address || adding) return
    setAdding(true)
    setAddError('')
    installPlugin(address)
      // null is the viewer declining FKN's confirm, which keeps the address to try again
      .then(installed => { if (installed) setUri('') })
      .catch(error => {
        console.warn(`Source '${address}' could not be added:`, error)
        setAddError(intl.formatMessage({ id: 'Could not add this source. Check the address.', defaultMessage: 'Could not add this source. Check the address.' }))
      })
      .finally(() => {
        setAdding(false)
        refresh()
      })
  }

  return (
    <div css={style}>
      <div className="rows">
        {plugins.length
          ? (
            <ul>
              {plugins.map(plugin => <PluginRow key={plugin.uri} plugin={plugin} onRemove={() => { void disablePlugin(plugin.uri).then(refresh) }}/>)}
            </ul>
          )
          : <p className="row empty">{intl.formatMessage({ id: 'No sources added yet.', defaultMessage: 'No sources added yet.' })}</p>}
        <div className="row add">
          <button type="button" onClick={() => { void addPlugins().finally(refresh) }}>{intl.formatMessage({ id: 'Browse sources', defaultMessage: 'Browse sources' })}</button>
          <form className="by-address" onSubmit={onAdd}>
            <label for={`${id}-address`}>{intl.formatMessage({ id: 'Or add one by its address', defaultMessage: 'Or add one by its address' })}</label>
            <div className={`group${addError ? ' invalid' : ''}`}>
              <input
                id={`${id}-address`}
                type="text"
                autoComplete="off"
                spellcheck={false}
                placeholder={ADDRESS_EXAMPLE}
                aria-invalid={addError ? true : undefined}
                aria-describedby={`${id}-error`}
                value={uri}
                onInput={event => setUri((event.target as HTMLInputElement).value)}
              />
              <button type="submit" disabled={adding}>
                {adding ? intl.formatMessage({ id: 'Adding...', defaultMessage: 'Adding...' }) : intl.formatMessage({ id: 'Add', defaultMessage: 'Add' })}
              </button>
            </div>
            {/* always mounted, empty until there is an error: an alert inserted with its text is not announced by every screen reader */}
            <p className="note error" id={`${id}-error`} role="alert">{addError}</p>
          </form>
        </div>
      </div>
    </div>
  )
}
