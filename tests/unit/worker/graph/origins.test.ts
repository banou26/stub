/**
 * The source names and icons: `originsOf` reads the `Origin` rows the ingest writes, and the ingest says when one moved.
 */
import { afterAll, expect, test } from 'vite-plus/test'

import { closeGraph, inTurn } from '../../../../src/worker/graph/engine'
import { ingestAnswers } from '../../../../src/worker/graph/ingest'
import { originsOf } from '../../../../src/worker/graph/read'
import { listen } from '../../../../src/worker/store/events'
import { answer } from './plugins/fixtures'

const ALPHA = { id: 'alpha', url: 'https://alpha.test', name: 'Alpha', icon: 'https://alpha.test/icon.png', color: '#123456', isApiOnly: false }

afterAll(async () => {
  await closeGraph()
})

test('an origin answer reads back with its six fields', async () => {
  await ingestAnswers([await answer('origin', ALPHA)])

  expect(await originsOf(['alpha'])).toEqual([ALPHA])
})

// Mutation: drop the emit after the ORIGINS block of the ingest and nothing wakes `originPage` again.
test('the ingest says an origin moved when it writes its row, and only then', async () => {
  const woken: unknown[] = []
  const stop = listen('origin:changed', detail => woken.push(detail))
  try {
    const renamed = await answer('origin', { ...ALPHA, name: 'Alpha, renamed' })
    await ingestAnswers([renamed])
    expect(woken, 'a row whose content moved').toHaveLength(1)

    await ingestAnswers([renamed])
    expect(woken, 'the same answer again moves nothing').toHaveLength(1)
  } finally {
    stop()
  }
})

// A pass holds a turn for 0.5 to 2.5 s (`engine.ts` `inTurn`), and the source links must not wait for it.
// Mutation: wrap `originsOf` in `inTurn` and this read answers only once the held turn ends.
test('a read made during a pass answers before the pass ends', async () => {
  let release!: () => void
  const pass = inTurn(() => new Promise<void>(resolve => { release = resolve }))
  const held = Symbol('held')
  try {
    const read = await Promise.race([originsOf(['alpha']), new Promise(resolve => setTimeout(() => resolve(held), 2_000))])
    expect(read).not.toBe(held)
  } finally {
    release()
    await pass
  }
})
