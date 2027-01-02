import { gql } from '../generated'

/**
 * Every tracker's whole list, joined one row per work: what the My list page, home's new episodes and the Home
 * calendar read, with where the viewer stands on each tracker, which the calendar's Trackers page shows. The watched
 * lists unless `medium` names BOOK, the reading lists, which only My list and home's Continue reading ask.
 */
export const VIEWER_LISTS = gql(`
  subscription ViewerLists($medium: Medium) {
    viewerLists(medium: $medium) {
      _id
      lists {
        _id
        stubDevice
        state
        tracker { id name icon signedIn account }
      }
      rows {
        _id
        uri
        covers
        studios
        episodeCount
        mediaStatus
        type
        countryOfOrigin
        volumeCount
        nextAiringEpisode { episodeNumber airingAt }
        disagreements
        summary { _id status progress progressVolumes score episodeCount updatedAt title cover }
        answers {
          _id
          state
          candidates
          episodeCount
          tracker { id name icon color canWrite canWriteProgress statuses scoreScale canClearScore }
          entry { _id mediaUri status progress progressVolumes score episodeCount updatedAt activityAt }
        }
      }
    }
  }
`)
