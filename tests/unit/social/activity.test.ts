import type { Post, PublishAnswer, PublishingState } from '@banou/social'

import { describe, expect, test, vi } from 'vite-plus/test'

import { activityOrigin, clip, createPoster, postOf, READ_EVERY } from '../../../src/social/activity'
import { readSocialChoices, type SocialChoices } from '../../../src/social/choices'
import { activityOf, holds } from '../../../src/tracking/compact'

// STUB-58 (publish what you watch to your Social profile): what a save of the tracking row posts, and when.

const ORIGIN = 'https://anime.fkn.app'
const FRIEREN = 'ag:(mal:52991,anilist:154587)'
const saved = { kind: 'watched' as const, detail: 'Episode 5', title: 'Frieren', uri: FRIEREN, cover: 'https://img.anili.st/frieren.jpg', categories: ['ANIME', 'SERIES'] }
const HOUR = 3_600_000

describe('what a save of the tracking row tells', () => {
  test('its strongest change: Completed, else progress up, else Watching', () => {
    expect(activityOf({ status: 'WATCHING', progress: 4 }, { status: 'WATCHING', progress: 5 })).toEqual({ kind: 'watched', episode: 5 })
    expect(activityOf({ status: 'WATCHING', progress: 11 }, { status: 'COMPLETED', progress: 12 })).toEqual({ kind: 'completed' })
    expect(activityOf({ status: 'PLANNING', progress: 0 }, { status: 'WATCHING', progress: 0 })).toEqual({ kind: 'started' })
    expect(activityOf({ status: null, progress: 0 }, { status: 'WATCHING', progress: 1 }), 'the first episode of a show not listed').toStrictEqual({ kind: 'watched', episode: 1 })
    expect(activityOf({ status: null, progress: 1 }, { status: null, progress: 2 }), 'a second raise before the trackers answer').toStrictEqual({ kind: 'watched', episode: 2 })
    expect(activityOf({ status: 'PLANNING', progress: 0 }, { status: 'PLANNING', progress: 1 }), 'a raise of a work already listed').toStrictEqual({ kind: 'watched', episode: 1 })
    expect(activityOf({ status: 'WATCHING', progress: 5 }, { status: 'WATCHING', progress: 3 }), 'a count lowered').toBeUndefined()
    expect(activityOf({ status: 'COMPLETED', progress: 12 }, { status: 'COMPLETED', progress: 12 }), 'a score alone').toBeUndefined()
    expect(activityOf({ status: 'WATCHING', progress: 3 }, { status: 'PAUSED', progress: 3 })).toBeUndefined()
  })

  // a book's row counts volumes beside its chapters: raised past its start, each is a read
  test("a book's: raised from nothing, by a chapter or a volume, it is started, as Reading picked is, and only from nothing", () => {
    const nothing = { status: null, progress: 0, progressVolumes: 0 }
    expect(activityOf(nothing, { ...nothing, progress: 1 }), 'its first chapter').toStrictEqual({ kind: 'started' })
    expect(activityOf(nothing, { ...nothing, progressVolumes: 1 }), 'its first volume').toStrictEqual({ kind: 'started' })
    expect(activityOf(nothing, { ...nothing, status: 'WATCHING' }), 'Reading picked').toStrictEqual({ kind: 'started' })
    expect(activityOf(nothing, { ...nothing, status: 'COMPLETED', progress: 1 }), 'a one-shot read').toStrictEqual({ kind: 'completed' })
    expect(activityOf({ ...nothing, progress: 1 }, { ...nothing, progress: 2 }), 'a second raise before the trackers answer').toStrictEqual({ kind: 'read', chapter: 2 })
    expect(activityOf({ ...nothing, progressVolumes: 1 }, { ...nothing, progressVolumes: 2 }), 'a second volume').toStrictEqual({ kind: 'read', volume: 2 })
    expect(activityOf({ ...nothing, status: 'PLANNING' }, { ...nothing, status: 'PLANNING', progress: 1 }), 'raised from Plan to read').toStrictEqual({ kind: 'read', chapter: 1 })
  })

  test("a book's chapter or volume raised is a read of it, the chapter where both rose, and a show's episode stays a watch", () => {
    const reading = { status: 'WATCHING', progress: 11, progressVolumes: 2 }
    expect(activityOf(reading, { ...reading, progress: 12 })).toStrictEqual({ kind: 'read', chapter: 12 })
    expect(activityOf(reading, { ...reading, progressVolumes: 3 })).toStrictEqual({ kind: 'read', volume: 3 })
    expect(activityOf(reading, { ...reading, progress: 20, progressVolumes: 3 }), 'both').toStrictEqual({ kind: 'read', chapter: 20 })
    expect(activityOf(reading, { ...reading, progress: 10, progressVolumes: 1 }), 'lowered').toBeUndefined()
    expect(activityOf(reading, { ...reading, status: 'COMPLETED', progress: 12 }), 'finished wins').toStrictEqual({ kind: 'completed' })
    expect(activityOf({ status: 'WATCHING', progress: 11 }, { status: 'WATCHING', progress: 12 }), 'the control: a show').toStrictEqual({ kind: 'watched', episode: 12 })
  })

  // a slower tracker's earlier save, or a card's save of another field, is not the read landing
  test('a save holds a read when it carries that chapter, or that volume', () => {
    expect(holds({ progress: 12 }, { kind: 'read', chapter: 12 })).toBe(true)
    expect(holds({ progress: 11 }, { kind: 'read', chapter: 12 })).toBe(false)
    expect(holds({ progressVolumes: 3 }, { kind: 'read', volume: 3 })).toBe(true)
    expect(holds({ progress: 3 }, { kind: 'read', volume: 3 }), "a chapter's save is not the volume's").toBe(false)
    expect(holds({ progressVolumes: 2 }, { kind: 'read', volume: 3 }), "a slower tracker's earlier volume").toBe(false)
    expect(holds({ status: 'WATCHING' }, { kind: 'read', volume: 3 }), 'a status alone').toBe(false)
    expect(holds({ progress: 12 }, { kind: 'watched', episode: 12 }), 'the control: an episode').toBe(true)
  })
})

describe('the post a save makes', () => {
  test("the show's title, its page on this site under its name, its https cover and the id stub keeps it under, AniList's first", () => {
    expect(postOf(saved, ORIGIN)).toStrictEqual({
      kind: 'watched',
      title: 'Frieren',
      link: 'https://anime.fkn.app/title/ag:(anilist:154587)/frieren',
      detail: 'Episode 5',
      image: 'https://img.anili.st/frieren.jpg',
      subject: 'anilist:154587',
    })
    expect(postOf({ kind: 'started', title: 'A film', uri: 'ag:(jw:tm1)' }, ORIGIN), 'known by no catalogue: its own id').toStrictEqual({
      kind: 'started', title: 'A film', link: 'https://anime.fkn.app/title/ag:(jw:tm1)/a-film', subject: 'jw:tm1',
    })
  })

  // a name in letters other than Latin ones is percent-encoded, nine characters for each
  test('a link of more than 300 characters with the name leaves it out', () => {
    const page = 'https://anime.fkn.app/title/ag:(anilist:154587)'
    const named = postOf({ ...saved, title: 'あ'.repeat(28) }, ORIGIN)!.link
    expect(named, 'the control: 300 characters').toBe(`${page}/${encodeURIComponent('あ'.repeat(28))}`)
    expect(named).toHaveLength(300)
    expect(postOf({ ...saved, title: 'あ'.repeat(29) }, ORIGIN)!.link).toBe(page)
  })

  test("within Social's caps: 150 code points of title, 40 of detail, an https image of 300 characters at most", () => {
    const capped = postOf({ ...saved, title: `  ${'あ'.repeat(200)}`, detail: 'x'.repeat(60) }, ORIGIN)!
    expect(Array.from(capped.title)).toEqual(Array(150).fill('あ'))
    expect(capped.detail).toBe('x'.repeat(40))
    expect(postOf({ ...saved, cover: 'http://img.anili.st/frieren.jpg' }, ORIGIN)!.image).toBeUndefined()
    expect(postOf({ ...saved, cover: `https://img.anili.st/${'a'.repeat(300)}.jpg` }, ORIGIN)!.image).toBeUndefined()
  })

  // Social refuses a line holding any of these, so a post or a live activity holding one would be dropped whole
  test('a line as Social takes it: breaks and runs of spaces as one space, no control or bidi character, no lone surrogate', () => {
    expect(clip('\u2068E5 - \u202aHello\u202c\n\tWorld\u0007\u2069 ', 128)).toBe('E5 - Hello World')
    expect(clip('\ud800bad', 10)).toBe('�bad')
    expect(Array.from(clip('a😀b'.repeat(60), 128))).toHaveLength(128)
    expect(postOf({ ...saved, title: 'Frieren:\n\u2068Beyond\u2069 Journey’s End', detail: 'Episode\t5\u0000' }, ORIGIN)).toMatchObject({
      title: 'Frieren: Beyond Journey’s End', detail: 'Episode 5',
    })
  })

  test('none with no title, no one id for the show, or no https page for it', () => {
    expect(postOf({ ...saved, title: ' ' }, ORIGIN)).toBeUndefined()
    expect(postOf({ ...saved, title: null }, ORIGIN)).toBeUndefined()
    expect(postOf({ ...saved, uri: 'ag:(anilist:1,anilist:2)' }, ORIGIN), 'two shows').toBeUndefined()
    expect(postOf({ ...saved, uri: `ag:(jw:${'a'.repeat(61)})` }, ORIGIN)?.subject, 'an id of 64 characters').toBe(`jw:${'a'.repeat(61)}`)
    expect(postOf({ ...saved, uri: `ag:(jw:${'a'.repeat(62)})` }, ORIGIN), 'an id of 65 characters').toBeUndefined()
    expect(postOf({ ...saved, uri: 'ag:(jw:été)' }, ORIGIN), 'an id beyond printable ASCII').toBeUndefined()
    expect(postOf(saved, 'http://localhost:4173')).toBeUndefined()
  })
})

describe('the poster', () => {
  const fake = (state: PublishingState, answer: PublishAnswer = { ok: true, id: 'entry' }) => {
    const posted: Post[] = []
    return { posted, publishing: vi.fn(async () => state), publish: vi.fn(async (post: Post) => { posted.push(post); return answer }) }
  }

  test('posts only while the viewer allowed it, and only the kinds allowed', async () => {
    for (const state of [{ state: 'off' }, { state: 'asked' }, { state: 'no-name' }, { state: 'unavailable' }, { state: 'allowed', kinds: ['started'] }] as PublishingState[]) {
      const calls = fake(state)
      await createPoster(calls, () => ORIGIN)(saved)
      expect(calls.publishing, state.state).toHaveBeenCalledOnce()
      expect(calls.posted, state.state).toEqual([])
    }
    const calls = fake({ state: 'allowed', kinds: ['started', 'watched', 'completed'] })
    await createPoster(calls, () => ORIGIN)(saved)
    expect(calls.posted).toEqual([postOf(saved, ORIGIN)])
  })

  test('at most 10 an hour from the page, and a refused post is dropped, never sent again', async () => {
    let now = 1_000_000
    const calls = fake({ state: 'allowed', kinds: ['watched'] }, { ok: false, reason: 'too-many' })
    const post = createPoster(calls, () => ORIGIN, () => now)
    for (let episode = 1; episode <= 12; episode++) await post({ ...saved, detail: `Episode ${episode}` })
    expect(calls.posted.map(({ detail }) => detail)).toEqual(Array.from({ length: 10 }, (_, at) => `Episode ${at + 1}`))
    now += HOUR - 1
    await post({ ...saved, detail: 'Episode 13' })
    expect(calls.posted).toHaveLength(10)
    now += 1
    await post({ ...saved, detail: 'Episode 14' })
    expect(calls.posted.at(-1)?.detail).toBe('Episode 14')
  })

  // the viewer's choices as they stand when each save lands, the defaults unless given
  const CHAINSAW_MAN = { title: 'Chainsaw Man', uri: 'ag:(anilist:105778,malmanga:116778)', categories: ['MANGA'], type: 'MANGA', countryOfOrigin: 'JP', labels: { genres: [], tags: [], adult: false } }
  const books = (): SocialChoices => ({ ...readSocialChoices(), posted: { ...readSocialChoices().posted, manga: true } })

  test("a book's start and completion are posted only with its switch on, as a show's are, and never as a watch", async () => {
    const allowed = { state: 'allowed', kinds: ['started', 'watched', 'completed'] } as PublishingState
    const off = fake(allowed)
    for (const kind of ['started', 'completed', 'watched'] as const) await createPoster(off, () => ORIGIN)({ kind, ...CHAINSAW_MAN })
    expect([off.publishing.mock.calls.length, off.posted], 'Manga off, as it is until the viewer turns it on').toEqual([0, []])

    const on = fake(allowed)
    const post = createPoster(on, () => ORIGIN, Date.now, books)
    for (const kind of ['started', 'completed'] as const) await post({ kind, ...CHAINSAW_MAN })
    await post({ kind: 'watched', detail: 'Episode 98', ...CHAINSAW_MAN })
    expect(on.posted).toStrictEqual(['started', 'completed'].map(kind => ({
      kind, title: 'Chainsaw Man', link: 'https://anime.fkn.app/title/ag:(anilist:105778)/chainsaw-man', subject: 'anilist:105778',
    })))
  })

  // a chapter takes minutes, and Social keeps 10 posts an hour from an app: a reader raising one chapter after another
  // would fill the hour, and the book's Finished and any episode watched in it would be dropped
  describe("a title's reads", () => {
    const READS = { state: 'allowed', kinds: ['started', 'watched', 'read', 'completed'] } as PublishingState
    const read = (chapter: number) => ({ kind: 'read' as const, detail: `Chapter ${chapter}`, ...CHAINSAW_MAN })
    const settle = () => vi.advanceTimersByTimeAsync(0)

    test('the first posts at once, and those raised within half an hour are held: the latest alone posts when the time is up', async () => {
      vi.useFakeTimers()
      const calls = fake(READS)
      const post = createPoster(calls, () => ORIGIN, Date.now, books)
      await post(read(3))
      expect(calls.posted.map(({ detail }) => detail)).toEqual(['Chapter 3'])
      for (const chapter of [4, 5, 6]) {
        await vi.advanceTimersByTimeAsync(4 * 60_000)
        await post(read(chapter))
      }
      await vi.advanceTimersByTimeAsync(READ_EVERY - 12 * 60_000 - 1)
      expect(calls.posted, 'held').toHaveLength(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(calls.posted.map(({ detail }) => detail), 'one post for the three').toEqual(['Chapter 3', 'Chapter 6'])
      // that post starts the next half hour
      await post(read(7))
      await settle()
      expect(calls.posted, 'held again').toHaveLength(2)
      await vi.advanceTimersByTimeAsync(READ_EVERY)
      expect(calls.posted.map(({ detail }) => detail)).toEqual(['Chapter 3', 'Chapter 6', 'Chapter 7'])
      // and with nothing held, a read after the time is up posts at once
      await vi.advanceTimersByTimeAsync(READ_EVERY)
      await post(read(8))
      expect(calls.posted.at(-1)?.detail).toBe('Chapter 8')
      vi.useRealTimers()
    })

    test('a book finished drops the read held, and its completion posts at once', async () => {
      vi.useFakeTimers()
      const calls = fake(READS)
      const post = createPoster(calls, () => ORIGIN, Date.now, books)
      await post(read(96))
      await post(read(97))
      await post({ kind: 'completed', ...CHAINSAW_MAN })
      await vi.advanceTimersByTimeAsync(READ_EVERY)
      expect(calls.posted.map(({ kind, detail }) => [kind, detail])).toEqual([['read', 'Chapter 96'], ['completed', undefined]])
      vi.useRealTimers()
    })

    test('another title is paced by itself, under whatever address its cluster has grown to, and a watch is never held', async () => {
      vi.useFakeTimers()
      const calls = fake(READS)
      const post = createPoster(calls, () => ORIGIN, Date.now, books)
      const OTHER = { ...CHAINSAW_MAN, title: 'Look Back', uri: 'ag:(anilist:132029)' }
      await post(read(3))
      await post({ kind: 'read', detail: 'Chapter 1', ...OTHER })
      await post({ ...read(4), uri: 'ag:(anilist:105778,kitsu:99999,malmanga:116778)' })
      for (const episode of [5, 6, 7]) await post({ ...saved, detail: `Episode ${episode}` })
      await settle()
      expect(calls.posted.map(({ title, detail }) => `${title}: ${detail}`)).toEqual(['Chainsaw Man: Chapter 3', 'Look Back: Chapter 1', 'Frieren: Episode 5', 'Frieren: Episode 6', 'Frieren: Episode 7'])
      await vi.advanceTimersByTimeAsync(READ_EVERY)
      expect(calls.posted.at(-1)?.detail, 'the grown address is the same title').toBe('Chapter 4')
      vi.useRealTimers()
    })

    test('a read held is posted by the choices as they stand when its time is up', async () => {
      vi.useFakeTimers()
      let choices = books()
      const calls = fake(READS)
      const post = createPoster(calls, () => ORIGIN, Date.now, () => choices)
      await post(read(3))
      await post(read(4))
      choices = { ...choices, posted: { ...choices.posted, manga: false } }
      await vi.advanceTimersByTimeAsync(READ_EVERY)
      expect(calls.posted.map(({ detail }) => detail), 'Manga turned off meanwhile').toEqual(['Chapter 3'])
      vi.useRealTimers()
    })
  })

  test('a title the choices keep out is dropped without asking Social, and a change applies from the next save', async () => {
    let choices: SocialChoices = { ...readSocialChoices(), never: ['ecchi'] }
    const calls = fake({ state: 'allowed', kinds: ['started', 'watched', 'completed'] })
    const post = createPoster(calls, () => ORIGIN, Date.now, () => choices)
    const labels = { genres: ['Adventure', 'Ecchi'], tags: [], adult: false }
    await post({ ...saved, labels })
    await post(saved)
    expect([calls.publishing.mock.calls.length, calls.posted], 'its genre picked, and its labels not known').toEqual([0, []])
    choices = readSocialChoices()
    await post({ ...saved, labels })
    expect(calls.posted).toEqual([postOf(saved, ORIGIN)])
  })

  test('maps *.sdbx.app sandbox origins to https://stub.fkn.app while keeping site origins intact', () => {
    expect(activityOrigin({ origin: 'https://0x3lk9k4779agjbj1og4i6hu.sdbx.app', hostname: '0x3lk9k4779agjbj1og4i6hu.sdbx.app' })).toBe('https://stub.fkn.app')
    expect(activityOrigin({ origin: 'https://0x3lk9k4779agjbj1og4i6hu.sdbx.app' })).toBe('https://stub.fkn.app')
    expect(postOf(saved, activityOrigin({ origin: 'https://0x3lk9k4779agjbj1og4i6hu.sdbx.app' }))?.link)
      .toBe('https://stub.fkn.app/title/ag:(anilist:154587)/frieren')
    expect(activityOrigin({ origin: 'https://anime.fkn.app', hostname: 'anime.fkn.app' })).toBe('https://anime.fkn.app')
    expect(activityOrigin({ origin: 'https://evil.sdbx.app.example.com', hostname: 'evil.sdbx.app.example.com' })).toBe('https://evil.sdbx.app.example.com')
    expect(postOf(saved, activityOrigin({ origin: 'http://localhost:4560', hostname: 'localhost' }))).toBeUndefined()
  })

  test('never throws, whatever fails', async () => {
    const calls = { publishing: vi.fn(async (): Promise<PublishingState> => { throw new Error('gone') }), publish: vi.fn() }
    await expect(createPoster(calls, () => ORIGIN)(saved)).resolves.toBeUndefined()
    await expect(createPoster(calls, () => { throw new ReferenceError('location is not defined') })(saved)).resolves.toBeUndefined()
    expect(calls.publish).not.toHaveBeenCalled()
  })
})
