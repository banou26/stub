import { useLayoutEffect } from 'preact/hooks'

// The marks on each side need no particular order: the actions come first in a right to left header.
type Span = Pick<DOMRect, 'left' | 'right'>

/** Whether the search holds its whole placeholder and keeps its 300 px floor, clear of both ends of the row. */
export const searchFits = (start: Span, search: Span, actions: Span, width: number, needed: number) => {
  const [left, right] = start.left < actions.left ? [start, actions] : [actions, start]
  return left.left >= 0 && left.right <= search.left && search.right <= right.left && right.right <= width
    && search.right - search.left >= Math.max(300, needed)
}

/**
 * Name as many buttons as the header has room for. Try all, then Watch party, then the icons alone. If even the
 * icons leave too little room (a long account name beside long site names), the sites move back into the menu.
 * Measure each choice on the actual row, so the party's state, the account and the page's font count at their
 * drawn size. Only watch the row's outer size and its controls' content, never the widths the choice itself changes.
 */
export const useHeaderFit = (field: { current: HTMLInputElement | null }, locale: string, linksFrom: number, historyVisible: boolean) => {
  useLayoutEffect(() => {
    const input = field.current
    const row = input?.closest('header')
    const start = row?.querySelector('.start')
    const actions = row?.querySelector('.actions')
    if (!input || !row || !start || !actions) return
    const pen = document.createElement('canvas').getContext('2d')
    const fit = () => {
      row.removeAttribute('data-folded')
      row.removeAttribute('data-shortcut')
      if (row.clientWidth >= linksFrom) {
        const style = getComputedStyle(input)
        if (pen) pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
        const needed = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + (pen?.measureText(input.placeholder).width ?? 0)
        for (const names of ['all', 'party', 'icons']) {
          row.dataset.named = names
          const field = input.getBoundingClientRect()
          if (searchFits(start.getBoundingClientRect(), field, actions.getBoundingClientRect(), row.clientWidth, needed)) {
            if (field.width >= needed + 36) row.dataset.shortcut = ''
            return
          }
        }
        row.dataset.folded = ''
      }
      delete row.dataset.named
    }
    fit()
    const resized = new ResizeObserver(fit)
    resized.observe(row)
    const changed = new window.MutationObserver(fit)
    changed.observe(actions, { subtree: true, childList: true, characterData: true, attributeFilter: ['class', 'style'] })
    document.fonts?.addEventListener('loadingdone', fit)
    return () => {
      resized.disconnect()
      changed.disconnect()
      document.fonts?.removeEventListener('loadingdone', fit)
    }
  }, [field, locale, linksFrom, historyVisible])
}
