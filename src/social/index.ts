import { social } from '@banou/social'

import { activityOrigin, createPoster } from './activity'

export type { Access, Participant, Person, Post, PostAnswer, Presence, Social, Unready } from '@banou/social'

export { social }

/** Posts a save of the tracking row to the viewer's Social page, linking to its canonical site page. */
export const postActivity = createPoster(social, () => activityOrigin())
