import { Global } from '@emotion/react'
import { isExtensionExposed, shell } from '@fkn/lib'
import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { RawIntlProvider, useIntl } from 'react-intl'
import { baseText } from './base-text'
import { trackLanguagesOf } from './embed-languages'
import { triedRelaysOf } from './embed-relays'
import { receiveEmbedTitle } from './embed-title'
import { startLanguage } from './i18n'
import { unlistedRelays } from './sources/crunchyroll/relay-check'
import { playerUrl } from './sources/playable'
import { getPlayer, type PlayerProps } from './sources/players'
import { accountTrackers } from './tracking/account-trackers'
import { trackerLinkStorage } from './tracking/account-trackers-live'
import { fromUri } from './utils/uri'

// the lib's default reloads this player under the viewer; the watch page framing it reloads both at its own safe moment
shell.onUpdateTaken(() => {})

const params = new URLSearchParams(globalThis.location.search)
const mediaUri = params.get('mediaUri')
const episodeUri = params.get('episodeUri')
const sourceUri = params.get('sourceUri')
const url = params.get('url')
const triedRelays = triedRelaysOf(params)
const languages = trackLanguagesOf(params)

const origin = sourceUri ? fromUri(sourceUri as `${string}:${string}`).origin : undefined
const Player = origin && playerUrl(origin, url) ? getPlayer(origin) : undefined
// asked while the page loads, so the answer is in before the player opens its frame; an extension frame
// runs on the viewer's own address and has no relay to choose
const unlisted = Player && origin === 'cr' && url && !isExtensionExposed() ? unlistedRelays(url, triedRelays) : undefined

const App = () => {
  const intl = useIntl()
  const [title, setTitle] = useState<string>()
  const [session, setSession] = useState<{ revision: number, tracker?: PlayerProps['tracker'] }>()
  useEffect(() => receiveEmbedTitle(setTitle), [])
  // The player lives in its own document. On an account switch discard the old frame
  // before it can report another viewer's sign-in.
  useEffect(() => {
    if (!Player || origin !== 'cr') return
    let revision = 0
    const refresh = () => {
      if (links.choosing()) return setSession(undefined)
      const tracker = links.ready() ? { linked: !!links.scope('cr'), begin: () => links.begin('cr') } : undefined
      setSession({ revision: ++revision, tracker })
    }
    const links = accountTrackers(trackerLinkStorage, refresh, { include: 'players' })
    links.watchChoice(refresh)
    void links.check()
    return links.close
  }, [])
  if (!mediaUri || !episodeUri || !sourceUri || !url || !Player) {
    return <div>{intl.formatMessage({ id: 'Unsupported or missing parameters', defaultMessage: 'Unsupported or missing parameters' })}</div>
  }
  const tracker = origin === 'cr' && !session ? null : session?.tracker
  return <Player key={session?.revision} tracker={tracker} url={url} mediaUri={mediaUri} episodeUri={episodeUri} sourceUri={sourceUri} title={title} triedRelays={triedRelays} unlistedRelays={unlisted} languages={languages} />
}

const intl = await startLanguage()

render(<RawIntlProvider value={intl}><Global styles={baseText}/><App /></RawIntlProvider>, document.getElementById('app')!)
