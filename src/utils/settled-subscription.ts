import type { OperationResult, OperationResultSource } from 'urql'

/** A subscription can answer immediately from the shared cache or in several parts.
 * Detach even on cancellation, timeout or a synchronous first answer. */
export async function settled<T>(source: OperationResultSource<OperationResult<T>>, ready: (data: T) => boolean, signal: AbortSignal, timeout: number) {
  signal.throwIfAborted()
  const { promise, resolve } = Promise.withResolvers<T | undefined>()
  const stop = () => resolve(undefined)
  const timer = setTimeout(stop, timeout)
  signal.addEventListener('abort', stop, { once: true })
  let sub: { unsubscribe(): void } | undefined
  try {
    sub = source.subscribe(({ data, error }) => {
      if (error) stop()
      else if (data && ready(data)) resolve(data)
    })
    const result = await promise
    signal.throwIfAborted()
    return result
  } finally {
    sub?.unsubscribe()
    signal.removeEventListener('abort', stop)
    clearTimeout(timer)
  }
}
