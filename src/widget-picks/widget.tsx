import type { WidgetHost } from '@banou/social'
import type { AnimePick } from './data'

import { css, Global } from '@emotion/react'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'

import { readPicks, stubLink } from './data'
import { useFit } from './fit'
import { MESSAGES } from './messages'
import { Picker } from './picker'
import { Shelf } from './shelf'
import { buttonStyle, globalStyle, MIN_HEIGHT } from './ui'
import { t } from './words'

/** What a widget may ask of Social besides `watch`. */
export type Host = Omit<WidgetHost, 'watch'>

const viewStyle = css`
  padding: 10px;
  display: grid;
  gap: 10px;
  & > * { min-inline-size: 0; }
  .foot { display: flex; justify-content: flex-end; }
  .empty { display: grid; justify-items: center; align-content: center; gap: 10px; min-block-size: ${MIN_HEIGHT - 20}px; text-align: center; color: var(--muted); }
  .empty p { margin: 0; }
`

/** The picks as anyone sees them, and Pick anime or Edit picks for the holder in Social's editor. */
const View = ({ host, picks, holder, onEdit, edit }: {
  host: Host
  picks: readonly AnimePick[]
  holder: boolean
  onEdit: () => void
  edit: { current: HTMLButtonElement | null }
}) => {
  const root = useRef<HTMLDivElement>(null)
  useFit(host, root)
  const open = (pick: AnimePick) => { void host.open(stubLink(pick[0])).catch(() => false) }
  if (picks.length === 0) {
    return (
      <div ref={root} css={viewStyle} data-state="empty">
        <div className="empty">
          <p>{t(MESSAGES.none)}</p>
          {holder && <button ref={edit} type="button" css={buttonStyle} className="primary" data-edit onClick={onEdit}>{t(MESSAGES.pickAnime)}</button>}
        </div>
      </div>
    )
  }
  return (
    <div ref={root} css={viewStyle} data-state="shown" style={{ '--footer': holder ? '54px' : '0px' }}>
      <Shelf picks={picks} open={open}/>
      {holder && (
        <div className="foot">
          <button ref={edit} type="button" css={buttonStyle} className="quiet" data-edit onClick={onEdit}>{t(MESSAGES.editPicks)}</button>
        </div>
      )}
    </div>
  )
}

/**
 * The widget for one mount, drawn from what `watch` told last: the picks for anyone, and for the holder in Social's
 * editor (`editing` told true) a way into the picker. Social reads a missing `editing` as false, so an older Social,
 * which tells none, shows the picks and no control to anyone.
 */
export const Widget = ({ told, host }: { told: { data?: unknown, editing?: unknown }, host: Host }) => {
  const holder = told.editing === true
  const [picking, setPicking] = useState(false)
  const edit = useRef<HTMLButtonElement>(null)
  const was = useRef(false)
  const shown = picking && holder
  // back from the picker, the focus goes to the button that opened it
  useLayoutEffect(() => {
    if (was.current && !shown) edit.current?.focus()
    was.current = shown
  }, [shown])
  return (
    <>
      <Global styles={globalStyle}/>
      {shown
        ? <Picker host={host} saved={readPicks(told.data)} onClose={() => setPicking(false)}/>
        : <View host={host} picks={readPicks(told.data)} holder={holder} onEdit={() => setPicking(true)} edit={edit}/>}
    </>
  )
}
