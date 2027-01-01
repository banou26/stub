import type { ComponentChildren } from 'preact'
import type { GetReleasingMediaPageSubscription } from '../../../generated/graphql'

export const layouts = { original: 'Stub', focus: 'Focus', gallery: 'Gallery', today: 'Today', cards: 'Cards' } as const
export type Layout = keyof typeof layouts

export const layoutOf = (search: string): Layout | undefined => {
  const value = new URLSearchParams(search).get('home')
  return value && Object.hasOwn(layouts, value) ? value as Layout : undefined
}

export type HomeItem = GetReleasingMediaPageSubscription['mediaPage']['nodes'][number]

export type HomeShelf = {
  id: 'season' | 'movies' | 'shows' | 'books'
  title: string
  titleTo?: string
  nodes: HomeItem[]
  content: ComponentChildren
}

/** A layout can move the shared controls, but the page owns the subscriptions and the selection. */
export type HomeLayoutProps = {
  hero: ComponentChildren
  tabs: ComponentChildren
  personal: ComponentChildren
  reading: ComponentChildren
  shelves: HomeShelf[]
  picks: HomeItem[]
  current: HomeItem | undefined
  select: (media: HomeItem) => void
}
