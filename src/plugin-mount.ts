import type { MountedPackage } from '@fkn/lib/packages'

/** Close a source while the iframe is still attached. A promise callback in cleanup runs too late. */
export const mountPluginSource = <T>(open: (signal: AbortSignal) => Promise<MountedPackage<T>>) => {
  const controller = new AbortController()
  let current: MountedPackage<T> | undefined
  const ready = open(controller.signal).then(link => {
    if (controller.signal.aborted) {
      link.unmount()
      controller.signal.throwIfAborted()
    }
    current = link
    return link
  })
  return {
    ready,
    unmount: () => current ? current.unmount() : controller.abort(),
  }
}
