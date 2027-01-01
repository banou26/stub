import type { ComponentChildren } from 'preact'
import type { GetReleasingMediaPageSubscription } from '../../../generated/graphql'

export const layouts = { original: 'Stub', marquee: 'Marquee', screening: 'Screening', stack: 'Stack' } as const
export type Layout = keyof typeof layouts

export const layoutOf = (search: string): Layout | undefined => {
  const value = new URLSearchParams(search).get('theater')
  return value && Object.hasOwn(layouts, value) ? value as Layout : undefined
}

export type HomeItem = GetReleasingMediaPageSubscription['mediaPage']['nodes'][number]

export type TheaterProps = {
  hero: ComponentChildren
  current: HomeItem | undefined
  picks: HomeItem[]
  select: (media: HomeItem) => void
}
