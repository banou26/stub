import { useMemo } from 'preact/hooks'

/** A keyed iframe can leave before the next effect runs. Close its connection at the first cleanup. */
export const usePlayerFrame = () => useMemo(() => {
  let close: (() => void) | undefined
  const frame = {
    current: null as HTMLIFrameElement | null,
    ref: (node: HTMLIFrameElement | null) => {
      if (!node) close?.()
      frame.current = node
    },
    onDetach: (release: () => void) => {
      const stop = () => {
        if (close !== stop) return
        close = undefined
        release()
      }
      close = stop
      return stop
    },
  }
  return frame
}, [])
