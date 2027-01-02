import { gql } from '../generated'

/** Owner-only fields for the selected provider. Keep them out of card, list and import reads. */
export const ENTRY_DETAILS = gql(`
  subscription EntryDetails($input: TrackingInput!) {
    tracking(input: $input) {
      _id
      answers {
        _id
        state
        stubDevice
        error
        tracker { id name account canWrite }
        entry {
          _id
          tracker
          mediaUri
          rewatchCount
          startedAt { year month day }
          completedAt { year month day }
          notes
          isPrivate
          customLists
          availableLists
          favorite
        }
      }
    }
  }
`)
