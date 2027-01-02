import type { MediaTheme, MediaThemeVersion } from '../../generated/graphql'

import { css } from '@emotion/react'
import { LucidePause, LucidePlay, X } from 'lucide-react'
import { useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import Paged from '../../components/paged'
import VolumeControl from '../../components/volume-control'
import YoutubeMinimalPlayer from '../../components/yt-minimal-player'
import { joinFacts, NAME_LIST } from '../../i18n'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { useSetting } from '../../utils/use-setting'

const style = css`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.6rem;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 1.4rem;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;

  & > li {
    padding: 1rem 1.2rem;
    border-radius: 0.6rem;
    background: var(--stub-control, rgba(255, 255, 255, 0.05));
  }

  .theme { display: flex; align-items: center; gap: 1rem; }
  .kind { flex: none; min-width: 3.6rem; color: var(--stub-muted, rgba(255, 255, 255, 0.7)); }
  .group { max-width: 28%; font-size: 1.2rem; color: var(--stub-muted, rgba(255, 255, 255, 0.7)); }
  .song { flex: 1 1 0; min-width: 0; }
  .artists { flex: 1 1 0; min-width: 0; text-align: end; color: var(--stub-muted, rgba(255, 255, 255, 0.7)); }

  .versions { display: flex; flex-wrap: wrap; gap: 0.4rem 1.2rem; margin-top: 0.4rem; padding-inline-start: 4.6rem; }
  .versions > * {
    display: inline-flex;
    gap: 0.6rem;
    align-items: center;
    font-size: 1.3rem;
    color: var(--stub-muted, rgba(255, 255, 255, 0.7));
  }
  .versions > button, .playback {
    background: transparent;
    border: none;
    border-radius: 0.4rem;
    padding: 0;
    min-height: 3.6rem;
    color: inherit;
    cursor: pointer;
    text-align: start;
  }
  .versions > button svg { flex: none; }
  .versions > button:hover { text-decoration: underline; }
  button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
  [role='status'] { margin-top: 0.8rem; }
  .clip {
    position: relative;
    width: min(100%, 72rem);
    aspect-ratio: 16/9;
    margin: 0.8rem auto 0;
    border-radius: 0.4rem;
    overflow: hidden;
    background: black;
  }
  .clip-controls {
    position: absolute;
    display: flex;
    align-items: center;
    gap: 0.8rem;
    bottom: 0;
    inset-inline: 0;
    padding: 0.4rem 1rem;
    background: linear-gradient(transparent, rgba(0,0,0,0.8));
    color: white;
  }
  .playback { display: grid; place-items: center; width: 3.6rem; }
  @media (max-width: 480px) {
    .versions { padding-inline-start: 0; }
    .versions > button { min-height: 4.4rem; }
    .theme { gap: 0.6rem; }
  }
`

const Preview = ({ youtubeId, label, close }: { youtubeId: string, label: string, close: () => void }) => {
  const intl = useIntl()
  const [failed, setFailed] = useState(false)
  const [paused, setPaused] = useState(false)
  const [muted, setMuted] = useState(false)
  const [volume, setVolume] = useState(0.25)
  if (failed) return <div role="status">{intl.formatMessage({ id: 'Failed to load player', defaultMessage: 'Failed to load player' })}</div>
  return (
    <div className="clip">
      <YoutubeMinimalPlayer
        url={`https://youtu.be/${youtubeId}`}
        frameLabel={label}
        paused={paused}
        volume={muted ? 0 : volume}
        onError={() => setFailed(true)}
        onFinish={close}
      />
      <div className="clip-controls">
        <button
          type="button"
          className="playback"
          aria-label={intl.formatMessage({ id: 'Play/pause', defaultMessage: 'Play/pause' })}
          aria-pressed={!paused}
          onClick={() => setPaused(value => !value)}
        >
          {paused ? <LucidePlay size={22} aria-hidden="true"/> : <LucidePause size={22} aria-hidden="true"/>}
        </button>
        <VolumeControl defaultMuted={muted} defaultVolume={0.5} onMutedUpdate={setMuted} onVolumeUpdate={setVolume}/>
      </div>
    </div>
  )
}

const ThemeRows = ({ themes }: { themes: MediaTheme[] }) => {
  const intl = useIntl()
  const [open, setOpen] = useState<string>()
  const facts = ({ version, episodes, spoiler }: MediaThemeVersion) => joinFacts([
    `v${version}`,
    episodes && (/^\d+$/.test(episodes)
      ? intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number: episodes })
      : `${intl.formatMessage({ id: 'Episodes', defaultMessage: 'Episodes' })} ${episodes}`),
    spoiler ? intl.formatMessage({ id: 'Spoiler', defaultMessage: 'Spoiler' }) : undefined,
  ])
  return (
    <ul className="themes" css={style}>
      {themes.map((theme, index) => {
        const kind = `${theme.kind}${theme.sequence ?? ''}`
        const key = (item: MediaThemeVersion) => `${index}:${item.version}:${item.youtubeId}`
        const active = theme.versions?.find(item => key(item) === open)
        return (
          <li key={index}>
            <div className="theme">
              <span className="kind">{kind}</span>
              {theme.group ? <span className="group" dir="auto">{theme.group}</span> : undefined}
              <span className="song" dir="auto">{theme.title}</span>
              <span className="artists"><bdi>{intl.formatList(theme.artists, NAME_LIST)}</bdi></span>
            </div>
            {theme.versions?.length ? (
              <div className="versions">
                {theme.versions.map(item => {
                  const label = facts(item)
                  if (!item.youtubeId) return <span key={key(item)}>{label}</span>
                  const selected = active === item
                  const action = selected
                    ? intl.formatMessage({ id: 'Close', defaultMessage: 'Close' })
                    : intl.formatMessage({ id: 'Play', defaultMessage: 'Play' })
                  return (
                    <button type="button" key={key(item)} data-theme-play aria-expanded={selected}
                      aria-label={joinFacts([action, theme.title ?? kind, label])}
                      onClick={() => setOpen(selected ? undefined : key(item))}>
                      {selected ? <X size={16} aria-hidden="true"/> : <LucidePlay size={16} aria-hidden="true"/>}
                      {label}
                    </button>
                  )
                })}
              </div>
            ) : undefined}
            {active?.youtubeId && <Preview key={open} youtubeId={active.youtubeId} label={joinFacts([theme.title ?? kind, facts(active)])} close={() => setOpen(undefined)}/>}
          </li>
        )
      })}
    </ul>
  )
}

const Themes = ({ themes, size }: { themes: MediaTheme[], size: number }) => {
  const heading = useIntl().formatMessage({ id: 'Themes', defaultMessage: 'Themes' })
  const disabled = useSetting(readDisabledSources, watchDisabledSources)
  if (disabled.includes('animethemes')) return null
  return (
    <section data-themes>
      <h2>{heading}</h2>
      <Paged items={themes} size={size} label={heading}>
        {(page, offset) => <ThemeRows key={offset} themes={page}/>}
      </Paged>
    </section>
  )
}

export default Themes
