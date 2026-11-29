import { settings } from '../settings-store'

/** The setting holding whether episode scores are blurred until clicked: `off`, or nothing for on. */
export const BLUR_EPISODE_SCORES_KEY = 'stub.episodes.blur-scores'

/** On unless the viewer turned it off, and on when storage cannot be read. */
export const readBlurEpisodeScores = (): boolean => settings.getItem(BLUR_EPISODE_SCORES_KEY) !== 'off'

/** Keeps whether episode scores stay blurred until clicked, and tells every watcher. */
export const setBlurEpisodeScores = (on: boolean) => {
  try {
    if (on) settings.removeItem(BLUR_EPISODE_SCORES_KEY)
    else settings.setItem(BLUR_EPISODE_SCORES_KEY, 'off')
  } catch {}
}

/** Calls `listener` whenever episode score blurring changes, in this tab, in another one, or on the account. */
export const watchBlurEpisodeScores = (listener: () => void): () => void => settings.watch(BLUR_EPISODE_SCORES_KEY, listener)
