import type { SourceCheck } from '../plugin-api'

import { attachFrame, isExtensionExposed, isLocatorInvalid, isPermissionDenied, isTerminalError } from '@fkn/lib'

/** Older sources always search in the cloud, even with an extension on the watch page. */
export const sourceCheckBackend = ({ backend }: SourceCheck) =>
  backend === 'extension' && !isExtensionExposed() ? 'cloud' : backend

/**
 * Show the site on the session its plugin uses. Only observe the result selector.
 * The caller owns the iframe and removes it on cleanup. Late attachment and read results are ignored.
 */
export const watchSourceCheck = (
  iframe: HTMLIFrameElement,
  { url, passed, backend }: SourceCheck,
  onPass: () => void,
  onFailure: (retryInCloud: boolean) => void,
) => {
  const native = backend === 'extension'
  let attaching = true
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    stopped = true
    clearTimeout(timer)
  }
  const fail = (retryInCloud = false) => {
    if (stopped) return
    stop()
    onFailure(retryInCloud)
  }
  const open = async () => {
    const frame = await attachFrame({
      iframe, domains: [new URL(url).hostname], cookies: native ? 'native' : 'persistent', onClose: () => fail(),
    })
    attaching = false
    if (stopped) return
    await frame.goto(url, { waitUntil: 'commit', timeout: 20_000 })
    if (stopped) return
    const read = async () => {
      try {
        const found = await frame.locator(passed).exists()
        if (stopped) return
        if (found) {
          stop()
          return onPass()
        }
      } catch (error) {
        // A document change during the site's redirect can interrupt a read.
        if (isTerminalError(error) || isLocatorInvalid(error) || isPermissionDenied(error)) return fail()
      }
      if (!stopped) timer = setTimeout(read, 1000)
    }
    await read()
  }
  // Once navigation starts, retrying in another session would lose the viewer's progress.
  void open().catch(error => fail(native && attaching && !isPermissionDenied(error)))
  return stop
}
