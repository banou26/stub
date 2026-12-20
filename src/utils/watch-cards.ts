import { useEffect, useState } from 'preact/hooks'
import { CONTINUE_WATCHING_KEY, parseWatchCards, videoKeys, type WatchCard } from './watch-card-data'
import { positions } from './watch-positions'

export { CONTINUE_WATCHING_KEY, type WatchCard, type WatchVideo } from './watch-card-data'

/** Last activity per title, including finishes, oldest first. Reads only the current positions store. */
export const readWatchCards = () => parseWatchCards(positions.getItem(CONTINUE_WATCHING_KEY))

/** Re-read the cards on a change in this tab, another one, or the viewer's account. */
export const useWatchCards = (): WatchCard[] => {
  const [cards, setCards] = useState(readWatchCards)
  useEffect(() => positions.watch(CONTINUE_WATCHING_KEY, () => setCards(readWatchCards())), [])
  return cards
}

/** The last time a viewer played the work, in milliseconds, also when a list names just one of its handles. */
export const lastPlayedAt = (uri: string, cards: readonly WatchCard[]): number | undefined => {
  const ids = new Set(videoKeys(uri))
  return cards.findLast(card => videoKeys(card.uri).some(id => ids.has(id)))?.at
}

/** Store a card or its replacement mark in the same paced file as its playback position. */
export const saveWatchCard = (card: WatchCard) => {
  try { positions.setItem(CONTINUE_WATCHING_KEY, JSON.stringify([card])) } catch {}
}

/** Hide the card after a successful removal, without removing its resume point or hiding a newer play. */
export const hideOnRemoval = (uri: string) => {
  const ids = new Set(videoKeys(uri))
  const find = () => readWatchCards().findLast(card => videoKeys(card.uri).some(id => ids.has(id)))
  const card = find()
  return () => {
    if (card?.video && find()?.at === card.at) {
      saveWatchCard({ uri: card.uri, at: Date.now() })
      positions.flush()
    }
  }
}
