import type { Layout } from './types'

import { css } from '@emotion/react'
import { ChevronDown, PanelsTopLeft } from 'lucide-react'
import { useIntl } from 'react-intl'

import { layouts } from './types'

const style = css`
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: .7rem;
  padding: .7rem 1rem;
  margin-inline-start: .8rem;
  min-height: 3.6rem;
  border: 1px solid #ffffff38;
  border-radius: .8rem;
  color: #f5f5f5;
  background: #1c1c1e;
  font-size: 1.3rem;
  font-weight: 600;
  text-shadow: none;

  &:hover { border-color: #ffffff88; }
  &:focus-within { outline: 2px solid #ff9c5e; outline-offset: 2px; }
  select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; font-size: 1.6rem; }
  @media (max-width: 950px) {
    padding: .6rem;
    gap: .3rem;
    margin-inline-start: 0;
    .name { display: none; }
  }
  @media (max-width: 419px) {
    padding: 0;
    width: 2.8rem;
    justify-content: center;
    border: 0;
    background: transparent;
    svg + span + svg { display: none; }
  }
`

export const LayoutChooser = ({ value }: { value: Layout }) => {
  const intl = useIntl()
  return (
    <label className="home-layout-chooser" css={style}>
      <PanelsTopLeft size={16} aria-hidden="true"/>
      <span aria-hidden="true" className="name">{layouts[value]}</span>
      <ChevronDown size={13} aria-hidden="true"/>
      <select aria-label={intl.formatMessage({ id: 'Interface', defaultMessage: 'Interface' })}
        value={value} onChange={event => {
          const url = new URL(location.href)
          url.searchParams.set('theater', event.currentTarget.value)
          history.replaceState(history.state, '', url)
          window.scrollTo({ top: 0, behavior: 'instant' })
        }}>
        {Object.entries(layouts).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  )
}
