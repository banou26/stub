import { css } from '@emotion/react'
import { Users } from 'lucide-react'
import { useIntl } from 'react-intl'

import { party } from '../party'
import { usePartyPresence } from '../party/use-party'
import PartyAvatar from './party-avatar'

const style = css`
  position: absolute;
  inset-inline: 1rem;
  top: max(1.2rem, env(safe-area-inset-top));
  margin-inline: auto;
  width: fit-content;
  max-width: min(36rem, calc(100% - 2rem));
  box-sizing: border-box;
  pointer-events: none;
  display: flex;
  align-items: center;
  gap: 0.8rem;
  background: rgba(18, 18, 20, 0.94);
  color: white;
  border-radius: 0.8rem;
  font-size: 1.4rem;
  line-height: 1.4;
  overflow-wrap: anywhere;

  &:not(:empty) { padding: 0.8rem 1.2rem; }
  svg { flex: none; }
`

/** Keep the live region in the fullscreen stage. A late name or Social profile can fill in during the notice. */
const PartyArrival = ({ id }: { id?: string }) => {
  const intl = useIntl()
  usePartyPresence()
  const person = id ? party.personOf(id) : undefined
  const name = id ? party.nameOf(id) : undefined
  return (
    <div className="party-arrival" css={style} role="status" aria-atomic="true">
      {id && (
        <>
          {person ? <PartyAvatar person={person}/> : <Users size={17} aria-hidden="true"/>}
          <span>{name
            ? intl.formatMessage({ id: '{name} joined your watch party', defaultMessage: '{name} joined your watch party' }, { name: <bdi>{name}</bdi> })
            : intl.formatMessage({ id: 'Someone joined your watch party', defaultMessage: 'Someone joined your watch party' })}</span>
        </>
      )}
    </div>
  )
}

export default PartyArrival
