import type { MessageDescriptor } from 'react-intl'
import type { PartyMember } from '../../party'

import { css } from '@emotion/react'
import { Ban, Check, Copy, LogOut, UserX } from 'lucide-react'
import { Link } from 'wouter'
import { useEffect, useState } from 'preact/hooks'
import { defineMessages, useIntl } from 'react-intl'

import { party, partyLink } from '../../party'
import { inviteFromHash } from '../../party/invite'
import { displayName } from '../../party/protocol'
import { useParty, usePartyMessages, usePartyPresence } from '../../party/use-party'
import PartyAvatar from '../../components/party-avatar'
import PartyFriends from '../../components/party-friends'
import PartyLead from '../../components/party-lead'
import { getRoutePath, Route } from '../path'
import { readPluginUris, writePluginUris } from '../../utils/plugin-links'

const style = css`
  padding: calc(var(--stub-header-height) + 3rem) 3rem 4rem;
  min-height: 100vh;
  max-width: 72rem;

  .heading {
    margin: 0;
    font-size: 2.4rem;
    font-weight: 600;
    margin-bottom: 1rem;
    color: rgba(255, 255, 255, 0.85);
  }

  .status {
    font-size: 1.6rem;
    color: rgba(255, 255, 255, 0.5);
    max-width: 60ch;
    line-height: 1.5;
  }

  a { color: rgba(255, 255, 255, 0.85); text-decoration: underline; }

  .section {
    margin-top: 2.4rem;
  }

  .label {
    font-size: 1.1rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.45);
    margin-bottom: 0.8rem;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 1rem;
    padding: 0.8rem 1rem;
    border-radius: 0.6rem;
    background: rgba(255, 255, 255, 0.04);
  }

  .row + .row { margin-top: 0.6rem; }

  .row .id {
    flex: 1;
    min-width: 0;
    font-family: ui-monospace, monospace;
    font-size: 1.3rem;
    color: rgba(255, 255, 255, 0.75);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row .name {
    min-width: 0;
    /* a name is up to 32 characters with no space to wrap at */
    overflow-wrap: anywhere;
    font-size: 1.4rem;
    font-weight: 600;
    color: #fff;
  }

  .row .name.grow,
  .row .handle {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row .handle {
    font-size: 1.3rem;
    color: rgba(255, 255, 255, 0.55);
  }

  .badge {
    padding: 0.2rem 0.6rem;
    border-radius: 0.4rem;
    background: rgba(74, 222, 128, 0.18);
    color: #4ade80;
    font-size: 1.1rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .badge.you { background: rgba(255, 255, 255, 0.1); color: rgba(255, 255, 255, 0.8); }
  .badge.friend { background: rgba(56, 189, 248, 0.18); color: #38bdf8; }

  button, input {
    font-family: inherit;
  }

  .action {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.9rem;
    border: 1px solid rgba(255, 255, 255, 0.15);
    border-radius: 0.5rem;
    background: transparent;
    color: rgba(255, 255, 255, 0.8);
    font-size: 1.2rem;
    cursor: pointer;
  }

  .row .lead { color: #a5efbf; }
  .row .action { max-width: 100%; overflow-wrap: anywhere; }
  .action:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
  .action:hover { border-color: rgba(255, 255, 255, 0.4); color: #fff; }
  .action.danger:hover { border-color: #f87171; color: #f87171; }

  .field {
    display: flex;
    gap: 0.6rem;
  }

  .field input {
    flex: 1;
    min-width: 0;
    height: 3.6rem;
    padding: 0 1rem;
    border: 1px solid rgba(255, 255, 255, 0.15);
    border-radius: 0.5rem;
    background: rgba(255, 255, 255, 0.04);
    color: #fff;
    font-size: 1.4rem;
    outline: none;
  }

  .field input:focus { border-color: rgba(255, 255, 255, 0.4); }
`

const FAILURE: Readonly<Record<string, MessageDescriptor>> = defineMessages({
  'not-found': { id: 'That party has ended.', defaultMessage: 'That party has ended.' },
  'bad-key': { id: 'The invite link is not valid.', defaultMessage: 'The invite link is not valid.' },
  invalid: { id: 'The invite link is broken.', defaultMessage: 'The invite link is broken.' },
  full: { id: 'The party is full.', defaultMessage: 'The party is full.' },
  blocked: { id: 'You cannot join this party.', defaultMessage: 'You cannot join this party.' },
  unavailable: { id: 'Parties are not available right now. Is FKN connected?', defaultMessage: 'Parties are not available right now. Is FKN connected?' },
})

/**
 * The party's own page: who is in it, what to call yourself, the invite, and for the host, the door.
 *
 * It is also where an invite link lands. The invite is in the fragment; this page joins, and the
 * follow sync at the router root moves the tab to wherever the host is once the host's next snapshot
 * arrives, so a joiner sees this page for as long as one round trip takes. A host coming here to
 * manage the party is NOT followed: the sync leaves this path out, since the host looking at the
 * door is not the party going anywhere.
 */
const Party = () => {
  const intl = useIntl()
  const state = useParty()
  const [invite] = useState(() => inviteFromHash(location.hash, location.origin))
  // a fragment that is not an invite is a broken link, which is not the same as no link at all
  const [broken] = useState(() => location.hash.length > 1 && !inviteFromHash(location.hash, location.origin))
  const [members, setMembers] = useState<PartyMember[]>([])
  const [name, setName] = useState(() => party.name() ?? '')
  const [copied, setCopied] = useState(false)
  const active = state.status === 'active'

  useEffect(() => {
    if (!invite) return
    // a reload of this url resumes from the session first, and that join is the same one
    const current = party.getState()
    if ((current.status === 'joining' || current.status === 'active') && current.invite === invite) return
    void party.join(invite)
  }, [invite])

  // the roster is read from the room, and re-read on every join, leave, introduction and social update
  const presence = usePartyPresence()
  const members_ = active ? state.members : 0
  useEffect(() => {
    if (!active) { setMembers([]); return }
    let cancelled = false
    void party.roster().then(list => { if (!cancelled) setMembers(list) })
    return () => { cancelled = true }
  }, [active, members_, presence])
  usePartyMessages(message => {
    if (message.t !== 'name') return
    void party.roster().then(setMembers)
  })
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(false), 1_500); return () => clearTimeout(timer) }, [copied])

  // only the host's sources are the party's: a guest's own would offer a friend sources the host does not play
  const link = !active ? undefined
    : state.self === state.owner ? writePluginUris(partyLink(location.origin, state.invite), readPluginUris(location.href), location.href)
    : partyLink(location.origin, state.invite)
  const copy = async () => {
    if (!link) return
    try { await navigator.clipboard.writeText(link); setCopied(true) } catch {}
  }
  const nameLabel = intl.formatMessage({ id: 'Your name', defaultMessage: 'Your name' })
  const linkLabel = intl.formatMessage({ id: 'Invite link', defaultMessage: 'Invite link' })
  const saveName = (event: Event) => {
    event.preventDefault()
    party.setName(displayName(name))
  }

  const broke = intl.formatMessage({ id: 'This invite link is broken. Ask the host for a new one.', defaultMessage: 'This invite link is broken. Ask the host for a new one.' })
  const joining = intl.formatMessage({ id: 'Joining the party…', defaultMessage: 'Joining the party…' })
  const ended = intl.formatMessage({ id: 'The party ended.', defaultMessage: 'The party ended.' })
  const failed = state.status === 'failed' ? intl.formatMessage({ id: 'Could not join. {reason}', defaultMessage: 'Could not join. {reason}' }, {
    reason: FAILURE[state.code] ? intl.formatMessage(FAILURE[state.code]!) : intl.formatMessage({ id: 'Something went wrong.', defaultMessage: 'Something went wrong.' }),
  }) : undefined

  return (
    <div css={style}>
      <h1 className="heading">{intl.formatMessage({ id: 'Watch party', defaultMessage: 'Watch party' })}</h1>
      <div className="status">
        {
          broken ? broke
          : !invite && !active && state.status !== 'joining'
            ? (
              state.status === 'failed' ? failed
              : state.status === 'ended' ? ended
              : intl.formatMessage({ id: 'You are not in a party. Start one from the header.', defaultMessage: 'You are not in a party. Start one from the header.' })
            )
          : !invite && state.status === 'joining' ? joining
          : invite && !active ? (
            state.status === 'joining' ? joining
            : state.status === 'failed' ? failed
            : state.status === 'ended' ? ended
            : broke
          )
          : active && state.leader && state.role === 'host' ? intl.formatMessage({ id: 'Leading', defaultMessage: 'Leading' })
          : active && state.leader ? intl.formatMessage({ id: 'Following {name}', defaultMessage: 'Following {name}' }, { name: party.nameOf(state.leader) ?? state.leader })
          : active && state.role === 'guest' && invite ? intl.formatMessage({ id: 'You are in. Waiting for the host…', defaultMessage: 'You are in. Waiting for the host…' })
          : active && state.role === 'guest'
            ? intl.formatMessage(
              { id: 'You are following the host. <home>Go home</home>', defaultMessage: 'You are following the host. <home>Go home</home>' },
              { home: text => <Link to={getRoutePath(Route.HOME)}>{text}</Link> },
            )
          : intl.formatMessage({ id: 'You are hosting.', defaultMessage: 'You are hosting.' })
        }
        {!invite && !active && state.status !== 'joining' && (state.status === 'failed' || state.status === 'ended')
          ? <> <button type="button" className="action" onClick={() => party.dismiss()}>{intl.formatMessage({ id: 'OK', defaultMessage: 'OK' })}</button></>
          : null}
      </div>

      {active && (
        <>
          <div className="section">
            <div className="label">{nameLabel}</div>
            <form className="field" onSubmit={saveName}>
              <input value={name} maxLength={32} placeholder={intl.formatMessage({ id: 'What the party should call you', defaultMessage: 'What the party should call you' })} aria-label={nameLabel} onInput={event => setName(event.currentTarget.value)}/>
              <button type="submit" className="action"><Check size={14}/> {intl.formatMessage({ id: 'Save', defaultMessage: 'Save' })}</button>
            </form>
          </div>

          <div className="section">
            <div className="label">{linkLabel}</div>
            <div className="field">
              <input readOnly value={link} aria-label={linkLabel} onFocus={event => event.currentTarget.select()}/>
              <button type="button" className="action" onClick={() => { void copy() }}>{copied ? <Check size={14}/> : <Copy size={14}/>} {intl.formatMessage({ id: 'Copy', defaultMessage: 'Copy' })}</button>
            </div>
          </div>

          <div className="section">
            <div className="label">{intl.formatMessage({ id: 'In the party ({count})', defaultMessage: 'In the party ({count})' }, { count: members.length })}</div>
            <PartyFriends/>
            {members.map(member => {
              const person = party.personOf(member.id)
              const atName = person ? `@${person.name}` : undefined
              const showHandle = Boolean(person && member.name && member.name !== person.name)
              return (
                <div key={member.id} className="row" data-member={member.id}>
                  <PartyAvatar person={person} size={28}/>
                  {atName
                    ? (showHandle
                      ? <>
                          <span className="name">{member.name}</span>
                          <span className="handle">{atName}</span>
                        </>
                      : <span className="name grow">{atName}</span>)
                    : <>
                        {member.name ? <span className="name">{member.name}</span> : null}
                        <span className="id" title={member.id}>{member.id}</span>
                      </>}
                  {person?.friend && <span className="badge friend">{intl.formatMessage({ id: 'friend#a party member who is your Social friend', defaultMessage: 'friend', description: 'a party member who is your Social friend' })}</span>}
                  {member.host && <span className="badge">{intl.formatMessage({ id: 'host#the party\'s host', defaultMessage: 'host', description: 'the party\'s host' })}</span>}
                  {member.self && <span className="badge you">{intl.formatMessage({ id: 'you#the viewer, among the party', defaultMessage: 'you', description: 'the viewer, among the party' })}</span>}
                  <PartyLead state={state} member={member}/>
                  {state.self === state.owner && !member.self && (
                    <>
                      <button type="button" className="action danger" onClick={() => { void party.kick(member.id) }}><UserX size={14}/> {intl.formatMessage({ id: 'Kick', defaultMessage: 'Kick' })}</button>
                      <button type="button" className="action danger" onClick={() => { void party.ban(member.id) }}><Ban size={14}/> {intl.formatMessage({ id: 'Ban', defaultMessage: 'Ban' })}</button>
                    </>
                  )}
                </div>
              )
            })}
          </div>

          <div className="section">
            <button type="button" className="action" onClick={() => { void party.leave() }}>
              <LogOut size={14}/> {state.self === state.owner ? intl.formatMessage({ id: 'End party', defaultMessage: 'End party' }) : intl.formatMessage({ id: 'Leave party', defaultMessage: 'Leave party' })}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export default Party
