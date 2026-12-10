import type { LiveActivityState, PublishingState } from '../../social'

import { css } from '@emotion/react'
import { useEffect, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import FilterSelect, { chipsStyle, FilterChip } from '../../components/filter-select'
import { site } from '../../site'
import { social, SOCIAL_SITE } from '../../social'
import { ADULT, ADULT_WORD, kindsAsked, pickKey, POST_CATEGORIES, readSocialChoices, setNeverPosted, setPosted, watchSocialChoices, type PostCategory } from '../../social/choices'
import { useSetting } from '../../utils/use-setting'
import { genreLabel, SITE_GENRES } from '../search/params'
import { Switch, switchesStyle } from './playback'

const style = css`
  .group { display: flex; flex-direction: column; gap: 1rem; }
  .line { align-self: flex-start; padding: 0 1.6rem; font-size: 1.4rem; }
  .posts { display: flex; flex-direction: column; gap: 1rem; margin-inline-start: 2.4rem; }
  /* the picker's own label is the row's title, as a row's h3 reads */
  .row .label { font-size: 1.6rem; font-weight: 600; color: #fff; }
`

/**
 * What stub posts to the viewer's Social page. Post to Social is read from Social when shown and when the page comes
 * back into view; only a press turns it on, which installs Social and asks the viewer there. While it is on, a switch
 * per category of title and the genres and tags whose titles are never posted show under it, with the search page's
 * picker offering 18+ first, then the genres the search page offers, and any tag typed. Turning a book's category on
 * is the press that asks Social for reads, and while Social has not allowed them a line links there and asks again.
 * Share live activity on Social, below, is read and pressed the same way; a refusal Social gives both, which is the
 * account's whatever was asked, reads once, under Post to Social.
 */
export const TrackingSection = () => {
  const intl = useIntl()
  const [current, setCurrent] = useState<PublishingState>()
  const [pressed, setPressed] = useState<boolean>()
  const [liveCurrent, setLiveCurrent] = useState<LiveActivityState>()
  const [livePressed, setLivePressed] = useState<boolean>()
  const { posted, never } = useSetting(readSocialChoices, watchSocialChoices)

  useEffect(() => {
    let live = true
    const read = () => {
      if (document.visibilityState === 'hidden') return
      void social.publishing().then(state => { if (live) setCurrent(state) })
      void social.liveActivity().then(state => { if (live) setLiveCurrent(state) })
    }
    read()
    document.addEventListener('visibilitychange', read)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', read)
    }
  }, [])

  const press = (on: boolean) => {
    setPressed(on)
    void (on ? social.allowPublishing({ kinds: kindsAsked(readSocialChoices()) }) : social.stopPublishing()).then(state => {
      setCurrent(state)
      setPressed(undefined)
    })
  }

  const pressLive = (on: boolean) => {
    setLivePressed(on)
    void (on ? social.allowLiveActivity() : social.stopLiveActivity()).then(state => {
      setLiveCurrent(state)
      setLivePressed(undefined)
    })
  }

  // Social shows the viewer its card again on every ask, so stub asks for the kinds it lacks on two presses only: the
  // one that turns on a category posting a new kind, and the line's below. A refusal there leaves what Social last said.
  const askMore = () => {
    const kinds = kindsAsked(readSocialChoices())
    if (current?.state === 'allowed' && kinds.some(kind => !current.kinds.includes(kind))) {
      void social.allowPublishing({ kinds }).then(state => { if (state.state === 'allowed') setCurrent(state) })
    }
  }
  const post = (category: PostCategory, value: boolean) => {
    const before = kindsAsked(readSocialChoices())
    setPosted(category, value)
    if (kindsAsked(readSocialChoices()).some(kind => !before.includes(kind))) askMore()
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

  const statusLines = (state: string | undefined) => {
    const ask = state === 'asked' ? intl.formatMessage({ id: 'Allow it on Social.', defaultMessage: 'Allow it on Social.' })
      : state === 'no-name' ? intl.formatMessage({ id: 'Pick a name on Social first.', defaultMessage: 'Pick a name on Social first.' })
      : undefined
    const refusal = state === 'locked' ? intl.formatMessage({ id: "The FKN account's storage is locked on this device", defaultMessage: "The FKN account's storage is locked on this device" })
      : state && !ask && state !== 'allowed' && state !== 'off' ? intl.formatMessage({ id: 'Social is not available right now. Try again later.', defaultMessage: 'Social is not available right now. Try again later.' })
      : undefined
    return { ask, refusal }
  }

  const state = current?.state
  const on = pressed ?? (state === 'allowed' || state === 'asked')
  const { ask, refusal } = statusLines(state)
  const unread = current?.state === 'allowed' && kindsAsked({ posted }).includes('read') && !current.kinds.includes('read')

  const liveState = liveCurrent?.state
  const liveOn = livePressed ?? (liveState === 'allowed' || liveState === 'asked')
  const { ask: liveAsk, refusal: liveRefusal } = statusLines(liveState === state && liveState !== 'asked' ? undefined : liveState)

  return (
    <div css={[switchesStyle, style]}>
      <div className="group" data-setting="social">
        <Switch on={on} set={press} disabled={pressed !== undefined}>
          {intl.formatMessage({ id: 'Post to Social', defaultMessage: 'Post to Social' })}
        </Switch>
        {ask ? <a className="line link" href={SOCIAL_SITE} target="_blank" rel="noreferrer">{ask}</a> : undefined}
        {refusal ? <p className="line note error">{refusal}</p> : undefined}
        {on ? (
          <div className="posts">
            {POST_CATEGORIES.map(({ id, label }) => (
              <Switch key={id} on={posted[id]} set={value => post(id, value)}>{intl.formatMessage(label)}</Switch>
            ))}
            {unread ? (
              <a className="line link" href={SOCIAL_SITE} target="_blank" rel="noreferrer" onClick={askMore}>
                {intl.formatMessage({ id: 'Allow reading posts on Social.', defaultMessage: 'Allow reading posts on Social.' })}
              </a>
            ) : undefined}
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
          </div>
        ) : undefined}
      </div>
      <div className="group" data-setting="social-live">
        <Switch on={liveOn} set={pressLive} disabled={livePressed !== undefined}>
          {intl.formatMessage({ id: 'Share live activity on Social', defaultMessage: 'Share live activity on Social' })}
        </Switch>
        {liveAsk ? <a className="line link" href={SOCIAL_SITE} target="_blank" rel="noreferrer">{liveAsk}</a> : undefined}
        {liveRefusal ? <p className="line note error">{liveRefusal}</p> : undefined}
      </div>
    </div>
  )
}
