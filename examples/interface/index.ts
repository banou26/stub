import { onConnect } from '@fkn/lib/packages'

import { STUB_UI_PROTOCOL, type UiHost, type UiSurface } from '../../src/plugin-sdk'
import { start } from './paper'

// FKN supplies the host after accepting our surface. Only one mount owns this document.
let mount: { surface: UiSurface, attach: (host: UiHost) => void } | undefined

onConnect<UiHost, UiSurface>((info, { closed }) => {
  if (info.protocol !== STUB_UI_PROTOCOL || mount) throw new Error('Unsupported interface connection')
  const host = Promise.withResolvers<UiHost>()
  const paper = start(host.promise)
  mount = { surface: paper.surface, attach: remote => host.resolve(remote) }
  void closed.then(() => {
    mount = undefined
    paper.dispose()
  })
  return paper.surface
}, ({ remote, payload }) => {
  if (mount?.surface === payload) mount.attach(remote)
})
