import { css } from '@emotion/react'
import { useEffect, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { social, type Access } from '../social'

// Social already accepts this request. The published 0.1.4 types predate it.
type RoomAccess = Access & { friends?: boolean }
const friends: Parameters<typeof social.ask>[0] & { friends: true } = { friends: true }

const style = css`
  &[data-party-friends] {
    display: block;
    max-width: 100%;
    padding: 0.6rem 0;
    border: 0;
    background: transparent;
    color: #ff994f;
    font: inherit;
    font-size: 1.3rem;
    text-align: start;
    cursor: pointer;
    &:hover { text-decoration: underline; }
    &:disabled { opacity: 0.6; cursor: wait; }
  }
`

/** Only a click in an open party asks Social which members are friends. */
export default function PartyFriends() {
  const intl = useIntl()
  const [access, setAccess] = useState<RoomAccess>()
  const [busy, setBusy] = useState(false)
  useEffect(() => social.onAccess(setAccess), [])

  // Social's own request window handles sign-in, unlocking and choosing a name.
  if (!access || (access.ready ? access.friends : access.reason === 'unavailable')) return null
  const pending = access.ready && access.asked.some((kind: string) => kind === 'friends')
  const request = async () => {
    if (busy) return
    setBusy(true)
    try {
      if (pending) await social.setup('apps')
      else await social.ask(friends)
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" data-party-friends css={style} disabled={busy} onClick={() => { void request() }}>
      {intl.formatMessage({ id: 'Show friends from Social', defaultMessage: 'Show friends from Social' })}
    </button>
  )
}
