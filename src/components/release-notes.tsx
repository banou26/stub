import { css } from '@emotion/react'
import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

const style = css`
  margin-block-start: 1.6rem;
  &.rows > button {
    min-height: 4.8rem;
    justify-content: space-between;
    padding-inline: var(--settings-pad);
    border: none;
    border-radius: 1.1rem;
    font-size: inherit;
    text-align: start;
    background: transparent;
  }
  button[aria-expanded=true] svg { rotate: 180deg; }
  section { padding: 1.6rem var(--settings-pad); }
  h3 { font-variant-numeric: tabular-nums; }
  h3:first-of-type { color: var(--settings-accent); }
  ul { margin-block-start: .6rem; padding-inline-start: 1.8rem; list-style: disc; color: var(--stub-text, #dddde2); }
  li + li { margin-block-start: .4rem; }
  li::marker { color: var(--settings-muted); }
  ul + h3 { margin-block-start: 1.6rem; }
`

const tracker = 'v0.0.148-site.67'
const discovery = 'v0.0.148-site.66'
const episodeGuide = 'v0.0.148-site.65'
const navigation = 'v0.0.148-site.64'
const shortcuts = 'Ctrl+K · ⌘K · /'

const Highlights = () => {
  const intl = useIntl()
  const build = [`v${__STUB_VERSION__}`, __STUB_COMMIT__].filter(Boolean).join(' ')
  return (
    <>
      <h3>{intl.formatMessage({ id: 'Current version', defaultMessage: 'Current version' })} <bdi dir="ltr">{build}</bdi></h3>
      <ul>
        <li>{intl.formatMessage({ id: 'Color theme', defaultMessage: 'Color theme' })}</li>
        <li>{intl.formatMessage({ id: 'Interface size', defaultMessage: 'Interface size' })}</li>
        <li>{intl.formatMessage({ id: 'Miniplayer', defaultMessage: 'Miniplayer' })}</li>
        <li>{intl.formatMessage({ id: 'Browse saved and recent titles offline', defaultMessage: 'Browse saved and recent titles offline' })}</li>
      </ul>
      <h3><bdi dir="ltr">{tracker}</bdi></h3>
      <ul>
        <li>{intl.formatMessage({ id: 'Edit details', defaultMessage: 'Edit details' })}</li>
        <li>{intl.formatMessage({ id: 'Mark as watched at 85%', defaultMessage: 'Mark as watched at 85%' })}</li>
        <li>{intl.formatMessage({ id: 'Opening and ending previews', defaultMessage: 'Opening and ending previews' })}</li>
        <li>{intl.formatMessage({ id: 'Show adult titles', defaultMessage: 'Show adult titles' })}</li>
      </ul>
      <h3><bdi dir="ltr">{discovery}</bdi></h3>
      <ul>
        <li>{intl.formatMessage({ id: 'Browse trending titles, all-time hits and genres on Home', defaultMessage: 'Browse trending titles, all-time hits and genres on Home' })}</li>
        <li>{intl.formatMessage({ id: 'Read forum discussions on title pages', defaultMessage: 'Read forum discussions on title pages' })}</li>
        <li>{intl.formatMessage({ id: 'See friends’ episode progress', defaultMessage: 'See friends’ episode progress' })}</li>
      </ul>
      <h3><bdi dir="ltr">{episodeGuide}</bdi></h3>
      <ul>
        <li>{intl.formatMessage({ id: 'Filler and recap badges', defaultMessage: 'Filler and recap badges' })}</li>
        <li>{intl.formatMessage({ id: 'Skip filler during autoplay', defaultMessage: 'Skip filler during autoplay' })}</li>
        <li>{intl.formatMessage({ id: 'Skip repeated openings, endings and recaps', defaultMessage: 'Skip repeated openings, endings and recaps' })}</li>
        <li>{intl.formatMessage({ id: 'Show Sequels You Missed on Home', defaultMessage: 'Show Sequels You Missed on Home' })}</li>
      </ul>
      <h3><bdi dir="ltr">{navigation}</bdi></h3>
      <ul>
        <li>{intl.formatMessage({ id: 'Title language', defaultMessage: 'Title language' })}</li>
        <li>{intl.formatMessage({ id: 'Hide episode spoilers', defaultMessage: 'Hide episode spoilers' })}</li>
        <li>{intl.formatMessage({ id: 'Search or jump to…', defaultMessage: 'Search or jump to…' })} <bdi dir="ltr">{shortcuts}</bdi></li>
        <li>{intl.formatMessage({ id: 'Gamepad navigation', defaultMessage: 'Gamepad navigation' })}</li>
        <li>{intl.formatMessage({ id: 'Back and Forward buttons', defaultMessage: 'Back and Forward buttons' })}</li>
      </ul>
    </>
  )
}

export const ReleaseNotes = () => {
  const intl = useIntl()
  const title = useId()
  const notes = useId()
  const [open, setOpen] = useState(false)
  return (
    <div className="rows" css={style}>
      <button type="button" id={title} aria-controls={notes} aria-expanded={open}
        onClick={() => setOpen(value => !value)}
        onKeyDown={event => {
          if (!open || event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          setOpen(false)
        }}>
        {intl.formatMessage({ id: 'What’s new', defaultMessage: 'What’s new' })}
        <ChevronDown size={18} aria-hidden="true"/>
      </button>
      <section id={notes} aria-labelledby={title} hidden={!open}>
        {open && <Highlights/>}
      </section>
    </div>
  )
}
