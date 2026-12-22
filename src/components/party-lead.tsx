import type { PartyMember, PartyState } from '../party'

import { useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { party } from '../party'

/** The owner may take back the lead. The current leader may pass it on. */
const PartyLead = ({ state, member }: { state: Extract<PartyState, { status: 'active' }>, member: PartyMember }) => {
  const intl = useIntl()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const owner = state.owner === state.self
  if (member.id === (state.leader ?? state.owner)) {
    return state.leader ? <span className="badge">{intl.formatMessage({ id: 'Leading', defaultMessage: 'Leading' })}</span> : null
  }
  if (!owner && (state.role !== 'host' || member.self)) return null
  const action = member.self
    ? intl.formatMessage({ id: 'Take back control', defaultMessage: 'Take back control' })
    : intl.formatMessage({ id: 'Make leader', defaultMessage: 'Make leader' })
  const change = async () => {
    setBusy(true)
    setFailed(false)
    try {
      if (member.self) await party.reclaimLeader()
      else await party.transferLeader(member.id)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" disabled={busy} aria-busy={busy} className="action lead" onClick={() => { void change() }}>
      {failed ? intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' }) : action}
    </button>
  )
}

export default PartyLead
