import { runInNewContext } from 'node:vm'

import { expect, test } from 'vite-plus/test'

import appConfig from '../../vite.config'

const { define } = appConfig({ command: 'serve', mode: 'development' })

test('every define of the app evaluates with no document, as the dev server runs them in each worker', () => {
  for (const [name, code] of Object.entries(define!)) expect(() => runInNewContext(code), name).not.toThrow()
})

test('the commit is still read off the page\'s stub-commit meta', () => {
  const document = { querySelector: (selector: string) => selector === 'meta[name="stub-commit"]' ? { content: 'abc1234' } : null }
  expect(runInNewContext(define!.__STUB_COMMIT__, { document })).toBe('abc1234')
})
