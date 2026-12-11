/** A picture of a chapter: its address, and the size its platform draws it at, a height possibly fractional. */
export type ChapterPicture = { url: string, width: number, height: number }

/**
 * What reading a chapter's page answers:
 *
 * - `pictures`: every picture of the chapter, in reading order;
 * - `gone`: the platform answered that the chapter is not there, as it answers a chapter no longer free and one that
 *   never existed alike;
 * - `not-opened`: the platform answered a page that shows no chapter, or shows another than the one asked.
 *
 * A read that fails (a relay error, a 5xx, no network) throws.
 */
export type ChapterAnswer = { kind: 'pictures', pictures: ChapterPicture[] } | { kind: 'gone' | 'not-opened' }
