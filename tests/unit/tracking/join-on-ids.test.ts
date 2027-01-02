import { expect, test } from 'vite-plus/test'
import { joinOnIds } from '../../../src/tracking/join-on-ids'

test('a late book alias joins earlier groups in list order, keeping unrelated and unkeyed books separate', () => {
  const entries = [['a'], ['b'], ['c'], ['a', 'd'], [], [], ['d', 'b'], ['d', 'e', 'e']]
  expect(joinOnIds(entries, entry => entry)).toEqual([
    { ids: ['c'], members: [['c']] },
    { ids: [], members: [[]] },
    { ids: [], members: [[]] },
    { ids: ['b', 'a', 'd', 'e'], members: [['b'], ['a'], ['a', 'd'], ['d', 'b'], ['d', 'e', 'e']] },
  ])
})
