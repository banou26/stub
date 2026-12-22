import type { PlaybackLink } from '../party/bridge'
import type { HeardStatus } from '../party/store'

import { css } from '@emotion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { party } from '../party'
import { groupMarkers, hostPosition, partyMarkers } from '../party/positions'
import { clockText } from '../party/protocol'
import { useParty, usePartyMessages } from '../party/use-party'
import { partyPath } from '../party/path'
import { memberLabel } from './party-chat'

const rail = css`
  position: absolute;
  pointer-events: none;
  height: 32px;
  inset-inline: 12px;
  bottom: calc(76px + env(safe-area-inset-bottom, 0px));
  @media (min-width: 768px) { inset-inline: 16px; }
  @media (min-width: 2560px) { inset-inline: 24px; }
  @media (pointer: coarse) { bottom: calc(112px + env(safe-area-inset-bottom, 0px)); }

  button {
    position: absolute;
    pointer-events: auto;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    transform: translateX(-50%);
    border: none;
    border-radius: 50%;
    padding: 0;
    background: transparent;
    color: #121212;
    font: 700 12px/1 system-ui, sans-serif;
    cursor: pointer;
    &:focus-visible { outline: 2px solid white; }
    span {
      display: grid;
      place-content: center;
      min-width: 23px;
      height: 23px;
      padding: 0 3px;
      border: 1px solid #0006;
      border-radius: 14px;
      box-shadow: 0 1px 5px #0009;
    }
  }

  .positions-tip {
    display: none;
    position: absolute;
    bottom: 100%;
    width: min(190px, 100%);
    max-height: 11rem;
    overflow: auto;
    padding: 5px 9px;
    border-radius: 6px;
    color: white;
    background: #141416f5;
    font: 600 13px/1.5 system-ui, sans-serif;
    font-variant-numeric: tabular-nums;
    div { display: flex; gap: 8px; justify-content: space-between; }
    bdi { min-width: 0; overflow-wrap: anywhere; }
    span { flex: none; }
  }
  button:is(:hover,:focus) + .positions-tip, .positions-tip:hover { display: block; pointer-events: auto; }
`

const colours = ['#ade3ef', '#f5c886', '#b8d897', '#f3b9cb', '#d1c3ff']
const colour = (id: string) => colours[Array.from(id).reduce((seed, c) => (seed * 31 + c.charCodeAt(0)) % colours.length, 0)]

// The outer page owns every name. Measure only Stub's own same-origin player.
// Source plugins supply playback time and duration, never frame DOM access.
// With no marker the rail is out of the layout over any player, from its first render: the FKN extension's permission
// sheet in the player's frame keeps Allow not ready while any box of this page lies over that frame, an empty
// transparent one with pointer-events none too (measured 2026-12-19), and a player has no duration, so no marker, as
// it mounts. The render sets `hidden` as the rail empties or fills, and align() keeps it set while empty.
const align = (rail: HTMLDivElement, empty: boolean, embed?: HTMLIFrameElement) => {
  if (empty || !embed) {
    rail.hidden = empty
    return
  }
  const slider = embed.contentDocument?.querySelector<HTMLElement>('.control-bar .progress-bar, .media-time-controls .media-slider')
  const bar = slider?.closest<HTMLElement>('.control-bar, .media-controls')
  if (!slider || !bar || bar.style.opacity === '0' || bar.matches('.media-controls:not([data-visible])') ||
    slider.matches('.dragging, [data-pointing], [data-dragging]') || slider.querySelector('.cursor-time')) {
    rail.hidden = !rail.matches(':hover, :focus-within')
    return
  }
  const parent = rail.parentElement!.getBoundingClientRect()
  const frame = embed.getBoundingClientRect()
  const track = slider.getBoundingClientRect()
  const hit = slider.querySelector('.padding')?.getBoundingClientRect() ?? track
  rail.hidden = !track.width || hit.top < 36
  rail.style.left = frame.left - parent.left + track.left + 'px'
  rail.style.right = parent.right - frame.left - track.right + 'px'
  rail.style.bottom = parent.bottom - frame.top - hit.top + 4 + 'px'
}

type Props = { link: Pick<PlaybackLink, 'duration'>, embed?: HTMLIFrameElement }

const Positions = ({ link, embed, path, owner, members }: Props & { path: string, owner: string, members: number }) => {
  const intl = useIntl()
  const row = useRef<HTMLDivElement>(null)
  const [peerIds, setPeers] = useState<string[]>([])
  const [now, setNow] = useState(Date.now)
  const [width, setWidth] = useState(0)
  const [heard] = useState(() => new Map<string, HeardStatus>(party.statuses()))

  useEffect(() => {
    let live = true
    void party.roster().then(roster => {
      if (!live) return
      const peers = roster.filter(member => !member.self).map(member => member.id)
      for (const id of heard.keys()) if (!peers.includes(id)) heard.delete(id)
      setPeers(peers)
    })
    return () => { live = false }
  }, [members])

  usePartyMessages((message, { from, self, replayed }) => {
    if (self || replayed) return
    const at = Date.now()
    if (message.t === 'status' && from !== owner) {
      if (message.path === path) heard.set(from, { at, status: message })
      else heard.delete(from)
    } else if (from === owner && (message.t === 'playback' || message.t === 'state' || message.t === 'nav')) {
      const position = message.t !== 'nav' && party.hostPath() === path && hostPosition(message, path, party.hostClock()?.offset, at)
      if (position) heard.set(from, position)
      else heard.delete(from)
    } else return
    setNow(at)
  })

  const duration = link.duration?.() ?? 0
  const positions = partyMarkers(heard, path, duration, now).filter(marker => peerIds.includes(marker.id))
  const empty = !positions.length

  useLayoutEffect(() => {
    const node = row.current!
    let last = 0
    const draw = () => {
      if (document.hidden) return
      align(node, empty, embed)
      setWidth(node.clientWidth)
      const at = Date.now()
      if (at - last >= 1000) {
        last = at
        setNow(at)
      }
    }
    let timer: ReturnType<typeof setInterval> | undefined
    const visible = () => {
      clearInterval(timer)
      if (document.hidden) return
      draw()
      timer = setInterval(draw, embed ? 250 : 1000)
    }
    visible()
    window.addEventListener('resize', draw)
    document.addEventListener('visibilitychange', visible)
    return () => {
      clearInterval(timer)
      window.removeEventListener('resize', draw)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [embed, empty])

  return (
    <div ref={row} css={rail} dir="ltr" hidden={empty} data-party-positions>
      {groupMarkers(positions, duration, width).map(group => {
        const labels = group.members.map(({ id, time }) => ({
          id, name: memberLabel(intl, { from: id, self: false, name: party.nameOf(id) }, owner), time: clockText(time, intl.locale),
        }))
        const first = labels[0]!
        const initial = Array.from(first.name.trim().normalize('NFC'))[0]?.toUpperCase() ?? '?'
        return (
          <div key={first.id}>
            <button type="button" style={{ left: group.left }} aria-label={labels.map(label => label.name + ' ' + label.time).join(', ')}
              onClick={event => event.currentTarget.focus({ preventScroll: true })}
              onKeyDown={event => { if (event.key === 'Escape') event.currentTarget.blur() }}>
              <span style={{ backgroundColor: colour(first.id) }}>{initial}{labels.length > 1 ? intl.formatNumber(labels.length - 1, { signDisplay: 'always' }) : ''}</span>
            </button>
            <div className="positions-tip" aria-hidden="true" style={{ left: Math.max(0, Math.min(group.left - 95, width - 190)) }}>
              {labels.map(label => <div key={label.id}><bdi>{label.name}</bdi><span>{label.time}</span></div>)}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** Show only active party peers watching this episode. The player's own thumb remains the viewer's position. */
export const PartyPositions = ({ link, embed }: Props) => {
  const state = useParty()
  const shared = state.status === 'active' && state.members > 1
  if (!shared || !party.showPositions()) return null
  const path = partyPath(state, location.pathname, location.search)
  return <Positions key={`${path}:${state.revision ?? 0}`} path={path} link={link} embed={embed} owner={state.leader ?? state.owner} members={state.members}/>
}
