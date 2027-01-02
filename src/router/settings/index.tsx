import type { FknBackend } from '../../utils/fkn-backend'

import { css } from '@emotion/react'
import { CirclePlay, Languages, Layers, ListChecks, Palette, Plug } from 'lucide-react'
import { useEffect, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useLocationProperty } from 'wouter/use-browser-location'

import { detectBackend } from '../../utils/fkn-backend'
import { scrollToTop } from '../scroll-reset'
import { EpisodeSettings } from '../home/episode-notifications'
import { DiscoverySwitch } from '../home/discovery-switch'
import { ReleaseNotes } from '../../components/release-notes'
import { Appearance } from './appearance'
import { LanguageSection } from './language'
import { PlaybackSection } from './playback'
import { PluginsSection } from './plugins'
import { SETTINGS_SECTIONS, sectionFromHash } from './sections'
import { SourcesSection } from './sources'
import { ActivitySettings } from './activity'
import { TrackingSection } from './tracking'
import { sectionStyle } from './style'
import { crunchyroll, prime, settingsSaved, sites, status } from './wiring'

const icons = { sources: Layers, plugins: Plug, tracking: ListChecks, playback: CirclePlay, appearance: Palette, language: Languages }

const style = css`
  --settings-panel: var(--stub-surface, #181819);
  --settings-line: var(--stub-line, #303033);
  --settings-muted: var(--stub-muted, #aaaab0);
  --settings-accent: var(--stub-accent, #ff9554);
  --settings-pad: 1.6rem;
  display: grid;
  grid-template-columns: 19rem minmax(0, 1fr);
  gap: 4rem;
  max-width: 110rem;
  margin-inline: auto;
  padding: calc(var(--stub-header-height) + 3rem) 2.8rem 5rem;
  color: var(--stub-text, #ededee);
  font-size: 1.4rem;
  line-height: 1.45;
  overflow-wrap: anywhere;

  h1, #settings-section-title {
    color: var(--stub-text, #fafafa);
    font-size: 2.3rem;
    font-weight: 650;
    line-height: 1.3;
    letter-spacing: -.025em;
    margin-block-end: 1.8rem;
  }

  .sidebar {
    position: sticky;
    inset-block-start: calc(var(--stub-header-height) + 2rem);
    align-self: start;
    min-width: 0;
  }

  h1 { padding-inline-start: 1.2rem; }
  .index { display: grid; gap: .3rem; }
  .index a {
    display: flex;
    align-items: center;
    gap: 1.1rem;
    min-height: 4rem;
    padding: .7rem 1.2rem;
    border-radius: .8rem;
    font-weight: 500;
    color: var(--stub-muted, #b9b9bf);
  }
  .index svg { flex: none; }
  .index a:hover { color: var(--stub-text, #fff); background: var(--stub-control, #ffffff0b); }
  .index a[aria-current] { color: var(--settings-accent); background: var(--stub-tint, #ff88421c); font-weight: 600; }

  & :is(a, button, select, input, textarea):focus-visible {
    outline: 2px solid var(--settings-accent);
    outline-offset: 2px;
  }

  @media (max-width: 960px) {
    grid-template-columns: 16.5rem minmax(0, 1fr);
    gap: 2.4rem;
    padding-inline: 2rem;
  }

  @media (max-width: 768px) {
    --settings-pad: 1.3rem;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.6rem;
    padding: calc(var(--stub-header-height) + 1.6rem) 1.6rem 3.2rem;
    .sidebar { position: static; }
    h1 { padding: 0; margin-block-end: .8rem; }
    .index {
      display: flex;
      flex-wrap: wrap;
      gap: 0 1.6rem;
      border-block-end: 1px solid var(--settings-line);
    }
    .index a {
      min-height: 3.8rem;
      padding: .6rem 0;
      font-size: 1.3rem;
      border-radius: 0;
      border-block-end: 2px solid transparent;
      margin-block-end: -1px;
      gap: .6rem;
    }
    .index a[aria-current] { border-color: currentColor; background: none; }
    #settings-section-title { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  }
  @media (max-width: 560px) {
    .index { column-gap: 1.2rem; }
    .index svg { display: none; }
    .index a { font-size: 1.25rem; }
  }
  @media (max-width: 382px) {
    .index { gap: .2rem .5rem; border: none; }
    .index a {
      flex: 1 0 30%;
      justify-content: center;
      text-align: center;
      border: 0;
      border-radius: .6rem;
      background: var(--stub-control, #ffffff08);
      margin-block-end: 0;
    }
    .index a[aria-current] { background: var(--stub-tint, #ff88421c); }
  }
`

const currentHash = () => location.hash

// The panel carries no id a category's fragment names, so following a category link never scrolls the
// page to it: the link scrolls to the top itself, and only the panel changes. The fragment is read
// through wouter's location subscription because a <Link to="/settings"> drops it with a pushState,
// which sends no hashchange.
const Settings = () => {
  const intl = useIntl()
  const [backend, setBackend] = useState<FknBackend>()
  const id = sectionFromHash(useLocationProperty(currentHash))
  const current = SETTINGS_SECTIONS.find(section => section.id === id)!
  const title = <h2 id="settings-section-title">{intl.formatMessage(current.title)}</h2>

  useEffect(() => {
    let cancelled = false
    void detectBackend().then(detected => { if (!cancelled) setBackend(detected) })
    return () => { cancelled = true }
  }, [])

  return (
    <div css={style}>
      <div className="sidebar">
        <h1>{intl.formatMessage({ id: 'Settings', defaultMessage: 'Settings' })}</h1>
        <nav className="index" aria-label={intl.formatMessage({ id: 'Settings categories', defaultMessage: 'Settings categories' })}>
          {SETTINGS_SECTIONS.map(section => {
            const Icon = icons[section.id]
            return (
              <a key={section.id} href={`#${section.id}`} aria-current={current === section ? 'true' : undefined} onClick={scrollToTop}>
                <Icon size={18} strokeWidth={1.8} aria-hidden="true"/>
                {intl.formatMessage(section.title)}
              </a>
            )
          })}
        </nav>
      </div>
      <section css={sectionStyle} data-section={current.id} aria-labelledby="settings-section-title">
        {current.id !== 'sources' && title}
        {current.id === 'sources' ? <SourcesSection backend={backend} crunchyroll={crunchyroll} prime={prime} sites={sites} status={status}>{title}</SourcesSection>
          : current.id === 'plugins' ? <PluginsSection/>
          : current.id === 'tracking' ? (
            <>
              <div className="rows">
                <DiscoverySwitch grouped/>
                <EpisodeSettings/>
                <ActivitySettings sites={sites}/>
              </div>
              <TrackingSection/>
            </>
          )
          : current.id === 'playback' ? <PlaybackSection/>
          : current.id === 'appearance' ? <><Appearance/><ReleaseNotes/></>
          : <LanguageSection saved={settingsSaved}/>}
      </section>
    </div>
  )
}

export default Settings
