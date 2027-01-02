import type { ComponentChildren } from 'preact'

import { languageTag } from '@banou/media-player/language'
import { useId, useMemo } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { switchStyle } from '../../components/switch-style'
import { bestLanguage, contentLanguage, OFFERED } from '../../i18n/languages'
import { settings } from '../../settings-store'
import { automaticCompletion } from '../../utils/automatic-completion'
import { readAutoplay, setAutoplay, watchAutoplay } from '../../utils/autoplay'
import { readBlurEpisodeScores, setBlurEpisodeScores, watchBlurEpisodeScores } from '../../utils/blur-episode-scores'
import { hideEpisodeSpoilers } from '../../utils/episode-spoilers'
import { autoSkipSegments, skipFiller } from '../../utils/episode-skips'
import { readOpenInNewTab, setOpenInNewTab, watchOpenInNewTab } from '../../utils/open-in-new-tab'
import { useSetting } from '../../utils/use-setting'
import { readWatchSourceView, setWatchSourceView, watchWatchSourceView, type WatchSourceView } from '../../utils/watch-source-view'
import {
  ALWAYS_SUBTITLES_KEY, AUDIO_LANGUAGE_KEY, keepAlwaysSubtitles, keepAudioLanguage, keepSubtitleLanguage, OFF, ON, ORIGINAL,
  SUBTITLE_LANGUAGE_KEY, watchTrackLanguages,
} from '../../utils/track-languages'
import { languageName } from './language'

/** A setting's row: its label and an on and off switch, which `set` hears turned. */
export const Switch = ({ children, on, set, disabled }: { children: ComponentChildren, on: boolean, set: (on: boolean) => void, disabled?: boolean }) => (
  <label className="switch">
    {children}
    <input
      type="checkbox"
      role="switch"
      css={switchStyle}
      checked={on}
      disabled={disabled}
      onChange={event => set((event.target as HTMLInputElement).checked)}
    />
  </label>
)

/**
 * A language setting: Automatic, naming the viewer's language as the Language section's Automatic does, then `first`,
 * then each offered language by name, and a language a player reported that none of them is, by its name or as reported.
 */
const LanguageRow = ({ title, setting, value, first, pick }: {
  title: string
  setting: string
  value: string | null
  first: { value: string, label: string }
  pick: (value: string | undefined) => void
}) => {
  const intl = useIntl()
  const id = useId()
  const nameOf = (tag: string) => languageName(tag, intl.locale)
  const byName = useMemo(() => {
    const { compare } = new Intl.Collator(intl.locale)
    return OFFERED.map(tag => ({ value: tag, label: nameOf(tag) })).sort((a, b) => compare(a.label, b.label))
  }, [intl])
  const listed = (option: string) => option === first.value || OFFERED.includes(option)
  const tag = languageTag(value ?? undefined)
  const shown = value === null ? '' : listed(value) ? value : tag && OFFERED.includes(tag) ? tag : value
  const reported = shown === '' || listed(shown) ? [] : [{ value: shown, label: tag ? nameOf(tag) : shown }]
  const viewer = contentLanguage()
  return (
    <div className="row" data-setting={setting}>
      <div className="head">
        <h3 id={id}>{title}</h3>
      </div>
      <select aria-labelledby={id} value={shown} onChange={event => pick(event.currentTarget.value || undefined)}>
        <option value="">{intl.formatMessage({ id: 'Automatic ({language})', defaultMessage: 'Automatic ({language})' }, { language: nameOf(bestLanguage([viewer], OFFERED) ?? viewer) })}</option>
        {[first, ...reported, ...byName].map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </div>
  )
}

/** How watch sources appear on the watch page: Cards (one card per source) or List (unified list). */
const SourceViewRow = ({ value, pick }: {
  value: WatchSourceView
  pick: (view: WatchSourceView) => void
}) => {
  const intl = useIntl()
  const id = useId()
  return (
    <div className="row" data-setting="watch-source-view">
      <div className="head">
        <h3 id={id}>{intl.formatMessage({ id: 'Watch sources view', defaultMessage: 'Watch sources view' })}</h3>
      </div>
      <select aria-labelledby={id} value={value} onChange={event => pick(event.currentTarget.value === 'list' ? 'list' : 'cards')}>
        <option value="cards">{intl.formatMessage({ id: 'Cards', defaultMessage: 'Cards' })}</option>
        <option value="list">{intl.formatMessage({ id: 'List', defaultMessage: 'List' })}</option>
      </select>
    </div>
  )
}

/**
 * The player's settings: whether an episode's end opens the next one by itself, whether episodes open in a new tab,
 * how watch sources are shown, and the audio and subtitles a player starts in, which a pick in a player also sets.
 * The play order is on the source cards.
 */
export const PlaybackSection = () => {
  const intl = useIntl()
  const autoplay = useSetting(readAutoplay, watchAutoplay)
  const filler = useSetting(skipFiller.read, skipFiller.watch)
  const segments = useSetting(autoSkipSegments.read, autoSkipSegments.watch)
  const completion = useSetting(automaticCompletion.read, automaticCompletion.watch)
  const openInNewTab = useSetting(readOpenInNewTab, watchOpenInNewTab)
  const blurEpisodeScores = useSetting(readBlurEpisodeScores, watchBlurEpisodeScores)
  const hideSpoilers = useSetting(hideEpisodeSpoilers.read, hideEpisodeSpoilers.watch)
  const sourceView = useSetting(readWatchSourceView, watchWatchSourceView)
  const audio = useSetting(() => settings.getItem(AUDIO_LANGUAGE_KEY), watchTrackLanguages)
  const subtitles = useSetting(() => settings.getItem(SUBTITLE_LANGUAGE_KEY), watchTrackLanguages)
  const always = useSetting(() => settings.getItem(ALWAYS_SUBTITLES_KEY) === ON, watchTrackLanguages)
  return (
    <>
      <div className="rows">
        <Switch on={autoplay} set={setAutoplay}>
          {intl.formatMessage({ id: 'Autoplay next episode', defaultMessage: 'Autoplay next episode' })}
        </Switch>
        <Switch on={filler} set={skipFiller.set} disabled={!autoplay}>
          {intl.formatMessage({ id: 'Skip filler during autoplay', defaultMessage: 'Skip filler during autoplay' })}
        </Switch>
        <Switch on={segments} set={autoSkipSegments.set}>
          {intl.formatMessage({ id: 'Skip repeated openings, endings and recaps', defaultMessage: 'Skip repeated openings, endings and recaps' })}
        </Switch>
        <Switch on={completion} set={automaticCompletion.set}>
          {intl.formatMessage({ id: 'Mark as watched at 85%', defaultMessage: 'Mark as watched at 85%' })}
        </Switch>
        <Switch on={openInNewTab} set={setOpenInNewTab}>
          {intl.formatMessage({ id: 'Open episodes in a new tab', defaultMessage: 'Open episodes in a new tab' })}
        </Switch>
        <Switch on={blurEpisodeScores} set={setBlurEpisodeScores} disabled={hideSpoilers}>
          {intl.formatMessage({ id: 'Blur episode ratings', defaultMessage: 'Blur episode ratings' })}
        </Switch>
        <Switch on={hideSpoilers} set={hideEpisodeSpoilers.set}>
          {intl.formatMessage({ id: 'Hide episode spoilers', defaultMessage: 'Hide episode spoilers' })}
        </Switch>
        <SourceViewRow value={sourceView} pick={setWatchSourceView} />
      </div>
      <div className="rows">
        <LanguageRow
          title={intl.formatMessage({ id: 'Audio language', defaultMessage: 'Audio language' })}
          setting="audio-language"
          value={audio}
          first={{ value: ORIGINAL, label: intl.formatMessage({ id: 'Original#the audio language a work was made in', defaultMessage: 'Original', description: 'the audio language a work was made in' }) }}
          pick={keepAudioLanguage}
        />
        <LanguageRow
          title={intl.formatMessage({ id: 'Subtitle language', defaultMessage: 'Subtitle language' })}
          setting="subtitle-language"
          value={subtitles}
          first={{ value: OFF, label: intl.formatMessage({ id: 'Off#subtitles turned off', defaultMessage: 'Off', description: 'subtitles turned off' }) }}
          pick={keepSubtitleLanguage}
        />
        <Switch on={always} set={keepAlwaysSubtitles}>
          {intl.formatMessage({ id: 'Always show subtitles', defaultMessage: 'Always show subtitles' })}
        </Switch>
      </div>
    </>
  )
}
