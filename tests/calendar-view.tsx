import { render } from 'preact'
import { RawIntlProvider } from 'react-intl'

import { startLanguage } from '../src/i18n'
import { daysFrom, spanStart } from '../src/router/calendar/model'
import View from '../src/router/calendar/view'

// The page tests/calendar-view.spec.ts drives: the release calendar's view alone, in a box `window.draw(width)` sizes,
// the way a frame of another page would hold it. Its week: Wednesday 16 December 2026, 18:00 in the browser's zone,
// three releases that evening and sixteen on Saturday.
const NOW = new Date(2026, 11, 16, 18).getTime()
const at = (day: number, hours: number, minutes = 0) => new Date(2026, 11, day, hours, minutes).getTime()
const releases = [
  ...[19, 21, 23].map((hour, index) => ({ title: `Spec Evening ${index + 1}`, at: at(16, hour) })),
  { title: 'Spec Long Title That Runs Over More Than One Line In A Narrow Box', at: at(17, 15) },
  ...Array.from({ length: 16 }, (_, index) => ({ title: `Spec Saturday ${index + 1}`, at: at(19, 14, index * 30) })),
].map(({ title, at }, index) => ({ uri: `anilist:${990_001 + index}`, title, episode: 11, at, listed: index % 3 === 0 }))

const intl = await startLanguage()
const draw = (width: number) => render(
  <RawIntlProvider value={intl}>
    <div id="box" style={{ width: `${width}px` }}>
      <View days={daysFrom(spanStart(NOW, 0), releases)} now={NOW}/>
    </div>
  </RawIntlProvider>,
  document.getElementById('app')!,
)
Object.assign(window, { draw })
