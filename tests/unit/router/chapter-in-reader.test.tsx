// FIRST: ../components/dom installs the document @emotion/react reads at module scope.
import '../components/dom'

import { expect, test, vi } from 'vite-plus/test'

import type { ChapterPlatform } from '../../../src/router/home/units'

vi.mock('lucide-react', () => Object.fromEntries(['BookOpen', 'LayoutList', 'List', 'Lock'].map(name => [name, () => null])))
vi.mock('../../../src/worker', () => ({}))

const { inReader } = await import('../../../src/router/home/chapters')

const platform = (origin: string, access: ChapterPlatform['access']): ChapterPlatform =>
  ({ origin, uri: `${origin}:en.x-1`, url: 'https://example.org/1', own: true, access })

// the owner's 1B (2026-12-12): a chapter the platform does not open signed out opens stub's reader too, on its page
test('a Tapas, WEBTOON or Naver Webtoon chapter opens stub\'s reader whatever reading it needs, one that needs an account or a payment too', () => {
  for (const access of ['NONE', 'ACCOUNT', 'PAID'] as const) {
    expect(inReader(platform('naver', access)), `Naver Webtoon, ${access}`).toBe(true)
    expect(inReader(platform('tapas', access)), `Tapas, ${access}`).toBe(true)
    expect(inReader(platform('webtoon', access)), `WEBTOON, ${access}`).toBe(true)
  }
  expect(inReader(platform('jumpplus', 'NONE')), 'the control: a site read on its own pages').toBe(false)
  expect(inReader({ ...platform('tapas', 'ACCOUNT'), uri: undefined }), 'the control: a row with no uri').toBe(false)
})
