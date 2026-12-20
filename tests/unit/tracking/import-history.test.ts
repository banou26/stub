import { parse } from 'graphql'
import { expect, test, vi } from 'vite-plus/test'

import { readAniListHistory } from '../../../src/tracking/import-history'
import type { SiteSessionResolvers } from '../../../src/tracking/site-session'
import type { SessionRequest } from '../../../src/sources/anilist/session-page'

const viewer = 597321
const account = { Viewer: { id: viewer } }
const row = { id: 912345, userId: viewer, createdAt: 300, type: 'ANIME_LIST', status: 'watched episode', progress: '4 - 7', media: { id: 31, type: 'ANIME' } }
const page = (currentPage: number, activities: unknown[], hasNextPage = false) =>
  ({ ...account, Page: { pageInfo: { currentPage, hasNextPage }, activities } })
const answer = (data: unknown, status = 200, errors?: unknown[]) => ({
  kind: 'response' as const,
  response: { status, body: { data, errors }, rateLimit: { limit: null, remaining: null, retryAfter: null, reset: null } },
})

const fake = (...responses: Awaited<ReturnType<SiteSessionResolvers['call']>>[]) => ({
  call: vi.fn<SiteSessionResolvers['call']>(async () => {
    const response = responses.shift()
    if (!response) throw new Error('unexpected request')
    return response
  }),
})

test('the viewer is checked on every page, only list activity is read, and a grouped update has one date', async () => {
  const book = { ...row, id: 382, createdAt: 180, type: 'MANGA_LIST', status: 'read chapter', progress: '4', media: { id: 21, type: 'MANGA' } }
  const session = fake(answer(account), answer(page(1, [row, book], true)),
    answer(page(2, [book, { ...row, id: 381, createdAt: 100, status: 'plans to watch', progress: null }])))
  expect(session.call).not.toHaveBeenCalled()
  const events = await readAniListHistory(session)
  expect(session.call).toHaveBeenCalledTimes(3)
  for (const [index, [site, method, input]] of session.call.mock.calls.entries()) {
    const { query, variables } = input as SessionRequest
    expect([site, method]).toEqual(['anilist', 'graphql'])
    expect(parse(query).definitions).toMatchObject([{ kind: 'OperationDefinition', operation: 'query' }])
    expect(query).toContain('Viewer { id }')
    expect(query).not.toMatch(/\b(name|user|message|text|replies|likes|avatar)\b/)
    if (index > 0) {
      expect(query).toContain('activities(userId: $viewer, type: MEDIA_LIST, sort: [ID_DESC])')
      expect(variables).toEqual({ viewer, page: index })
    }
  }
  expect(events).toEqual([
    { id: 'anilist:31:100', uri: 'anilist:31', at: 100000, medium: 'VIDEO', changes: { status: 'PLANNING' } },
    { id: 'anilist:21:180', uri: 'anilist:21', at: 180000, medium: 'BOOK', changes: { status: 'WATCHING', progress: 4 } },
    { id: 'anilist:31:300', uri: 'anilist:31', at: 300000, medium: 'VIDEO', changes: { status: 'WATCHING', progress: 7 } },
  ])
  expect(JSON.stringify(events)).not.toContain(String(viewer))
  expect(JSON.stringify(events)).not.toContain(String(row.id))
})

test('a completion has no invented progress, and ambiguous progress or unknown records never enter history', async () => {
  const events = await readAniListHistory(fake(answer(account), answer(page(1, [
    { ...row, status: 'completed', progress: null },
    { ...row, id: 11, media: null },
    { ...row, id: 12, progress: '9 - 4' },
    { ...row, id: 13, progress: '2.5' },
    { ...row, id: 14, createdAt: null },
    { ...row, id: 15, type: 'MANGA_LIST' },
    { ...row, id: 16, status: 'unknown' },
    null,
    { ...row, id: 17, status: 'rewatched episode', progress: '1', createdAt: 280 },
  ]))))
  expect(events.map(event => event.changes)).toEqual([{ status: 'REWATCHING', progress: 1 }, { status: 'COMPLETED' }])
})

test('a changed viewer or a partial page rejects the whole import, never returning the first page', async () => {
  for (const failed of [
    answer({ ...page(2, []), Viewer: { id: viewer + 1 } }),
    answer(page(2, [{ ...row, userId: viewer + 1 }])),
    answer(page(2, []), 200, [{ message: 'private data' }]),
    answer(page(2, []), 500),
    answer(page(1, [])),
    answer(page(2, [row], true)),
    answer(page(2, [], true)),
    answer({ Viewer: { id: viewer }, Page: null }),
    { kind: 'not-connected' as const },
  ]) {
    const session = fake(answer(account), answer(page(1, [row], true)), failed)
    await expect(readAniListHistory(session)).rejects.toThrow(/^AniList history unavailable$/)
    expect(session.call).toHaveBeenCalledTimes(3)
  }
})

test('a disconnected or missing viewer never requests activity, and transport details are private', async () => {
  for (const initial of [answer({ Viewer: null }), answer(account, 401), { kind: 'not-connected' as const }]) {
    const session = fake(initial)
    await expect(readAniListHistory(session)).rejects.toThrow(/^AniList history unavailable$/)
    expect(session.call).toHaveBeenCalledTimes(1)
  }
  const session = fake()
  session.call.mockRejectedValueOnce(new Error('private data'))
  await expect(readAniListHistory(session)).rejects.toThrow(/^AniList history unavailable$/)
})

test('a sign-out aborts a pending response and no later page is read', async () => {
  const session = fake(answer(account))
  const cancel = new AbortController()
  session.call.mockImplementationOnce(async () => answer(account)).mockImplementationOnce(async () => {
    cancel.abort('private reason')
    return answer(page(1, [row], true))
  })
  await expect(readAniListHistory(session, cancel.signal)).rejects.toThrow(/^AniList history unavailable$/)
  expect(session.call).toHaveBeenCalledTimes(2)
  await expect(readAniListHistory(session, cancel.signal)).rejects.toThrow(/^AniList history unavailable$/)
  expect(session.call).toHaveBeenCalledTimes(2)
})

test('a feed that never ends is bounded and a refusal is never retried automatically', async () => {
  const session = fake(answer(account))
  session.call.mockImplementationOnce(async () => answer(account)).mockImplementation(async (_site, _method, input) => {
    const n = (input as SessionRequest).variables?.page as number
    return answer(page(n, [{ ...row, id: n, createdAt: 500 - n }], true))
  })
  await expect(readAniListHistory(session)).rejects.toThrow(/^AniList history unavailable$/)
  expect(session.call).toHaveBeenCalledTimes(201)
  const limited = fake(answer(account), answer(null, 429))
  await expect(readAniListHistory(limited)).rejects.toThrow(/^AniList history unavailable$/)
  expect(limited.call).toHaveBeenCalledTimes(2)
})
