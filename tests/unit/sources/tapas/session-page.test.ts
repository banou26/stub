// A Tapas episode's page read on the viewer's own session (src/sources/tapas/session-page.ts), over a fake fetch, on
// the pages recorded signed out and on pages made logged in from them (./made-pages.ts): no test reaches the site.
import { expect, test, vi } from 'vite-plus/test'

import type { EpisodeAnswer, PageFetch } from '../../../../src/sources/tapas/session-page'

import { readEpisode } from '../../../../src/sources/tapas/session-page'
import { EMAIL, EPISODE_0_PAGE, EPISODE_4_PAGE, fixture, loggedIn, NAME, silent, USER_ID } from './made-pages'

type Answer = Awaited<ReturnType<PageFetch>>

const answer = (page: string, status = 200, type: ResponseType = 'basic') => {
  const text = vi.fn(async () => page)
  return { type, status, text } satisfies Answer
}

/** Reads `episode` through a fetch answering `made`, recording each request and whether its page was read. */
const read = async (episode: string, made: ReturnType<typeof answer>) => {
  const asked: Parameters<PageFetch>[] = []
  const send: PageFetch = async (...args) => {
    asked.push(args)
    return made
  }
  const handed = await readEpisode({ episode }, send)
  return { asked, read: made.text.mock.calls.length, answer: handed }
}

const answered = async (page: string, episode = '2099909') => {
  const { answer: handed } = await read(episode, answer(page))
  if (handed.kind !== 'answered') throw new Error(handed.kind)
  return handed
}

test('asks the episode\'s page with the session\'s cookies, a throwaway parameter new at every read, no redirect followed and no header', async () => {
  const first = await read('2099909', answer(EPISODE_4_PAGE))
  const second = await read('2099909', answer(EPISODE_4_PAGE))
  const [one, two] = [first, second].map(({ asked }) => new URL(asked[0]![0]).searchParams.get('_'))
  expect(one).toMatch(/^[\w-]+$/)
  expect(two).not.toBe(one)
  expect([...first.asked, ...second.asked]).toEqual([
    [`https://tapas.io/episode/2099909?_=${one}`, { credentials: 'include', redirect: 'manual' }],
    [`https://tapas.io/episode/2099909?_=${two}`, { credentials: 'include', redirect: 'manual' }],
  ])
})

test('an episode that is not a number throws and asks nothing', async () => {
  for (const episode of ['', '2099909/../account', '2099909?x=1', 'https://example.org/', '-1']) {
    const made = answer(EPISODE_4_PAGE)
    const send = vi.fn(async () => made)
    await expect(readEpisode({ episode }, send), episode).rejects.toThrow('Tapas has no episode')
    expect(send, episode).not.toHaveBeenCalled()
  }
  expect((await read('2099909', answer(EPISODE_4_PAGE))).asked, 'the control').toHaveLength(1)
})

test('a redirect is handed back as one, never followed, its page never read and nothing thrown', async () => {
  for (const [why, made] of [
    ['a browser\'s, under redirect: manual', answer('', 0, 'opaqueredirect')],
    ['an opaqueredirect whatever status a fetch gives it', answer('', 200, 'opaqueredirect')],
    ['a status 0 of another type', answer('', 0, 'default')],
    ['a 302 a fetch hands on as it came', answer('', 302)],
    ['a 301', answer('', 301)],
  ] as const) {
    expect(await read('2099909', made), why).toEqual({ asked: [expect.anything()], read: 0, answer: { kind: 'redirect' } })
  }
  expect((await read('2099909', answer(EPISODE_4_PAGE))).answer.kind, 'the control: a 200').toBe('answered')
})

test('a 404 and a 500 are handed back with their status, and nothing of their page but what the reader reads', async () => {
  expect((await read('999999999', answer(fixture('not-found.html'), 404))).answer).toEqual({ kind: 'answered', status: 404, page: '' })
  expect((await read('2099909', answer('<p>Internal error</p>', 500))).answer).toEqual({ kind: 'answered', status: 500, page: '' })
})

test('the page is cut to the episode\'s id, title and neighbours, the filtered mark and each picture\'s address and size', async () => {
  expect((await answered(EPISODE_4_PAGE)).page).toBe([
    '<div data-ep-id="2099909" data-ep-title="Episode 4" data-prev-id="2099907" data-next-id="2099910">',
    '<div class="viewer--filtered">',
  ].join('\n'))
  const lines = (await answered(EPISODE_0_PAGE, '2095753')).page.split('\n')
  expect(lines).toHaveLength(32)
  expect(lines.slice(0, 2)).toEqual([
    '<div data-ep-id="2095753" data-ep-title="Episode 0" data-prev-id="-1" data-next-id="2099900">',
    '<img class="content__img" data-src="https://us-a.tapas.io/pc/5a/9e434306-ddfd-4d59-b772-2dde73767494.jpg?__token__=exp=1797007553~acl=/pc/5a/9e434306-ddfd-4d59-b772-2dde73767494.jpg*~hmac=644434cc9903527a6adce9fc57faf6cda3f122eb83cbcb94a8a57d68d29ad252&amp;version=v4" width="940" height="1372">',
  ])
  expect(lines.slice(1).every(line => /^<img class="content__img" data-src="https:\/\/us-a\.tapas\.io\/[^"]+" width="940" height="\d+">$/.test(line))).toBe(true)
  const unsized = EPISODE_0_PAGE.replace(' width="940"', '').replace(' data-ep-title="Episode 0"', '')
  expect((await answered(unsized, '2095753')).page.split('\n').slice(0, 2), 'what a tag does not carry is left out').toEqual([
    '<div data-ep-id="2095753" data-prev-id="-1" data-next-id="2099900">',
    expect.stringMatching(/^<img class="content__img" data-src="[^"]+" height="1372">$/),
  ])
})

// the episode's element, the filtered mark or a picture, each with only the attributes the reader reads
const LINE = /^<div data-ep-id="\d+"(?: data-(?:ep-title|prev-id|next-id)="[^"]*")*>$|^<div class="viewer--filtered">$|^<img class="content__img"(?: (?:data-src|width|height)="[^"]*")*>$/

test('logged in, the page names the account, and none of it leaves: not the email, the user id or the name', async () => {
  for (const [why, page, episode] of [
    ['a wait or pay episode not unlocked', loggedIn(EPISODE_4_PAGE), '2099909'],
    ['an episode the account unlocked', loggedIn(EPISODE_0_PAGE, { rental: true }), '2095753'],
  ] as const) {
    for (const made of [EMAIL, USER_ID, NAME]) expect(page, `${why}: the control, the made page holds ${made}`).toContain(made)
    const handed = await answered(page, episode)
    const json = JSON.stringify(handed)
    for (const made of [EMAIL, USER_ID, NAME]) expect(json, `${why}: ${made}`).not.toContain(made)
    expect(Object.keys(handed).sort(), why).toEqual(['kind', 'page', 'signedIn', 'status'])
    expect(handed.page.split('\n').filter(line => !LINE.test(line)), `${why}: every line one the reader reads`).toEqual([])
  }
})

test('a page whose first episode element names another episode, as one of the account\'s own might, hands back nothing of it', async () => {
  const [other, title] = ['5551234', 'MadeupLibraryTitle']
  const recent = `<div class="recent" data-ep-id="${other}" data-ep-title="${title}" data-prev-id="1" data-next-id="2">`
  const page = loggedIn(EPISODE_4_PAGE).replace('<div id="episode-2099909"', `${recent}\n    <div id="episode-2099909"`)
  for (const made of [other, title]) expect(page, `the control, the made page holds ${made}`).toContain(made)
  const json = JSON.stringify(await answered(page))
  for (const made of [other, title]) expect(json, made).not.toContain(made)
  expect((await answered(loggedIn(EPISODE_4_PAGE))).page, 'the control: the asked episode\'s element is kept').toContain('data-ep-id="2099909"')
})

test('signedIn is what the page\'s own settings say: yes logged in, no signed out, nothing where they say neither', async () => {
  expect((await answered(loggedIn(EPISODE_4_PAGE))).signedIn, 'logged in and still filtered').toBe(true)
  expect((await answered(EPISODE_4_PAGE)).signedIn, 'as recorded, signed out').toBe(false)
  const neither: EpisodeAnswer = await answered(silent(EPISODE_4_PAGE))
  expect('signedIn' in neither, 'a page whose settings say neither').toBe(false)
  const said = EPISODE_4_PAGE.replace('<title>Read Solo Leveling', '<title>Read isSignedIn: true, Solo Leveling')
  expect(said).not.toBe(EPISODE_4_PAGE)
  expect((await answered(said)).signedIn, 'the words outside the settings block, before it').toBe(false)
  expect((await answered(silent(said))).signedIn, 'and with the block saying nothing').toBeUndefined()
})

// the account's name and email, as the settings block writes them, each a quoted string on a line of its own
const withAccount = (page: string, uname: string, email: string) => {
  const made = page.replace(/uname {3}: '[^']*',/, () => `uname   : '${uname}',`).replace(/email : '[^']*',/, () => `email : '${email}',`)
  if (!made.includes(`uname   : '${uname}',`) || !made.includes(`email : '${email}',`)) throw new Error('the page has no name or email')
  return made
}

test('signedIn is read from its own line, whatever the account\'s name or email beside it in the settings block holds', async () => {
  for (const [uname, email] of [
    ['a};b', EMAIL],
    ['isSignedIn: false', EMAIL],
    [NAME, '"isSignedIn:false"@x.org'],
    ['\\n  };\\n  isSignedIn: false,', EMAIL],
  ]) {
    expect((await answered(withAccount(loggedIn(EPISODE_4_PAGE), uname!, email!))).signedIn, `logged in, ${uname} ${email}`).toBe(true)
  }
  expect((await answered(withAccount(EPISODE_4_PAGE, 'isSignedIn: true', ''))).signedIn, 'the control: signed out').toBe(false)
})
