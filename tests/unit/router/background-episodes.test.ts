import type { Client } from 'urql'
import { afterEach, expect, test, vi } from 'vite-plus/test'

import { checkEpisodes } from '../../../src/router/home/background-episodes'
import { VIEWER_LISTS } from '../../../src/components/viewer-lists-query'
import { RELEASES } from '../../../src/router/home/listed-store'

const work = (id: number) => ({
  uri: `anilist:${id}`, mediaStatus: 'RELEASING', type: 'TV',
  summary: { status: 'WATCHING', title: `Example ${id}`, progress: 4 },
})
const lists = (rows: object[], state = 'LISTED') => ({ viewerLists: { rows, lists: [{ state }] } })
const next = { episodeNumber: 5, airingAt: new Date(Date.now() + 3600000).toISOString() }

const start = () => {
  const controller = new AbortController()
  const answers: { query: unknown, uri?: string, publish: (data: unknown) => void, unsubscribe: () => void }[] = []
  const client = {
    subscription: (query: unknown, variables: { input?: { uri: string } }) => ({
      subscribe: (receive: (message: unknown) => void) => {
        const unsubscribe = vi.fn()
        answers.push({ query, uri: variables.input?.uri, publish: data => receive({ data }), unsubscribe })
        return { unsubscribe }
      },
    }),
  } as unknown as Client
  const update = vi.fn(async () => {})
  const run = checkEpisodes(client, { update, clear: vi.fn() }, controller.signal)
  return { controller, run, answers, update }
}

afterEach(() => { vi.useRealTimers() })

test('a cold check uses the same Watching list, then looks up at most two missing schedules together', async () => {
  const { run, answers, update } = start()
  expect(answers[0]!.query).toBe(VIEWER_LISTS)
  const known = { ...work(1), nextAiringEpisode: next }
  const rows = [known, work(2), work(3), work(4)]
  answers[0]!.publish(lists([], 'LOADING'))
  expect(update).not.toHaveBeenCalled()
  answers[0]!.publish(lists([...rows, { ...work(5), type: 'MOVIE' }, { ...work(6), summary: { status: 'PAUSED' } }]))
  await vi.waitFor(() => expect(answers).toHaveLength(3))
  expect(update).toHaveBeenCalledExactlyOnceWith(rows, {}, expect.any(Number), true)
  expect(answers[1]!.query).toBe(RELEASES)
  expect(answers.slice(1).map(answer => answer.uri)).toEqual(['anilist:2', 'anilist:3'])
  const media = { episodes: [], settled: true, nextAiringEpisode: next }
  answers[1]!.publish({ media: { ...media, settled: false } })
  answers[2]!.publish({ media: null })
  expect(answers[1]!.unsubscribe).not.toHaveBeenCalled()
  answers[1]!.publish({ media })
  await vi.waitFor(() => expect(answers).toHaveLength(4))
  expect(answers[3]!.uri).toBe('anilist:4')
  answers[3]!.publish({ media: null })
  await run
  expect(update).toHaveBeenCalledTimes(2)
  expect(update).toHaveBeenLastCalledWith([work(2)], { 'anilist:2': media }, expect.any(Number), true)
  for (const answer of answers) expect(answer.unsubscribe).toHaveBeenCalledOnce()
})

test('an account switch during a title lookup cancels all pending subscriptions', async () => {
  const { run, controller, answers, update } = start()
  answers[0]!.publish(lists([work(1), work(2), work(3)]))
  await vi.waitFor(() => expect(answers).toHaveLength(3))
  controller.abort()
  await expect(run).rejects.toMatchObject({ name: 'AbortError' })
  expect(update).toHaveBeenCalledOnce()
  for (const answer of answers) expect(answer.unsubscribe).toHaveBeenCalledOnce()
})

test('no list answer ends the pass without forgetting pending episodes', async () => {
  vi.useFakeTimers()
  const { run, answers, update } = start()
  await vi.advanceTimersByTimeAsync(35_000)
  await run
  expect(update).not.toHaveBeenCalled()
  expect(answers[0]!.unsubscribe).toHaveBeenCalledOnce()
})
