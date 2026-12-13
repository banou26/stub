/** How the shelf lays out its picks: as cards or tiles, in how many columns, and how wide a cover is. */
export type ShelfLayout = { kind: 'cards' | 'tiles', columns: number, cover: number, gap: number }

/** The widget's padding on each side, which the shelf's width leaves out. */
export const PADDING = 10

/**
 * How the shelf lays out `count` picks in a frame `width` px wide. Cards, the cover with the whole title beside it, for
 * 1 to 3 picks on a computer where each card gets 200 px, and for 1 pick on a phone (a frame under 420 px). Else tiles
 * with two lines of title under the cover, in as few rows as the tiles allow and as even as they can be: as many 96 px
 * tiles as fit a row on a computer, so 12 picks are 6 and 6 at every computer width, and 4 columns on a phone, 3 where
 * 4 would be under 60 px (the 242 px panel of a 320 px screen). A tile grows to 115 px on a computer, the widest a 2x
 * screen draws from AniList's 230 px file, and to 150 px on a phone.
 */
export const shelfLayout = (width: number, count: number): ShelfLayout => {
  const room = width - 2 * PADDING
  const phone = width < 420
  if (count <= 1 || (!phone && count <= 3 && (room - (count - 1) * 12) / count >= 200)) {
    return { kind: 'cards', columns: Math.max(1, count), cover: phone ? 96 : 112, gap: 12 }
  }
  const gap = phone ? 8 : 10
  const most = phone ? (room >= 4 * 60 + 3 * gap ? 4 : 3) : Math.max(1, Math.floor((room + gap) / (96 + gap)))
  const columns = Math.ceil(count / Math.ceil(count / most))
  return { kind: 'tiles', columns, cover: Math.min(phone ? 150 : 115, (room - (columns - 1) * gap) / columns), gap }
}
