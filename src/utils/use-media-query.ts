import { useMemo, useSyncExternalStore } from 'preact/compat'

/** Read a media query on the first render and follow changes for the life of the component. */
export const useMediaQuery = (condition: string) => {
  const media = useMemo(() => globalThis.matchMedia?.(condition), [condition])
  return useSyncExternalStore(change => {
    media?.addEventListener?.('change', change)
    return () => media?.removeEventListener?.('change', change)
  }, () => media?.matches ?? false)
}
