import { readChapter as read } from '../src/worker'

/** Let the reader test deliver a completed read-ahead reply during a chapter change. */
export const readChapter: typeof read = (...args) => {
  const answer = read(...args)
  const hold = (window as Window & { holdReadAhead?: (uri: string) => Promise<void> }).holdReadAhead
  if (!hold || args[2]) return answer
  return answer.then(async value => {
    await hold(args[0])
    return value
  })
}
