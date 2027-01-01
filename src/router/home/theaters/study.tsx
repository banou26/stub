import type { HomeTab } from '../../../components/category-tabs'
import type { HomeItem, Layout } from './types'

import { useEffect, useState } from 'preact/hooks'
import HomeTheater from '../theater'
import { homePicks } from './picks'
import Marquee from './marquee'
import Screening from './screening'
import Stack from './stack'

const layouts = { marquee: Marquee, screening: Screening, stack: Stack }

const TheaterStudy = ({ listings, tab, layout }: {
  listings: { nodes: HomeItem[], final: boolean }[]
  tab: HomeTab
  layout: Exclude<Layout, 'original'>
}) => {
  const [selected, select] = useState<HomeItem>()
  const { picks, current } = homePicks(listings, selected)
  // An early listing can gain its artwork later. Keep the first illustrated choice across designs.
  useEffect(() => {
    if (!selected && current?.banners.length && current.shortDescriptions.length) select(current)
  }, [current, selected])
  const Design = layouts[layout]
  const hero = <HomeTheater listings={listings} tab={tab} featured={current}/>
  return <div data-theater={layout}><Design current={current} picks={picks} select={select} hero={hero}/></div>
}

export default TheaterStudy
