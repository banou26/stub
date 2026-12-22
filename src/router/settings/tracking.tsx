import type { Access } from '../../social'

import { css } from '@emotion/react'
import { useEffect, useId, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import FilterSelect, { chipsStyle, FilterChip } from '../../components/filter-select'
import { site } from '../../site'
import { social } from '../../social'
import { discordState, openDiscord } from '../../social/discord'
import { allowedHosts, FRIEND_TRACKER_HOSTS, friendClient } from '../../social/friend-access'
import { ADULT, ADULT_WORD, kindsAsked, pickKey, POST_CATEGORIES, readDiscordParty, readSocialChoices, setDiscordParty, setNeverPosted, setPosted, watchDiscordParty, watchSocialChoices, type PostCategory } from '../../social/choices'
import { useSetting } from '../../utils/use-setting'
import { genreLabel, SITE_GENRES } from '../search/params'
import { Switch, switchesStyle } from './playback'

const style = css`
  .group { display: flex; flex-direction: column; gap: 1rem; }
  .line { align-self: flex-start; padding: 0 1.6rem; font-size: 1.4rem; }
  .posts { display: flex; flex-direction: column; gap: 1rem; margin-inline-start: 2.4rem; }
  /* the picker's own label is the row's title, as a row's h3 reads */
  .row .label { font-size: 1.6rem; font-weight: 600; color: #fff; }
  /* a press that opens Social reads as the link it was */
  button.link { border: none; border-radius: 0; background: none; color: #f47521; font-weight: inherit; line-height: inherit; text-align: start; }
  button.link:hover { color: #ff8a3d; }
  .destination {
    display: grid;
    grid-template-columns: minmax(0, 1fr) fit-content(50%);
    align-items: center;
    gap: 1rem;
    padding-inline: 1.6rem;
    overflow-wrap: anywhere;
    color: rgba(255, 255, 255, 0.74);
    font-size: 1.4rem;
  }
  .destination > span { display: flex; flex-wrap: wrap; gap: 0.2rem 1rem; }
  .destination strong { color: #fff; font-weight: 600; }
  .destination[data-discord-state="expired"] { color: #ffbc85; }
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
    <div className="row" css={switchesStyle}>
      <p role="status">{intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })}</p>
    </div>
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
  const friends = friendClient(social)
  const granted = allowedHosts(access).length > 0
  const waiting = !granted && ready?.asked.some((name: string) => name === 'friendLinks')
  const pressFriends = (on: boolean) => {
    if (!friends || friendsPressed !== undefined) return
    const answer = on ? friends.ask({ friendLinks: FRIEND_TRACKER_HOSTS }) : friends.stop('friendLinks')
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
  // Social 0.1.4 passes the hosted package's answer through without declaring this field.
  const shown = ready?.activity && 'shownToFriends' in ready ? ready.shownToFriends : undefined

  return (
    <div css={[switchesStyle, style]}>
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
        <div data-setting="discord-party" css={css`margin-inline-start: 2.4rem;`}>
          <Switch on={discordParty} set={setDiscordParty}>
            {intl.formatMessage({ id: 'Start watch parties and share invites in your live activity', defaultMessage: 'Start watch parties and share invites in your live activity' })}
          </Switch>
        </div>
      )}
      {friends && (
        <div className="group" data-setting="friend-lists">
          <Switch on={friendsPressed ?? (granted || !!waiting)} set={pressFriends} disabled={friendsPressed !== undefined}>
            {intl.formatMessage({ id: 'Show friends’ activity on titles', defaultMessage: 'Show friends’ activity on titles' })}
          </Switch>
          {waiting && <button type="button" className="line link" onClick={() => { void social.setup('apps') }}>{askLine}</button>}
        </div>
      )}
      {on || liveOn ? (
        <div className="row" data-setting="social-never">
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
          {picked.length ? (
            <div css={chipsStyle}>
              {picked.map(value => <FilterChip key={value} label={labelOf(value)} onRemove={() => setNeverPosted(picked.filter(other => other !== value))}/>)}
            </div>
          ) : undefined}
        </div>
      ) : undefined}
    </div>
  )
}
