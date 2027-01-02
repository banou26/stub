import type { Access } from '../../social'

import { css } from '@emotion/react'
import { useEffect, useId, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import FilterSelect, { chipsStyle, FilterChip } from '../../components/filter-select'
import { site } from '../../site'
import { social } from '../../social'
import { discordState, openDiscord } from '../../social/discord'
import { allowedHosts, FRIEND_TRACKER_HOSTS } from '../../social/friend-access'
import { ADULT, ADULT_WORD, kindsAsked, pickKey, POST_CATEGORIES, readDiscordParty, readSocialChoices, setDiscordParty, setNeverPosted, setPosted, watchDiscordParty, watchSocialChoices, type PostCategory } from '../../social/choices'
import { useSetting } from '../../utils/use-setting'
import { genreLabel, SITE_GENRES } from '../search/params'
import { Switch } from './playback'

const style = css`
  .group { min-width: 0; }
  .line {
    display: block;
    margin: -.2rem var(--settings-pad) 1rem;
    font-size: 1.3rem;
  }
  button.link {
    border: 0;
    padding: 0;
    background: none;
    color: var(--settings-accent);
    font-size: 1.3rem;
    text-align: start;
  }
  button.line.link { max-width: calc(100% - 2 * var(--settings-pad)); }
  button.link:hover:not(:disabled) { color: var(--stub-accent, #ffb88c); background: none; text-decoration: underline; }

  .posts {
    display: flex;
    flex-wrap: wrap;
    gap: .6rem;
    padding: 0 var(--settings-pad) 1.3rem;
  }
  .posts .line { flex-basis: 100%; justify-content: start; margin: 0; }
  .posts label.switch {
    flex-direction: row-reverse;
    gap: .6rem;
    min-height: 3.2rem;
    font-size: 1.25rem;
    padding: .5rem 1rem;
    border-radius: .7rem;
    border: 1px solid var(--stub-line, #3a3a3e);
    background: var(--stub-control, #222225);
    color: var(--stub-muted, #cacacf);
  }
  .posts label:has(:checked) {
    border-color: var(--stub-edge, #704631);
    color: var(--stub-accent, #ffc29d);
    background: var(--stub-tint, #36261e);
  }
  .posts label:hover { border-color: var(--stub-edge, #858589); }
  .posts label:has(:focus-visible) { outline: 2px solid var(--settings-accent); outline-offset: 2px; }
  .posts input[role=switch] {
    width: 1.4rem;
    height: 1.4rem;
    background: none;
    border: 1px solid var(--stub-edge, #8b8b91);
    border-radius: .4rem;
    transition: none;
  }
  .posts input[role=switch]:checked { background: var(--settings-accent); border-color: transparent; }
  .posts input[role=switch]::before { display: none; }
  .posts input[role=switch]:checked::after {
    content: '';
    position: absolute;
    inset-inline-start: .4rem;
    top: .1rem;
    width: .45rem;
    height: .85rem;
    border: solid var(--stub-on-accent, #251912);
    border-width: 0 .18rem .18rem 0;
    transform: rotate(45deg);
  }

  [data-setting='social-never'] {
    display: flex;
    flex-flow: row wrap;
    align-items: center;
    gap: .7rem 1rem;
    padding-block: .9rem;
  }
  [data-setting='social-never'] > :has(> .control) { display: contents; }
  .row .label { order: -1; margin-inline-end: auto; font: inherit; font-weight: 500; color: var(--stub-text, #f3f3f4); }
  .row .control {
    width: auto;
    min-width: 3.4rem;
    height: 3.4rem;
    font-size: 1.35rem;
    padding-inline: .9rem;
  }
  .row .control .chevron, .row .control .value.any { color: var(--stub-muted, #cacacf); }
  /* When removable tags show the selection, keep the summary available to assistive technology. */
  .row .control .value:not(.any) { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); }
  .row .chip { border-radius: .6rem; font-size: 1.3rem; min-height: 3rem; }
  @container settings (max-width: 44rem) {
    .row:has(.chip) .label { flex-basis: 100%; }
    .row .control { margin-inline-start: auto; }
  }
  @media (pointer: coarse) {
    .posts label.switch, .row .control, .row .chip { min-height: 4rem; }
  }
  .destination {
    display: grid;
    grid-template-columns: minmax(0, 1fr) fit-content(50%);
    align-items: center;
    gap: 1rem;
    padding: 0 var(--settings-pad) .9rem calc(var(--settings-pad) + 1.6rem);
    overflow-wrap: anywhere;
    color: var(--stub-muted, rgba(255, 255, 255, 0.74));
    font-size: 1.4rem;
  }
  .destination > span { display: flex; flex-wrap: wrap; gap: 0.2rem 1rem; }
  .destination strong { color: var(--stub-text, #fff); font-weight: 600; }
  .destination[data-discord-state="expired"] { color: var(--stub-accent, #ffbc85); }
  .destination button.link { min-height: 3.2rem; padding: 0; font: inherit; font-weight: 600; cursor: pointer; text-align: end; }
  .destination button.link:disabled { opacity: 0.7; cursor: wait; }
`

const ActivityDestination = ({ name, status, action, open, discord }: {
  name: string
  status: string
  action: string
  open: () => Promise<Access>
  discord?: ReturnType<typeof discordState>
}) => {
  const id = useId()
  const [busy, setBusy] = useState(false)
  const press = () => {
    setBusy(true)
    void open().finally(() => setBusy(false))
  }
  return (
    <div className="destination" role="group" aria-label={name} data-discord-state={discord}>
      <span id={id}>
        <strong>{name}</strong>
        <span role="status">{status}</span>
      </span>
      <button type="button" className="link" aria-describedby={id} disabled={busy} onClick={press}>{action}</button>
    </div>
  )
}

const DiscordConnection = ({ access }: { access: Access }) => {
  const intl = useIntl()
  const state = discordState(access)
  if (!state) return null
  const status = state === 'expired' ? intl.formatMessage({ id: 'Sign-in expired', defaultMessage: 'Sign-in expired' })
    : state === 'disconnected' ? intl.formatMessage({ id: 'Not connected', defaultMessage: 'Not connected' })
    : state === 'paused' ? intl.formatMessage({ id: 'Paused#live activity', defaultMessage: 'Paused', description: 'live activity' })
    : intl.formatMessage({ id: 'Connected#Discord account status', defaultMessage: 'Connected', description: 'Discord account status' })
  const action = state === 'expired' ? intl.formatMessage({ id: 'Reconnect', defaultMessage: 'Reconnect' })
    : state === 'disconnected' ? intl.formatMessage({ id: 'Connect', defaultMessage: 'Connect' })
    : intl.formatMessage({ id: 'Discord settings', defaultMessage: 'Discord settings' })

  return <ActivityDestination name="Discord" discord={state} status={status} action={action} open={() => openDiscord(social, state)}/>
}

/**
 * Social answers both switches together. Post categories sit under Post to FKN Social, and the tag picker applies to
 * posts and live activity. Only a press asks for access, in the click so Social can open its popup.
 */
export const TrackingSection = () => {
  const intl = useIntl()
  const [access, setAccess] = useState<Access>()
  const [pressed, setPressed] = useState<boolean>()
  const [livePressed, setLivePressed] = useState<boolean>()
  const [friendsPressed, setFriendsPressed] = useState<boolean>()
  const discordParty = useSetting(readDiscordParty, watchDiscordParty)
  const { posted, never } = useSetting(readSocialChoices, watchSocialChoices)

  useEffect(() => social.onAccess(setAccess), [])

  if (!access) return (
    <div className="rows"><div className="row">
      <p role="status">{intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })}</p>
    </div></div>
  )

  const press = (on: boolean) => {
    const answered = on ? social.ask({ posts: kindsAsked(readSocialChoices()) }) : social.stop('posts')
    setPressed(on)
    void answered.then(() => setPressed(undefined))
  }

  const pressLive = (on: boolean) => {
    if (!on && discordParty) setDiscordParty(false)
    const answered = on ? social.ask({ activity: true }) : social.stop('activity')
    setLivePressed(on)
    void answered.then(() => setLivePressed(undefined))
  }

  const ready = access.ready ? access : undefined
  const granted = allowedHosts(access).length > 0
  const waiting = !granted && ready?.asked.includes('friendLinks')
  const pressFriends = (on: boolean) => {
    if (friendsPressed !== undefined) return
    const answer = on ? social.ask({ friendLinks: FRIEND_TRACKER_HOSTS }) : social.stop('friendLinks')
    setFriendsPressed(on)
    const done = () => setFriendsPressed(undefined)
    void answer.then(done, done)
  }
  // Social shows the viewer its card again on every ask, so stub asks for the kinds it lacks on two presses only: the
  // one that turns on a category posting a new kind, and the line's below
  const askMore = (kinds = kindsAsked(readSocialChoices())) => {
    if (ready?.posts.length && kinds.some(kind => !ready.posts.includes(kind))) void social.ask({ posts: kinds })
  }
  const post = (category: PostCategory, value: boolean) => {
    const before = kindsAsked(readSocialChoices())
    const after = kindsAsked({ posted: { ...readSocialChoices().posted, [category]: value } })
    if (after.some(kind => !before.includes(kind))) askMore(after)
    setPosted(category, value)
  }

  const labelOf = (value: string) => value === ADULT ? intl.formatMessage({ id: '18+#a title for adults only', defaultMessage: '18+', description: 'a title for adults only' }) : genreLabel(value)
  const offered = [
    { value: ADULT, label: labelOf(ADULT), keywords: [ADULT_WORD.defaultMessage, intl.formatMessage(ADULT_WORD)] },
    ...SITE_GENRES[site].map(genre => ({ value: genre, label: labelOf(genre) })).sort((a, b) => a.label.localeCompare(b.label, intl.locale)),
  ]
  // a pick is the entry offered here that the rule reads as the same (`pickKey`), whatever its letter case; one offered
  // nowhere here, a tag typed or a genre another site offers, stays offered while picked
  const picked = [...new Set(never.map(value => offered.find(option => pickKey(option.value) === pickKey(value))?.value ?? value))]
  const options = [...offered, ...picked.filter(value => !offered.some(option => option.value === value)).map(value => ({ value, label: labelOf(value) }))]

  const askLine = intl.formatMessage({ id: 'Allow it on Social.', defaultMessage: 'Allow it on Social.' })
  // why Social cannot answer, as the one thing that fixes it
  const reason = access.ready ? undefined : access.reason
  const refusal = reason === 'locked' ? intl.formatMessage({ id: "The FKN account's storage is locked on this device", defaultMessage: "The FKN account's storage is locked on this device" })
    : reason === 'signed-out' ? intl.formatMessage({ id: 'Sign in to an FKN account first', defaultMessage: 'Sign in to an FKN account first' })
    : reason === 'unavailable' ? intl.formatMessage({ id: 'Social is not available right now. Try again later.', defaultMessage: 'Social is not available right now. Try again later.' })
    : undefined

  const on = pressed ?? Boolean(ready && (ready.posts.length || ready.asked.includes('posts')))
  const asked = Boolean(ready && !ready.posts.length && ready.asked.includes('posts'))
  const unread = Boolean(ready?.posts.length && kindsAsked({ posted }).includes('read') && !ready.posts.includes('read'))
  const liveOn = livePressed ?? Boolean(ready && (ready.activity || ready.asked.includes('activity')))
  const liveAsked = Boolean(ready && !ready.activity && ready.asked.includes('activity'))
  const shown = ready?.activity ? ready.shownToFriends : undefined

  return (
    <div className="rows" css={style}>
      <div className="group" data-setting="social">
        <Switch on={on} set={press} disabled={pressed !== undefined}>
          {intl.formatMessage({ id: 'Post to FKN Social', defaultMessage: 'Post to FKN Social' })}
        </Switch>
        {asked ? <button type="button" className="line link" onClick={() => { void social.setup('apps') }}>{askLine}</button> : undefined}
        {reason === 'setup' ? (
          <button type="button" className="line link" onClick={() => { void social.setup() }}>
            {intl.formatMessage({ id: 'Pick a name on Social first.', defaultMessage: 'Pick a name on Social first.' })}
          </button>
        ) : undefined}
        {refusal ? <p className="line note error">{refusal}</p> : undefined}
        {on ? (
          <div className="posts">
            {POST_CATEGORIES.map(({ id, label }) => (
              <Switch key={id} on={posted[id]} set={value => post(id, value)}>{intl.formatMessage(label)}</Switch>
            ))}
            {unread ? (
              <button type="button" className="line link" onClick={() => askMore()}>
                {intl.formatMessage({ id: 'Allow reading posts on Social.', defaultMessage: 'Allow reading posts on Social.' })}
              </button>
            ) : undefined}
          </div>
        ) : undefined}
      </div>
      <div className="group" data-setting="social-live">
        <Switch on={liveOn} set={pressLive} disabled={livePressed !== undefined}>
          {intl.formatMessage({ id: 'Share live activity', defaultMessage: 'Share live activity' })}
        </Switch>
        {liveAsked ? <button type="button" className="line link" onClick={() => { void social.setup('apps') }}>{askLine}</button> : undefined}
        {liveOn && typeof shown === 'boolean' && (
          <ActivityDestination
            name={intl.formatMessage({ id: 'Friends on Social', defaultMessage: 'Friends on Social' })}
            status={shown
              ? intl.formatMessage({ id: 'On#live activity', defaultMessage: 'On', description: 'live activity' })
              : intl.formatMessage({ id: 'Off#live activity', defaultMessage: 'Off', description: 'live activity' })}
            action={shown
              ? intl.formatMessage({ id: 'Change', defaultMessage: 'Change' })
              : intl.formatMessage({ id: 'Turn on', defaultMessage: 'Turn on' })}
            open={() => social.setup('apps')}
          />
        )}
        {liveOn && <DiscordConnection access={access}/>}
      </div>
      {liveOn && ready?.activity && (
        <div data-setting="discord-party" css={css`padding-inline-start: 1.6rem;`}>
          <Switch on={discordParty} set={setDiscordParty}>
            {intl.formatMessage({ id: 'Start watch parties and share invites in your live activity', defaultMessage: 'Start watch parties and share invites in your live activity' })}
          </Switch>
        </div>
      )}
      {on || liveOn ? (
        <div className="row" data-setting="social-never">
          {picked.length ? (
            <div css={chipsStyle}>
              {picked.map(value => <FilterChip key={value} label={labelOf(value)} onRemove={() => setNeverPosted(picked.filter(other => other !== value))}/>)}
            </div>
          ) : undefined}
          <FilterSelect
            label={intl.formatMessage({ id: 'Never post titles tagged', defaultMessage: 'Never post titles tagged' })}
            options={options}
            selected={picked}
            onChange={setNeverPosted}
            multiple
            searchable={intl.formatMessage({ id: 'Filter genres & tags', defaultMessage: 'Filter genres & tags' })}
            allowCustom
            empty={intl.formatMessage({ id: 'None#no genre or tag picked', defaultMessage: 'None', description: 'no genre or tag picked' })}
          />
        </div>
      ) : undefined}
      <div className="group" data-setting="friend-lists">
        <Switch on={friendsPressed ?? (granted || !!waiting)} set={pressFriends} disabled={friendsPressed !== undefined}>
          {intl.formatMessage({ id: 'Show friends’ activity on titles', defaultMessage: 'Show friends’ activity on titles' })}
        </Switch>
        {waiting && <button type="button" className="line link" onClick={() => { void social.setup('apps') }}>{askLine}</button>}
      </div>
    </div>
  )
}
