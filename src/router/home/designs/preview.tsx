import type { HomeTab } from '../../../components/category-tabs'
import type { HomeItem, HomeLayoutProps, Layout } from './layout'

import HomeTheater from '../theater'
import Cinema from './cinema'
import IndexView from './index-view'
import Mosaic from './mosaic'
import { homePicks } from './picks'

const options = { cinema: Cinema, index: IndexView, mosaic: Mosaic }

type Props = Pick<HomeLayoutProps, 'tabs' | 'personal' | 'reading' | 'shelves'> & {
  layout: Exclude<Layout, 'original'>
  category: HomeTab
  selected: HomeItem | undefined
  select: HomeLayoutProps['select']
}

const Preview = ({ layout, category, selected, select, ...slots }: Props) => {
  const { picks, current } = homePicks(slots.shelves, selected)
  const Design = options[layout]
  const hero = <HomeTheater listings={slots.shelves} tab={category} featured={current}/>
  return <Design {...slots} hero={hero} current={current} picks={picks} select={select}/>
}

export default Preview
