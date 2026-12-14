// The two documents the `similarMedia` funnel subscribes with, in their own module so a test can parse
// and validate them: worker/extractor.ts reaches urql and cannot load under vitest.
//
// They share one selection because they select the same thing about the same kind of answer: what
// differs between a run and the season holding it is what the CALLER may claim about it, never what
// the row carries. The one field only the container's document asks for says why it is the exception.

/**
 * What an ask selects off an answer. The caller needs enough to build a handle, the scope the answer
 * is checked against, and the titles for the consumer's which-show check.
 *
 * The graph logs a media returned at a source answer position. It also logs each episode when
 * the subscription resolves the episodes field. Ask for that field explicitly so a source
 * reached only through this document can contribute its episodes to the run. Otherwise a
 * title can show the provider in its header but offer none of its episodes for playback.
 *
 * The titles are selected WHOLE. A caller that attaches the answer as a handle writes the node back to
 * the store as a row, where an array of equal length replaces the one it finds, so titles selected as
 * `{ title }` alone cost crunchyroll's rows their language and score (2026-09-05). Every field of
 * `MediaTitle` is here so that row is complete whoever writes it, and so a translation keeps the class
 * that keeps it out of every match (src/sources/translations.ts).
 */
const ANSWER_SELECTION = `
      uri
      origin
      id
      url
      scope
      titles { language title score class }
      episodes {
        uri
        origin
        id
        url
        embedUrl
        mediaUri
        score
        titles { language title score }
        descriptions { language description score }
        shortDescriptions { language shortDescription score }
        thumbnails { url width height language color score }
        releaseDate
        seasonNumber
        episodeNumber
        absoluteEpisodeNumber
        runtime
        averageScore
        videoQualities
        audioQualities
        audioLanguages
        subtitleLanguages
      }`

export const SIMILAR_MEDIA_DOCUMENT = `
  subscription SimilarMedia($input: SimilarMediaInput!) {
    similarMedia(input: $input) {${ANSWER_SELECTION}
    }
  }
`

/**
 * What the funnel selects off a `containing` answer: the selection above, plus the container's own
 * episode count.
 *
 * THE COUNT IS THE DIFFERENCE, and it is here and not in the shared selection on purpose. A container
 * is claimed `PART_OF` and never `SAME_AS` (4.4), so its row never joins the run's cluster and its
 * count never reaches the run's length vote; the season a `similarMedia` answer names DOES join, so
 * adding a count to that selection would put a new number into a vote that decides what every page
 * prints. The placement needs it: a run being laid over a container has to know how many rows it is
 * choosing among, and reading it back off `episodes` would count what one region published rather
 * than what the season holds.
 */
export const CONTAINING_MEDIA_DOCUMENT = `
  subscription ContainingMedia($input: SimilarMediaInput!) {
    containingMedia(input: $input) {${ANSWER_SELECTION}
      episodeCount
    }
  }
`
