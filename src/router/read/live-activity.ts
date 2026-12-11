import type { PlaybackLink } from '../../party/bridge'
import type { PostedTitle } from '../../social/choices'
import type { WatchingMeta } from '../../social/live-activity'
import type { ReadingLink, Wait } from './progress'

import { useMemo } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { chapterName } from '../home/chapters'
import { useWatchLiveActivity } from '../watch/live-activity'
import { IDLE_MS, later } from './progress'

/**
 * The card friends see while the chapter on `link` is read, as a player's link reports to the live activity session
 * (src/social/live-activity.ts): nothing before the viewer's own first scroll in the chapter, then reading while the
 * link's report is not paused and less than IDLE_MS have passed since the viewer last scrolled, whatever keys and
 * presses go on, and paused otherwise, until a scroll of the viewer's after it went paused that the link reports as not
 * paused. Its `time` is the seconds it has shown as reading, stopped while paused, at a rate of 1 with no length and no
 * end, so the session sends at its start, a pause, a resume and on its beat, never on a scroll, and nothing it reports
 * follows the place. `now` and `wait` are the link's clock and timers.
 */
export const readingCard = (
  link: ReadingLink,
  { now = Date.now, wait = later }: { now?: () => number, wait?: Wait } = {},
): Pick<PlaybackLink, 'onReport'> => ({
  onReport: listener => {
    let time = 0
    let since: number | undefined
    // when it last went paused: only a scroll after that reads again
    let stopped = -Infinity
    let unidle = () => {}
    const tell = (paused: boolean) => {
      const scrolled = link.scrolled()
      if (scrolled === undefined) return
      const at = now()
      const left = scrolled + IDLE_MS - at
      const reading = !paused && left > 0 && (since !== undefined || scrolled > stopped)
      if (since !== undefined) time += (at - since) / 1000
      if (since !== undefined && !reading) stopped = at
      since = reading ? at : undefined
      unidle()
      // the link is as it last reported until it reports again, and a scroll since then moves the two minutes on
      if (reading) unidle = wait(() => tell(false), left)
      listener({ paused: !reading, time, rate: 1, at })
    }
    const stop = link.onReport(({ paused }) => tell(paused))
    return () => {
      stop()
      unidle()
    }
  },
})

/**
 * Shares the chapter `chapterUri` read on `link` to Social's live activity as the watch page shares a video
 * (`useWatchLiveActivity`), by `readingCard`'s rules: the book's title, cover and page on stub, the chapter as "Chapter"
 * and its `chapter` number alone, never the platform's own name for it, and a button Read on Stub. Only for a book the
 * viewer's Post to Social choices post reads of, a change of them applying at once; cleared when the link goes.
 */
export const useReadingLiveActivity = (
  link: ReadingLink | undefined,
  chapterUri: string | undefined,
  book: Pick<WatchingMeta, 'uri' | 'title' | 'cover'> & PostedTitle,
  chapter: number | undefined,
) => {
  const intl = useIntl()
  const card = useMemo(() => link && readingCard(link), [link])
  useWatchLiveActivity(card, chapterUri, {
    ...book,
    episodeName: chapterName(intl, { number: chapter }).title,
    pausedLabel: intl.formatMessage({ id: 'Paused#live activity', defaultMessage: 'Paused', description: 'live activity' }),
    buttonLabel: intl.formatMessage({ id: 'Read on Stub', defaultMessage: 'Read on Stub' }),
  }, 'reading')
}
