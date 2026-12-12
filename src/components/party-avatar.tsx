import type { Person } from '../social'

import { css } from '@emotion/react'
import { useState } from 'preact/hooks'

const avatarStyle = css`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  border-radius: 50%;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.85);
  font-weight: 700;
  line-height: 1;
  user-select: none;

  &[data-status='friend'] {
    border-color: rgba(74, 222, 128, 0.45);
  }

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
`

// a picture inline, or one this page made (Social hands each picture over as a blob of this page)
const safeAvatarSrc = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim()
  if (!trimmed) return null
  return trimmed.startsWith('data:image/') || trimmed.startsWith(`blob:${globalThis.location?.origin}/`) ? trimmed : null
}

const initialOf = (person: Person) => ([...(person.displayName.trim() || person.name).normalize('NFC')][0] ?? '?').toUpperCase()

/**
 * The picture of who Social proves a member is (their own, else their identicon), with their initial when it cannot be
 * drawn. Renders nothing for nobody proved, keeping signed-out UI unchanged. `person` is read at each draw, since its
 * picture is an address a later change revokes.
 */
const PartyAvatar = ({ person, size = 24 }: { person?: Person, size?: number }) => {
  const src = safeAvatarSrc(person?.picture)
  // the picture that would not draw, as one revoked under it
  const [failed, setFailed] = useState<string>()

  if (!person) return null

  const rem = `${size / 10}rem`

  return (
    <span
      css={avatarStyle}
      className="party-avatar"
      data-status={person.friend ? 'friend' : undefined}
      style={{ width: rem, height: rem, fontSize: `${Math.max(0.9, size / 22)}rem` }}
      aria-hidden="true"
    >
      {src && src !== failed
        ? <img referrerPolicy="no-referrer" src={src} alt="" onError={() => setFailed(src)}/>
        : <span>{initialOf(person)}</span>}
    </span>
  )
}

export default PartyAvatar
