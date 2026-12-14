import type { GetMediaDetailsSubscription, SearchCardFragment } from '../generated/graphql'
import type { AnimePick } from './data'

import { useSubscription } from 'urql'
import { GetMediaDetailsDocument, MediaDescriptionContentType } from '../generated/graphql'
import { currentMedia, notKept } from '../router/home/modal-media'

export type Card = SearchCardFragment | NonNullable<GetMediaDetailsSubscription['media']>

/** The preview's subscription. Stub's worker owns source selection, merging and the aggregate URI. */
export const useDetails = (uri: AnimePick) => {
  const [result] = useSubscription({
    query: GetMediaDetailsDocument,
    variables: { input: { uri }, descriptionInput: { type: MediaDescriptionContentType.Html } },
  })
  return currentMedia(result, uri) ?? (result.error || notKept(result, uri) ? null : undefined)
}
