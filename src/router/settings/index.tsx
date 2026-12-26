import type { FknBackend } from '../../utils/fkn-backend'

import { css } from '@emotion/react'
import { useEffect, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useLocationProperty } from 'wouter/use-browser-location'

import { detectBackend } from '../../utils/fkn-backend'
import { scrollToTop } from '../scroll-reset'
import { EpisodeSettings } from '../home/episode-notifications'
import { DiscoverySwitch } from '../home/discovery-switch'
import { Appearance } from './appearance'
import { LanguageSection } from './language'
import { PlaybackSection } from './playback'
import { SETTINGS_SECTIONS, sectionFromHash } from './sections'
import { SourcesSection } from './sources'
import { ActivitySettings } from './activity'
import { TrackingSection } from './tracking'
import { sectionStyle } from './style'
import { crunchyroll, prime, settingsSaved, sites, status } from './wiring'

const style = css`
  display: grid;
  grid-template-columns: 17rem minmax(0, 1fr);
  column-gap: 4rem;
  max-width: 108rem;
  margin: 0 auto;
  padding: calc(var(--stub-header-height) + 3rem) 3rem 6rem;
  color: rgba(255, 255, 255, 0.8);

  & > h1 {
    grid-column: 1 / -1;
    font-size: 3rem;
    font-weight: 700;
    color: #fff;
    margin-bottom: 2.4rem;
  }

  .index {
    position: sticky;
    top: calc(var(--stub-header-height) + 2rem);
    align-self: start;
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .index a {
    padding: 0.8rem 1.2rem;
    border-radius: 0.6rem;
    font-size: 1.5rem;
    color: rgba(255, 255, 255, 0.6);
    transition: background 0.15s, color 0.15s;
  }

  .index a:hover { background: rgba(255, 255, 255, 0.06); color: #fff; }
  .index a[aria-current='true'] { background: rgba(255, 255, 255, 0.1); color: #fff; }
  .index a:focus-visible { outline: 2px solid rgba(255, 255, 255, 0.8); outline-offset: 2px; }

  @media (max-width: 768px) {
    grid-template-columns: minmax(0, 1fr);
    padding: calc(var(--stub-header-height) + 2rem) 1.6rem 4rem;

    & > h1 { margin-bottom: 1.4rem; }

    .index {
      position: static;
      flex-direction: row;
      flex-wrap: wrap;
      gap: 0.8rem;
      margin-bottom: 2.4rem;
    }

    .index a {
      padding: 0.6rem 1.4rem;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 2rem;
      font-size: 1.4rem;
    }

    .index a[aria-current='true'] { background: #fff; color: #000; border-color: #fff; }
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

  useEffect(() => {
    let cancelled = false
    void detectBackend().then(detected => { if (!cancelled) setBackend(detected) })
    return () => { cancelled = true }
  }, [])

  return (
    <div css={style}>
      <h1>{intl.formatMessage({ id: 'Settings', defaultMessage: 'Settings' })}</h1>
      <nav className="index" aria-label={intl.formatMessage({ id: 'Settings categories', defaultMessage: 'Settings categories' })}>
        {SETTINGS_SECTIONS.map(section => (
          <a key={section.id} href={`#${section.id}`} aria-current={current === section ? 'true' : undefined} onClick={scrollToTop}>{intl.formatMessage(section.title)}</a>
        ))}
      </nav>
      <section css={sectionStyle} data-section={current.id} aria-labelledby="settings-section-title">
        <h2 id="settings-section-title">{intl.formatMessage(current.title)}</h2>
        {current.id === 'sources' ? <SourcesSection backend={backend} crunchyroll={crunchyroll} prime={prime} sites={sites} status={status}/>
          : current.id === 'tracking' ? <div className="rows"><DiscoverySwitch/><EpisodeSettings/><ActivitySettings sites={sites}/><TrackingSection/></div>
          : current.id === 'playback' ? <PlaybackSection/>
          : current.id === 'appearance' ? <Appearance/>
          : <LanguageSection saved={settingsSaved}/>}
      </section>
    </div>
  )
}

export default Settings
