import type { Palette, Theme } from '../../utils/appearance'

import { css } from '@emotion/react'
import { Check, Download, Upload } from 'lucide-react'
import { useSyncExternalStore } from 'preact/compat'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { useTheme } from '../../components/builtin-appearance'
import { downloadFile } from '../../utils/download-file'
import { accountGeneration } from '../../interfaces/navigation'
import { colorsOf, MAX_SIZE, MIN_SIZE, parsePalette, readSize, saveSize, saveTheme, SIZE_STEP, watchSize } from '../../utils/appearance'

const style = css`
  .palettes {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(14rem, 100%), 1fr));
    gap: .65rem;
  }
  .palette {
    display: flex;
    align-items: center;
    gap: .7rem;
    position: relative;
    min-height: 4.2rem;
    padding: .55rem .8rem;
    cursor: pointer;
    font-size: 1.3rem;
    overflow-wrap: anywhere;
    border: 1px solid var(--settings-line);
    border-radius: .7rem;
    background: var(--stub-control, #ffffff06);
  }
  .palette:hover { border-color: var(--settings-muted); }
  .palette:has(:checked) { border-color: var(--settings-accent); background: var(--stub-tint, #ff884215); }
  .palette input {
    margin: 0;
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }
  .palette > span:not(.swatch) { min-width: 0; }
  .palette:has(:focus-visible) { outline: 2px solid var(--settings-accent); outline-offset: 2px; }
  .palette svg { flex: none; color: var(--settings-accent); margin-inline-start: auto; }
  .swatch {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 3.6rem;
    height: 2.5rem;
    gap: .3rem;
    border-radius: .5rem;
    box-shadow: inset 0 0 0 1px #8886;
  }
  .swatch span { width: 1.05rem; height: 1.05rem; border-radius: 50%; }
  .tools, .size { display: flex; flex-wrap: wrap; align-items: center; gap: .8rem; }
  .tools { justify-content: space-between; margin-block-end: .4rem; }
  .size input { min-width: min(100%, 12rem); flex: 1 1 12rem; height: 3.2rem; accent-color: var(--settings-accent); }
  output { font-variant-numeric: tabular-nums; min-width: 5ch; text-align: end; }
  dialog {
    position: fixed;
    inset: 0;
    margin: auto;
    width: min(360px, calc(100vw - 32px));
    max-height: calc(100dvh - 32px);
    overflow: auto;
    padding: 20px;
    border: 1px solid var(--settings-line);
    border-radius: 14px;
    background: var(--settings-panel);
    color: var(--stub-text, white);
    font-size: 16px;
  }
  dialog::backdrop { background: #0008; }
  dialog .tools { margin-block-end: 18px; }
  dialog .actions { justify-content: end; }
  dialog button { font-size: 14px; padding: 8px 14px; min-height: 40px; }
  dialog .keep { background: var(--settings-accent); color: var(--stub-on-accent, #171719); }
`

const exportColors = (colors: Palette) =>
  downloadFile('stub-colors.json', new Blob([JSON.stringify(colors, null, 2)], { type: 'application/json' }))

const confirmSeconds = 15

const SizeDialog = ({ size, finish }: { size: number, finish: (keep: boolean) => void }) => {
  const intl = useIntl()
  const title = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const [remaining, setRemaining] = useState(confirmSeconds)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    document.documentElement.style.setProperty('--stub-preview-size', String(size / 100))
    const deadline = Date.now() + confirmSeconds * 1000
    const cancel = () => finish(false)
    const timer = setInterval(() => {
      const seconds = Math.ceil((deadline - Date.now()) / 1000)
      if (seconds <= 0) cancel()
      else setRemaining(seconds)
    }, 1000)
    window.addEventListener('pagehide', cancel)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pagehide', cancel)
      document.documentElement.style.removeProperty('--stub-preview-size')
      dialog.close()
    }
  }, [])
  return (
    <dialog ref={ref} aria-labelledby={title} onCancel={event => { event.preventDefault(); finish(false) }}>
      <div className="tools">
        <h3 id={title}>{intl.formatMessage({ id: 'Keep this size?', defaultMessage: 'Keep this size?' })}</h3>
        <span role="timer">{remaining}</span>
      </div>
      <div className="actions">
        <button type="button" onClick={() => finish(false)}>{intl.formatMessage({ id: 'Revert', defaultMessage: 'Revert' })}</button>
        <button type="button" className="keep" onClick={() => finish(true)}>{intl.formatMessage({ id: 'Keep', defaultMessage: 'Keep' })}</button>
      </div>
    </dialog>
  )
}

const SizeSetting = ({ saved }: { saved: number }) => {
  const intl = useIntl()
  const id = useId()
  const [size, setSize] = useState(saved)
  const percent = intl.formatNumber(size / 100, { style: 'percent' })
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState(false)
  const change = (value: number) => {
    setError(false)
    setSize(value)
    try { saveSize(value) } catch { setSize(saved); setError(true) }
  }
  return (
    <div className="row">
      <h3><label for={id}>{intl.formatMessage({ id: 'Interface size', defaultMessage: 'Interface size' })}</label></h3>
      <div className="size">
        <input type="range" id={id} min={MIN_SIZE} max={MAX_SIZE} step={SIZE_STEP} value={size} aria-valuetext={percent}
          onInput={event => setSize(Number(event.currentTarget.value))}/>
        <output for={id} dir="ltr">{percent}</output>
        <div className="actions">
          <button type="button" className="secondary" disabled={saved === 100 && size === 100} onClick={() => change(100)}>
            {intl.formatMessage({ id: 'Reset', defaultMessage: 'Reset' })}
          </button>
          <button type="button" disabled={size === saved} onClick={() => setConfirm(true)}>
            {intl.formatMessage({ id: 'Try size', defaultMessage: 'Try size' })}
          </button>
        </div>
      </div>
      {error && <span role="alert">{intl.formatMessage({ id: 'Not saved.', defaultMessage: 'Not saved.' })}</span>}
      {confirm && <SizeDialog size={size} finish={keep => {
        setConfirm(false)
        if (keep) change(size)
        else setSize(saved)
      }}/>}
    </div>
  )
}

const DisplaySettings = () => {
  const intl = useIntl()
  const group = useId()
  const { choice, colors, light } = useTheme()
  const saved = useSyncExternalStore(watchSize, readSize)
  const input = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const [error, setError] = useState('')
  useEffect(() => () => { request.current++ }, [])
  const change = (next: Theme) => {
    request.current++
    setError('')
    try { saveTheme(next) } catch { setError(intl.formatMessage({ id: 'Not saved.', defaultMessage: 'Not saved.' })) }
  }
  const importColors = async (file: File) => {
    const generation = accountGeneration()
    const attempt = ++request.current
    let custom: Palette | undefined
    try {
      if (file.size <= 4096) custom = parsePalette(JSON.parse(await file.text()))
    } catch { /* A file can become unavailable after it is picked. */ }
    if (attempt !== request.current || generation !== accountGeneration()) return
    if (custom) change({ name: 'custom', custom })
    else setError(intl.formatMessage({ id: 'Check the color file and contrast.', defaultMessage: 'Check the color file and contrast.' }))
  }
  const names: Record<Theme['name'], string> = {
    dark: intl.formatMessage({ id: 'Dark', defaultMessage: 'Dark' }),
    light: intl.formatMessage({ id: 'Light', defaultMessage: 'Light' }),
    system: intl.formatMessage({ id: 'System', defaultMessage: 'System' }),
    classic: intl.formatMessage({ id: 'Classic', defaultMessage: 'Classic' }),
    dracula: 'Dracula',
    mocha: 'Mocha',
    gruvbox: 'Gruvbox',
    custom: intl.formatMessage({ id: 'Custom', defaultMessage: 'Custom' }),
  }
  return (
    <div className="rows" css={style} data-appearance="">
      <div className="row">
        <div className="tools">
          <h3 id={group}>{intl.formatMessage({ id: 'Color theme', defaultMessage: 'Color theme' })}</h3>
          <div className="actions">
            <input hidden data-colors="" ref={input} type="file" accept=".json,application/json" onChange={event => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (file) void importColors(file)
            }}/>
            <button type="button" className="secondary" onClick={() => input.current?.click()}>
              <Upload size={15} aria-hidden="true"/>{intl.formatMessage({ id: 'Import colors', defaultMessage: 'Import colors' })}
            </button>
            <button type="button" className="secondary" onClick={() => exportColors(colors)}>
              <Download size={15} aria-hidden="true"/>{intl.formatMessage({ id: 'Export colors', defaultMessage: 'Export colors' })}
            </button>
          </div>
        </div>
        <div className="palettes" role="radiogroup" aria-labelledby={group}>
          {(Object.keys(names) as Theme['name'][]).map(name => {
            if (name === 'custom' && !choice.custom) return null
            const sample = colorsOf({ name, custom: choice.custom }, light)
            return (
              <label className="palette" key={name}>
                <input type="radio" name={group} checked={choice.name === name} onChange={() => change({ ...choice, name })}/>
                <span className="swatch" aria-hidden="true" style={{ backgroundColor: sample['--stub-background'] }}>
                  <span style={{ backgroundColor: sample['--stub-text'] }}/>
                  <span style={{ backgroundColor: sample['--stub-accent'] }}/>
                </span>
                <span>{names[name]}</span>
                {choice.name === name && <Check size={15} aria-hidden="true"/>}
              </label>
            )
          })}
        </div>
        {error && <span role="alert">{error}</span>}
      </div>
      <SizeSetting key={saved} saved={saved}/>
    </div>
  )
}

export default DisplaySettings
