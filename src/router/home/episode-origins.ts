/**
 * Which origins an episode row may show a source for.
 *
 * A single-source episode may have a raw uri. Read its handles directly so it still gets a source icon.
 *
 * SAME_AS only, matching the source list the modal builds from these ids. A PART_OF handle names a
 * DIFFERENT episode, so an icon minted from one would route playback at the wrong stream.
 */
export const episodeOriginIds = (
  episode: { handles?: readonly { relation: string, node: { origin: string } }[] | null } | null | undefined
): string[] => [...new Set(
  (episode?.handles ?? [])
    .filter(handle => handle.relation === 'SAME_AS')
    .map(handle => handle.node.origin)
)]
