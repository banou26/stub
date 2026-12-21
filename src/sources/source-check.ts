import type { SourceCheck } from '../plugin-api'

import { attachFrame, isLocatorInvalid, isPermissionDenied, isTerminalError } from '@fkn/lib'

/**
 * Show the site on the same persistent session its plugin uses. Only observe the result selector.
 * The caller owns the iframe and removes it on cleanup. Late attachment and read results are ignored.
 */
export const watchSourceCheck = (iframe: HTMLIFrameElement, { url, passed }: SourceCheck, onPass: () => void, onFailure: () => void) => {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    stopped = true
    clearTimeout(timer)
  }
  const fail = () => {
    if (stopped) return
    stop()
    onFailure()
  }
  const open = async () => {
    const frame = await attachFrame({ iframe, domains: [new URL(url).hostname], cookies: 'persistent', onClose: fail })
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
  void open().catch(fail)
  return stop
}
