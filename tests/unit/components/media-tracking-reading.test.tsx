// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from './dom'

// A chapter read in stub's reader counts through the tracking row's own rules (usePlayed), fed by the reader's link
// (src/router/read/progress.ts) as a player's link feeds them on the watch page.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { useLayoutEffect, useMemo, useState } from 'preact/hooks'
import { act } from 'preact/test-utils'

import type { CompactTracking } from '../../../src/tracking/compact'
import type { ReadingLink } from '../../../src/router/read/progress'

import { MediaType } from '../../../src/generated/graphql'
import { SETTLED_MS } from '../../../src/router/read/progress'
import { READER_POSITIONS_KEY } from '../../../src/utils/watch-positions'
import { reading, SCREEN } from '../router/reading-link'

const answer = (id: string, name: string, state: string, entry?: object) =>
  ({ _id: `answer:${id}`, state, candidates: [], error: null, episodeCount: 400, tracker: { id, name, canWrite: true }, entry: entry ?? null })
const listed = (status: string, progress: number) => answer('stub', 'Stub', 'LISTED', { status, progress, episodeCount: 400 })
let tracking: CompactTracking | undefined
const sent: { trackers: string[], entry: Record<string, unknown> }[] = []

vi.mock('urql', () => ({
  useSubscription: () => [{ data: tracking && { tracking } }],
  useMutation: () => [{}, async ({ input }: { input: (typeof sent)[number] }) => {
    sent.push(input)
    return { data: { saveListEntry: input.trackers.map(tracker => ({ tracker, outcome: 'SAVED' })) } }
  }],
}))

vi.mock('lucide-react', () => Object.fromEntries(
  ['Check', 'ChevronsLeftRight', 'ChevronsRightLeft', 'Frown', 'LoaderCircle', 'Meh', 'Minus', 'Plus', 'Smile', 'Star'].map(name => [name, () => null])))
vi.mock('../../../src/tracking/site-sessions', () => ({ trackerSignInChoices: { read: () => undefined, watch: () => () => {} }, isSiteConnected: () => false }))
vi.mock('../../../src/tracking/site-status', () => ({ recordTrackerAnswers: () => {}, siteStatuses: {} }))
vi.mock('../../../src/tracking/fkn-cloud-live', () => ({ unlockTracker: async () => false }))
vi.mock('../../../src/worker', () => ({ trackerCheck: async () => {} }))
vi.mock('../../../src/social', () => ({ postActivity: async () => {} }))

const { default: MediaTracking } = await import('../../../src/components/media-tracking')
const { createCompactPrefs } = await import('../../../src/tracking/compact-prefs')
const { useResume } = await import('../../../src/router/watch/resume')

const BOOK = 'ag:(anilist:119257,webtoon:en.2154)'
const CHAPTER = 'webtoon:en.2154-315'

const stored = new Map<string, string>()
const hosts: HTMLElement[] = []
beforeEach(() => {
  stored.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
  })
})
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  sent.length = 0
  vi.unstubAllGlobals()
})

// the saves the last render started come back
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
const prefs = () => {
  const values = new Map<string, string>()
  return createCompactPrefs({ getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) } })
}

// the book's tracking row with the chapter's number
const Row = ({ link, chapter }: { link: ReadingLink | undefined, chapter: number }) => (
  <MediaTracking
    work={BOOK}
    address={BOOK}
    uri={BOOK}
    title="Omniscient Reader"
    categories={['MANGA']}
    chapterCount={400}
    type={MediaType.Manga}
    prefsStore={prefs()}
    link={link}
    episode={chapter}
  />
)

// the reading page as it will mount the rules: the row, and the resume on the same link
const Page = ({ link, chapter }: { link: ReadingLink | undefined, chapter: number }) => {
  useResume(link, CHAPTER, [CHAPTER], false, undefined, READER_POSITIONS_KEY, true)
  return <Row link={link} chapter={chapter}/>
}

/** A chapter opened in the reader at `progress`, its link fed by the test as the Reader and the viewer would. */
const opened = async (progress = 0, chapter = 315) => {
  const read = reading()
  read.link.place({ progress, moved: 0 })
  hosts.push(mount(withIntl(<Page link={read.link} chapter={chapter}/>)))
  await settle()
  const step = async (run: () => void) => {
    await act(run)
    await settle()
  }
  return {
    ...read,
    /** The viewer scrolls to `progress` and stops there. */
    reads: (to: number, moved = 100) => step(() => {
      read.scrolled(to, moved)
      read.clock.advance(SETTLED_MS)
    }),
    step,
  }
}
const writes = () => sent.map(({ entry }) => entry)

test('Plan to read moves to Reading at 30 thousandths on a report that is not paused, once', async () => {
  tracking = { summary: null, disagreements: [], answers: [listed('PLANNING', 0)] }
  const { reads } = await opened()
  await reads(0.029)
  expect(writes(), 'the control: 29 thousandths').toEqual([])
  await reads(0.03)
  expect(writes()).toEqual([{ status: 'WATCHING' }])
  await reads(0.2)
  expect(writes()).toHaveLength(1)
})

test('a jump past 30 thousandths is paused, and starts nothing', async () => {
  tracking = { summary: null, disagreements: [], answers: [listed('PLANNING', 0)] }
  const { reads } = await opened()
  await reads(0.5, 2 * SCREEN + 1)
  expect(writes()).toEqual([])
})

test('the chapter is read at 850 thousandths reached by the viewer\'s scrolling', async () => {
  tracking = { summary: null, disagreements: [], answers: [listed('WATCHING', 314)] }
  const { reads } = await opened()
  await reads(0.5, SCREEN)
  await reads(0.849)
  expect(writes(), 'the control: 849').toEqual([])
  await reads(0.85)
  expect(writes()).toEqual([{ progress: 315 }])
})

// Mutation: let Next end the jump's pause, and End then Next counts the chapter read.
test('a jump to the end and then Next raises nothing', async () => {
  tracking = { summary: null, disagreements: [], answers: [listed('PLANNING', 314)] }
  const { link, clock, step } = await opened()
  await step(() => { link.place({ progress: 1, moved: 40 * SCREEN }) })
  await step(() => { link.next() })
  await step(() => { clock.advance(SETTLED_MS) })
  expect(writes()).toEqual([])
})

// End or the viewer crossing a strip of five screens in eight frames of half a screen, none of them a jump's alone
const toEnd = ({ scrolled }: { scrolled: (progress: number, moved: number) => void }, from: number) => {
  for (let frame = 1; frame <= 8; frame++) scrolled(Math.min(1, from + frame / 8), SCREEN / 2)
}

// Mutation: drop End's mark, and its frames read a short chapter to its end.
test('End then Next on a short chapter counts nothing and keeps the place before End', async () => {
  tracking = { summary: null, disagreements: [], answers: [listed('WATCHING', 314)] }
  const { link, step, reads, ...read } = await opened()
  await reads(0.05)
  await step(() => {
    link.acted({ key: 'End', altKey: false, ctrlKey: false, metaKey: false })
    toEnd(read, 0.05)
    link.next()
  })
  expect(writes()).toEqual([])
  expect(JSON.parse(stored.get(READER_POSITIONS_KEY)!)).toEqual([[CHAPTER, 50, 1000, expect.any(Number)]])
})

// Mutation: take the place before each of a jump's moves, and End on a long strip keeps a finished mark from its last.
test('End on a strip of 40 screens, every frame past two screens, then Next keeps the place before End', async () => {
  tracking = { summary: null, disagreements: [], answers: [listed('WATCHING', 314)] }
  const { link, step, reads, ...read } = await opened()
  await reads(0.4)
  await step(() => {
    link.acted({ key: 'End', altKey: false, ctrlKey: false, metaKey: false })
    for (let frame = 1; frame <= 10; frame++) read.scrolled(0.4 + 0.6 * frame / 10, 2.4 * SCREEN)
    link.next()
  })
  expect(writes()).toEqual([])
  expect(JSON.parse(stored.get(READER_POSITIONS_KEY)!)).toEqual([[CHAPTER, 400, 1000, expect.any(Number)]])
})

// Mutation: let End's first frame drop the scroll not stopped yet, and reading to 870 then End and Next counts nothing.
test('a scroll to 870 not stopped yet when End is pressed counts first: then Next raises the chapter read', async () => {
  tracking = { summary: null, disagreements: [], answers: [listed('WATCHING', 314)] }
  const { link, clock, step, reads, ...read } = await opened()
  await reads(0.8)
  await step(() => {
    read.scrolled(0.87, SCREEN)
    clock.advance(SETTLED_MS / 2)
    link.acted({ key: 'End', altKey: false, ctrlKey: false, metaKey: false })
    toEnd(read, 0.87)
    link.next()
  })
  expect(writes()).toEqual([{ progress: 315 }])
  expect(JSON.parse(stored.get(READER_POSITIONS_KEY)!), 'kept finished, as the trackers count it').toEqual([[CHAPTER, expect.any(Number)]])
})

test('the same frames scrolled by the viewer, then Next, count the chapter read', async () => {
  tracking = { summary: null, disagreements: [], answers: [listed('WATCHING', 314)] }
  const { link, step, reads, ...read } = await opened()
  await reads(0.05)
  await step(() => {
    toEnd(read, 0.05)
    link.next()
  })
  expect(writes()).toEqual([{ progress: 315 }])
})

// Mutation: drop the scroll still moving on hiding or on leaving, and reading to the end and going at once counts nothing.
test('a scroll to 900 then the page hidden half a second later counts the chapter read; a jump there counts nothing', async () => {
  tracking = { summary: null, disagreements: [], answers: [listed('WATCHING', 314)] }
  const jumped = await opened()
  await jumped.step(() => {
    jumped.scrolled(0.9, 2 * SCREEN + 1)
    jumped.clock.advance(SETTLED_MS / 2)
    jumped.link.hidden(true)
  })
  expect(writes(), 'the jump').toEqual([])
  unmount(hosts.pop()!)

  const { link, clock, step, scrolled } = await opened()
  await step(() => {
    scrolled(0.9, SCREEN)
    clock.advance(SETTLED_MS / 2)
    link.hidden(true)
  })
  expect(writes()).toEqual([{ progress: 315 }])
})

test('a scroll to 900 then the chapter left half a second later, the row still listening, counts it read', async () => {
  tracking = { summary: null, disagreements: [], answers: [listed('WATCHING', 314)] }
  const { link, clock, step, scrolled } = await opened()
  await step(() => {
    scrolled(0.9, SCREEN)
    clock.advance(SETTLED_MS / 2)
    link.dispose()
  })
  expect(writes()).toEqual([{ progress: 315 }])
})

test('a jump past 850 keeps no finished mark over the place it left, and counts no read', async () => {
  tracking = { summary: null, disagreements: [], answers: [listed('WATCHING', 314)] }
  const { reads } = await opened()
  await reads(0.1)
  await reads(0.9, 20 * SCREEN)
  expect(JSON.parse(stored.get(READER_POSITIONS_KEY)!)).toEqual([[CHAPTER, 100, 1000, expect.any(Number)]])
  expect(writes()).toEqual([])
})

// Mutation: take the seek's own move for the viewer's scroll, and opening a chapter at its kept place starts it.
test('opening a chapter with a kept place, and the reader\'s own scroll to it, start nothing; the viewer\'s first scroll does', async () => {
  stored.set(READER_POSITIONS_KEY, JSON.stringify([[CHAPTER, 420, 1000, 1]]))
  tracking = { summary: null, disagreements: [], answers: [listed('PLANNING', 0)] }
  const { link, clock, step, reads } = await opened()
  await step(() => {
    link.place({ progress: 0.42, moved: 30 * SCREEN })
    clock.advance(SETTLED_MS * 10)
  })
  expect(writes()).toEqual([])
  await reads(0.43)
  expect(writes()).toEqual([{ status: 'WATCHING' }])
})

/**
 * The reading page's shape as the mount draws it, with chapter 315's pictures known and the others still loading: its
 * bars, the strip and its end block or the waiting box, and the row in a keyed slot of its own; the link made with the
 * strip, disposed in a layout effect declared before the hooks that listen to it. `go` moves it to another chapter.
 */
const book = async () => {
  const read = reading()
  read.link.place({ progress: 0, moved: 0 })
  let go = (_chapter: number) => {}
  const Book = () => {
    const [chapter, setChapter] = useState(315)
    go = setChapter
    const pictures = chapter === 315
    const link = useMemo(() => pictures ? read.link : undefined, [chapter, pictures])
    useLayoutEffect(() => () => link?.dispose(), [link])
    useResume(link, `webtoon:en.2154-${chapter}`, [`webtoon:en.2154-${chapter}`], false, undefined, READER_POSITIONS_KEY, true)
    return (
      <div>
        <div className="bar top"/>
        {pictures ? <><ol className="strip"/><div className="end"/></> : <div className="waiting"/>}
        <div key="tracking" className="tracking" hidden={!pictures}><Row link={link} chapter={chapter}/></div>
        <div className="bar bottom"/>
      </div>
    )
  }
  hosts.push(mount(withIntl(<Book/>)))
  await settle()
  return { ...read, go: (chapter: number) => go(chapter) }
}

// Mutation: leave the row's slot unkeyed, and the waiting box takes its element, so the row goes in the render that left
// for the next chapter, before it could write the read Next reported.
test('Next counts the read it reports while the row stays drawn through the wait for the next chapter, linkless', async () => {
  tracking = { summary: null, disagreements: [], answers: [listed('WATCHING', 314)] }
  const { link, scrolled, go } = await book()
  await act(() => { scrolled(0.9, SCREEN) })
  await act(() => {
    link.next()
    go(316)
  })
  await settle()
  expect(writes()).toEqual([{ progress: 315 }])
})

// Mutation: dispose the link in an effect, not a layout effect, and the row stops listening before it reports the scroll.
test('Previous half a second after a scroll to 900, to a chapter still loading, counts the read the link reports as it goes', async () => {
  tracking = { summary: null, disagreements: [], answers: [listed('WATCHING', 314)] }
  const { clock, scrolled, go } = await book()
  await act(() => {
    scrolled(0.9, SCREEN)
    clock.advance(SETTLED_MS / 2)
  })
  await act(() => { go(314) })
  await settle()
  expect(writes()).toEqual([{ progress: 315 }])
  expect(JSON.parse(stored.get(READER_POSITIONS_KEY)!), 'kept finished').toEqual([[CHAPTER, expect.any(Number)]])
})

// Mutation: keep what the link reports before it first plays, and a chapter on one screen is kept finished on opening.
test('a chapter that fits on one screen raises and keeps nothing on opening, its page hidden too, and both once the viewer acts in it', async () => {
  tracking = { summary: null, disagreements: [], answers: [listed('WATCHING', 314)] }
  const { link, clock, step } = await opened(1)
  await step(() => {
    clock.advance(SETTLED_MS * 10)
    link.hidden(true)
  })
  expect(writes()).toEqual([])
  expect(stored.get(READER_POSITIONS_KEY)).toBeUndefined()
  await step(() => { link.hidden(false) })
  await step(() => { link.acted() })
  expect(writes()).toEqual([{ progress: 315 }])
  expect(JSON.parse(stored.get(READER_POSITIONS_KEY)!)).toEqual([[CHAPTER, expect.any(Number)]])
})

test('a chapter opened at its end, as Back after a look there, keeps the place kept before until the viewer scrolls in it', async () => {
  stored.set(READER_POSITIONS_KEY, JSON.stringify([[CHAPTER, 400, 1000, 1]]))
  tracking = { summary: null, disagreements: [], answers: [listed('WATCHING', 314)] }
  const { link, step, reads } = await opened(1)
  await step(() => { link.hidden(true) })
  expect(JSON.parse(stored.get(READER_POSITIONS_KEY)!)).toEqual([[CHAPTER, 400, 1000, 1]])
  await step(() => { link.hidden(false) })
  await reads(0.95, -SCREEN)
  expect(JSON.parse(stored.get(READER_POSITIONS_KEY)!), 'the control: a scroll of the viewer\'s').toEqual([[CHAPTER, expect.any(Number)]])
})
