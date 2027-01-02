import { exitFullscreen, fullscreenElement } from '@banou/ponyfill/fullscreen'

type Direction = 'up' | 'down' | 'left' | 'right'
type Action = 'choose' | 'back' | 'menu'

const directionOf = (pad: Gamepad): Direction | undefined => {
  if (pad.buttons[12]?.pressed) return 'up'
  if (pad.buttons[13]?.pressed) return 'down'
  if (pad.buttons[14]?.pressed) return 'left'
  if (pad.buttons[15]?.pressed) return 'right'
  const [x = 0, y = 0] = pad.axes
  if (Math.max(Math.abs(x), Math.abs(y)) < .6) return
  if (Math.abs(x) > Math.abs(y)) return x < 0 ? 'left' : 'right'
  return y < 0 ? 'up' : 'down'
}

const actionOf = (pad: Gamepad): Action | undefined => pad.buttons[1]?.pressed ? 'back'
  : pad.buttons[9]?.pressed ? 'menu' : pad.buttons[0]?.pressed ? 'choose' : undefined

const controls = 'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable=true]'
const textField = 'input:not([type=checkbox],[type=radio],[type=button],[type=submit]), textarea, [contenteditable=true]'
const listKeys: Partial<Record<Direction | Action, string>> = { up: 'ArrowUp', down: 'ArrowDown', choose: 'Enter', back: 'Escape' }
const shown = (el: HTMLElement) => !el.closest('[hidden], [inert], [aria-hidden=true], [aria-disabled=true], [data-floating-ui-focus-guard]')
  && (el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) ?? getComputedStyle(el).visibility === 'visible')
  && el.getClientRects().length > 0

const available = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLElement && el.matches(controls) && !el.matches(':disabled, iframe, .scroll-button')
  && (el.tabIndex >= 0 || el.matches('button[role=tab], button[data-day]')) && shown(el)

// The title is the tab stop, but the poster is the target, regardless of the number of lines in its title.
const boxOf = (el: HTMLElement) => el.closest<HTMLElement>('.category-item') ?? el
const onScreen = (box: DOMRect) => box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth

const scopeOf = () => {
  const root = fullscreenElement(document) ?? document
  const modal = [...root.querySelectorAll<HTMLElement>('dialog[open], [aria-modal=true]')].findLast(shown) ?? root
  return [...modal.querySelectorAll<HTMLElement>('[role=dialog], [role=menu], [role=listbox], .music-panel')].findLast(shown) ?? modal
}

const dismiss = (scope: Document | Element, active: HTMLElement | undefined, back: () => void) => {
  if (active?.matches(textField)) {
    // Let the field discard a pending edit before blur can save it.
    active.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
    queueMicrotask(() => { if (document.activeElement === active) active.blur() })
    return
  }
  if (scope instanceof HTMLDialogElement) return scope.requestClose()
  if (scope === fullscreenElement(document)) return void exitFullscreen(document).catch(() => {})
  if (scope === document && !document.querySelector('.title-hovercard')) return back()
  const close = scope.querySelector(':scope > .head > button:only-of-type')
  if (scope instanceof Element && scope.matches('.panel[role=dialog]') && available(close)) return close.click()
  const target = active ?? scope
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
}

const move = (scope: Document | Element, active: HTMLElement | undefined, direction?: Direction) => {
  const horizontal = direction === 'left' || direction === 'right'
  const sign = direction === 'up' || direction === 'left' ? -1 : 1
  const rail = horizontal && active?.closest('.virtual-list')
  const from = active && boxOf(active).getBoundingClientRect()
  let best: HTMLElement | undefined
  let score = Infinity
  for (const item of (rail || scope).querySelectorAll(controls)) {
    if (item === active || !available(item)) continue
    const rect = boxOf(item).getBoundingClientRect()
    if (!rect.width || !rect.height) continue
    if (!from) {
      if (!onScreen(rect)) continue
      best ??= item
      if (item.closest('main')) { best = item; break }
      continue
    }
    if (!rail && (rect.right <= 0 || rect.left >= innerWidth)) continue
    const dx = rect.left + rect.width / 2 - (from.left + from.width / 2)
    const dy = rect.top + rect.height / 2 - (from.top + from.height / 2)
    const along = sign * (horizontal ? dx : dy)
    const across = Math.abs(horizontal ? dy : dx)
    const gap = across - (horizontal ? rect.height + from.height : rect.width + from.width) / 2
    // Prefer another control on the same line. Reject near-perpendicular jumps at a row's end.
    if (along <= 1 || gap > along) continue
    const distance = along + across * 1.5 + Math.max(0, gap) * 2
    if (distance < score) { best = item; score = distance }
  }
  if (!best) return
  best.focus({ preventScroll: true })
  const target = boxOf(best)
  const rect = target.getBoundingClientRect()
  const top = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0
  target.scrollIntoView({
    block: rect.top < top || rect.bottom > innerHeight ? 'center' : 'nearest',
    inline: rect.left < 0 || rect.right > innerWidth ? 'center' : 'nearest',
    behavior: 'instant',
  })
}

/** Listen while the viewer has enabled controller navigation. The shell owns safe in-app history. */
export const startGamepadNavigation = (back: () => void) => {
  if (typeof navigator.getGamepads !== 'function') return () => {}
  const listeners = new AbortController()
  const { signal } = listeners
  let marker: HTMLElement | undefined
  let draft: { select: HTMLSelectElement, initial: number } | undefined
  let usingPad = false

  // A language choice can reload the app. Preview options locally until A confirms or B cancels.
  const finishSelect = (save = false) => {
    if (!draft) return
    const { select, initial } = draft
    draft = undefined
    delete select.dataset.gamepadEdit
    if (!save) select.selectedIndex = initial
    else if (initial !== select.selectedIndex) select.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const mark = () => {
    const active = document.activeElement
    if (draft && draft.select !== active) finishSelect()
    if (marker) delete marker.dataset.gamepadFocus
    marker = usingPad && available(active) ? boxOf(active) : undefined
    if (marker) marker.dataset.gamepadFocus = ''
  }
  const reset = () => {
    usingPad = false
    finishSelect()
    mark()
  }
  const press = (key: Direction | Action) => {
    const scope = scopeOf()
    const current = document.activeElement
    // Quick jump keeps focus on its input while the selected result moves inside a separate listbox.
    if (scope instanceof Element && scope.matches('[role=listbox][id]') && available(current)
      && current.matches('input[role=combobox][aria-expanded=true][aria-activedescendant]')
      && current.getAttribute('aria-controls') === scope.id && current.closest('dialog[open]')?.contains(scope)) {
      const name = listKeys[key]
      if (name) current.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: key === 'back', cancelable: true }))
      return
    }
    const active = scope.contains(current) && available(current) ? current : undefined
    if (draft && active !== draft.select) finishSelect()
    if (draft) {
      const { select } = draft
      if (key === 'choose' || key === 'back' || key === 'menu') return finishSelect(key === 'choose')
      const step = key === 'up' || key === 'left' ? -1 : 1
      for (let i = select.selectedIndex + step; i >= 0 && i < select.options.length; i += step) {
        if (select.options[i]!.matches(':disabled, [hidden]')) continue
        select.selectedIndex = i
        break
      }
      return
    }
    if (active?.matches(textField) && !usingPad && key !== 'back') return
    usingPad = true
    if (key === 'back') return dismiss(scope, active, back)
    if (key === 'menu') {
      if (scope !== document) return
      const menu = [...document.querySelectorAll(':is(header, .reader-nav) :is(.sites-toggle, .menu-button, a[href^="/settings"])')].find(available)
      menu?.focus({ preventScroll: true })
      menu?.click()
      return
    }
    if (key !== 'choose' || !active) return move(scope, active, key === 'choose' ? undefined : key)
    if (active instanceof HTMLSelectElement) {
      draft = { select: active, initial: active.selectedIndex }
      active.dataset.gamepadEdit = ''
    } else if (!active.matches(textField)) active.click()
  }

  let frame: number | undefined
  // Require a neutral frame before accepting buttons held on connection or on return to the tab.
  let held = true
  let last: Direction | undefined
  let repeat = 0
  const pause = () => {
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
    held = true
    last = undefined
    reset()
  }
  // Stub gives playback keys to its frame on load. The window blurs even though the tab still has focus.
  const listening = () => {
    const active = document.activeElement
    return !document.hidden && document.hasFocus() && (!(active instanceof HTMLIFrameElement) || active.closest('.stage'))
  }
  const wake = () => {
    if (!listening()) return pause()
    if (frame === undefined && !signal.aborted) frame = requestAnimationFrame(scan)
  }
  const scan = (now: number) => {
    frame = undefined
    if (!listening()) return pause()
    let pads: (Gamepad | null)[]
    try { pads = navigator.getGamepads() } catch { return pause() }
    let connected = false
    let action: Action | undefined
    let direction: Direction | undefined
    for (const pad of pads) {
      if (!pad?.connected || pad.mapping !== 'standard') continue
      connected = true
      action ??= actionOf(pad)
      direction ??= directionOf(pad)
    }
    if (!connected) return pause()
    if (action) direction = undefined
    const next = action && !held ? action : direction && (direction !== last || now >= repeat) ? direction : undefined
    if (next) {
      repeat = now + (direction === last ? 145 : 400)
      press(next)
      mark()
    }
    last = direction
    held = !!action
    wake()
  }
  window.addEventListener('gamepadconnected', wake, { signal })
  window.addEventListener('focus', wake, { signal })
  window.addEventListener('blur', wake, { signal })
  window.addEventListener('pageshow', wake, { signal })
  window.addEventListener('pagehide', pause, { signal })
  document.addEventListener('visibilitychange', wake, { signal })
  document.addEventListener('pointerdown', reset, { capture: true, signal })
  document.addEventListener('keydown', event => { if (event.isTrusted) reset() }, { capture: true, signal })
  document.addEventListener('focusin', mark, { signal })
  wake()
  return () => { listeners.abort(); pause() }
}
