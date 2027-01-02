import { css } from '@emotion/react'
import { ChevronRight } from 'lucide-react'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'

import { getRoutePath, Route } from '../path'

export const FOR_YOU_PATH = '/search?view=for-you'

const style = css`
  display: flex;
  align-items: center;
  gap: clamp(1.2rem, 3vw, 3rem);
  margin-block-end: 1.6rem;
  border-bottom: 1px solid var(--stub-edge, #ffffff26);
  font-size: 1.8rem;
  font-weight: 600;
  color: var(--stub-muted, #aaa);

  button, a {
    min-height: 4.4rem;
    padding: 0.8rem 0;
    background: none;
    border: 0;
    color: inherit;
    font: inherit;
    cursor: pointer;
    &:hover { color: var(--stub-text, #fff); }
    &:focus-visible { outline: 2px solid var(--stub-text, #fff); outline-offset: 2px; }
  }
  button {
    min-width: 0;
    align-self: stretch;
    text-align: start;
    overflow-wrap: anywhere;
    border-bottom: 2px solid transparent;
    margin-block-end: -1px;
  }
  button[aria-pressed="true"] { color: var(--stub-text, #fff); border-color: currentColor; }
  a {
    width: 4.4rem;
    flex-shrink: 0;
    margin-inline-start: auto;
    display: grid;
    place-items: center;
    svg:dir(rtl) { scale: -1 1; }
  }
  @media (max-width: 768px) { font-size: 1.6rem; }
`

/** Home's arrow opens the full page for the active tab. Search keeps its filters in Browse. */
export const DiscoveryTabs = ({ home = false, personal, choose }: {
  home?: boolean
  personal: boolean
  choose: (value: boolean) => void
}) => {
  const intl = useIntl()
  const label = personal
    ? intl.formatMessage({ id: 'Recommended for you', defaultMessage: 'Recommended for you' })
    : intl.formatMessage({ id: 'Calendar', defaultMessage: 'Calendar' })
  return (
    <div css={style} className="discovery-tabs">
      <button type="button" aria-pressed={!personal} onClick={() => choose(false)}>
        {home ? intl.formatMessage({ id: 'Coming up', defaultMessage: 'Coming up' }) : intl.formatMessage({ id: 'Browse', defaultMessage: 'Browse' })}
      </button>
      <button type="button" aria-pressed={personal} onClick={() => choose(true)}>
        {intl.formatMessage({ id: 'For you', defaultMessage: 'For you' })}
      </button>
      {home && <Link to={personal ? FOR_YOU_PATH : getRoutePath(Route.CALENDAR)} aria-label={label} title={label}>
        <ChevronRight aria-hidden="true" size={22}/>
      </Link>}
    </div>
  )
}
