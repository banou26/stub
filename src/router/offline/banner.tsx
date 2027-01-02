import { css } from '@emotion/react'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'

import { layer } from '../../layers'
import { getRoutePath, Route } from '../path'
import { useOffline } from './store'

const style = css`
  position: fixed;
  inset-inline-start: 1.6rem;
  inset-block-end: calc(env(safe-area-inset-bottom, 0px) + 1.6rem);
  z-index: ${layer.categoryBar};
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 1.4rem;
  max-width: calc(100vw - 3.2rem);
  overflow-wrap: anywhere;
  padding: .5rem 1.4rem;
  border-radius: .8rem;
  background: var(--stub-surface, #181819);
  color: var(--stub-text, white);
  border: 1px solid var(--stub-muted, #aaaab0);
  font-size: 1.4rem;
  &[data-docked] {
    inset-block-start: calc(var(--stub-header-height, 6rem) + var(--fkn-inset-top, 0px) + .8rem);
    inset-block-end: auto;
  }
  a { color: var(--stub-accent, #ff9554); text-decoration: underline; line-height: 3.4rem; }
  a:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
`

export default function OfflineBanner({ docked }: { docked?: boolean }) {
  const intl = useIntl()
  const { offline } = useOffline()
  return offline ? <div css={style} data-offline-banner data-docked={docked || undefined} role="status">
    {intl.formatMessage({ id: 'Offline', defaultMessage: 'Offline' })}
    <Link to={getRoutePath(Route.LIST)}>{intl.formatMessage({ id: 'My list', defaultMessage: 'My list' })}</Link>
  </div> : null
}
