/**
 * The source names and icons: `originsOf` reads the `Origin` rows the ingest writes, and the ingest says when one moved.
 */
import { afterAll, expect, test } from 'vite-plus/test'

import { closeGraph, inTurn } from '../../../../src/worker/graph/engine'
import { ingestAnswers } from '../../../../src/worker/graph/ingest'
import { originsOf } from '../../../../src/worker/graph/read'
import { graphReady } from '../../../../src/worker/graph/schema'
import { listen } from '../../../../src/worker/store/events'
import { answer, media } from './plugins/fixtures'

const ALPHA = { id: 'alpha', url: 'https://alpha.test', name: 'Alpha', icon: 'https://alpha.test/icon.png', color: '#123456', isApiOnly: false }
const BETA = { ...ALPHA, id: 'beta', url: 'https://beta.test', name: 'Beta' }

afterAll(async () => {
  await closeGraph()
})

test('an origin answer reads back with its six fields', async () => {
  await ingestAnswers([await answer('origin', ALPHA)])

  expect(await originsOf(['alpha'])).toEqual([ALPHA])
})

// Mutation: drop the ORIGINS block's emit in the ingest and nothing wakes `originPage` again.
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

// Nothing rolls a batch back, so its origin row stays written, and a retry finds the same hash and stays quiet.
// Mutation: move the emit back to the end of the batch and this row wakes no page.
test('an origin row is announced even when a later statement of its batch throws', async () => {
  const graph = await graphReady()
  const real = graph.query
  graph.query = (cypher, params) =>
    cypher.includes('MERGE (m:Media') ? Promise.reject(new Error('refused')) : real(cypher, params)
  const woken: unknown[] = []
  const stop = listen('origin:changed', detail => woken.push(detail))
  try {
    const batch = await Promise.all([answer('origin', BETA), answer('media', media('beta:1'))])
    await expect(ingestAnswers(batch)).rejects.toThrow('refused')
    expect(await originsOf(['beta'])).toEqual([BETA])
    expect(woken).toHaveLength(1)
  } finally {
    stop()
    graph.query = real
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
