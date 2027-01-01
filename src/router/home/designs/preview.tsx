import type { HomeTab } from '../../../components/category-tabs'
import type { HomeItem, HomeLayoutProps, Layout } from './layout'

import HomeTheater from '../theater'
import Focus from './focus'
import Gallery from './gallery'
import Today from './today'
import { homePicks } from './picks'
import { timingOf } from './card-motion'
import { Cards, MotionStudy } from './card-study'

const options = { focus: Focus, gallery: Gallery, today: Today }

type Props = Pick<HomeLayoutProps, 'tabs' | 'personal' | 'reading' | 'shelves'> & {
  layout: Exclude<Layout, 'original'>
  query: string
  covered: boolean
  category: HomeTab
  selected: HomeItem | undefined
  select: HomeLayoutProps['select']
}

const Preview = ({ layout, category, selected, select, query, covered, ...slots }: Props) => {
  const timing = timingOf(query)
  if (layout === 'cards') return (
    <MotionStudy timing={timing} covered={covered}>
      <Cards timing={timing} {...slots}/>
    </MotionStudy>
  )
  const { picks, current } = homePicks(slots.shelves, selected)
  const Design = options[layout]
  const hero = <HomeTheater listings={slots.shelves} tab={category} featured={current}/>
  return (
    <MotionStudy key={layout} timing={timing} covered={covered}>
      <Design {...slots} hero={hero} current={current} picks={picks} select={select}/>
    </MotionStudy>
  )
}

export default Preview
