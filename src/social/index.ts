import { social, SOCIAL_PACKAGE, SOCIAL_PROTOCOL } from '@banou/social'

import { activityOrigin, createPoster } from './activity'

export type {
  Availability,
  LiveActivity,
  LiveActivityAnswer,
  LiveActivityState,
  Participant,
  Post,
  Presence,
  PublishAnswer,
  PublishingRefusal,
  PublishingState,
  RoomBinding,
} from '@banou/social'

export { social, SOCIAL_PACKAGE, SOCIAL_PROTOCOL }
export {
  LIVE_ACTIVITY_HEARTBEAT_MS,
  LIVE_ACTIVITY_TTL_MS,
  PAUSED_ACTIVITY_TTL_MS,
  SEEK_DRIFT_S,
  STUB_DISCORD_APPLICATION_ID,
  cleanLine,
  createLiveActivitySession,
  watchingActivityOf,
  type LiveActivityCalls,
  type LiveActivitySessionOptions,
  type WatchingInput,
  type WatchingMeta,
  type WatchingPlayback,
} from './live-activity'

/** Social's site, where the viewer answers stub's ask and picks a name. */
export const SOCIAL_SITE = 'https://social.fkn.app/'

/** Posts a save of the tracking row to the viewer's Social page, linking to its canonical site page. */
export const postActivity = createPoster(social, () => activityOrigin())
