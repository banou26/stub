import { render } from 'preact'
import { RawIntlProvider } from 'react-intl'

import PartyWidget from '../src/components/party-widget'
import { PartyPositions } from '../src/components/party-positions'
import { startLanguage } from '../src/i18n'
import { follower, party } from './party-grid-party'

// The page tests/party-grid.spec.ts drives: the header's party button of a host on a watch page, with
// a follower whose name is as long as a name can be, one with a short name, and one that said nothing.
// A hash such as #embed-late is a party of two instead, the short name alone, over a player that knows
// no duration until the spec calls specDuration.
await party.create()
const path = location.pathname
const [mode, late] = location.hash.slice(1).split('-')
if (!late) follower('f1', { t: 'name', name: 'W'.repeat(32) }, { t: 'status', s: 'ready', path, time: 3725, rate: 0 })
follower('f2', { t: 'name', name: 'Alexandra' }, { t: 'status', s: 'loading', path, time: 3725, rate: 0 })
if (!late) follower('f3')

let duration = late ? 0 : 7200
// the area of the positions' box at each frame from before they are drawn, null while they are not in the page
const frames: (number | null)[] = []
Object.assign(window, { specFrames: frames, specDuration: (seconds: number) => { duration = seconds } })

const stage = document.createElement('div')
stage.style.cssText = 'position:relative;height:360px;width:100%;margin-top:60px'
const embed = document.createElement('iframe')
embed.title = 'Party player'
embed.style.cssText = 'height:100%;width:100%;border:none'
embed.srcdoc = `<style>body{margin:0}.control-bar{position:absolute;bottom:56px;left:16px;right:16px}
  .progress-bar{height:4px;background:#555}.padding{position:absolute;bottom:-6px;width:100%;height:20px}</style>
  <div class="control-bar"><div class="progress-bar"><button class="padding" onclick="this.textContent='Scrubbed'">Seek</button></div></div>`
const intl = await startLanguage()
render(<RawIntlProvider value={intl}><PartyWidget/></RawIntlProvider>, document.getElementById('root')!)
if (mode === 'embed' || mode === 'plugin') {
  document.body.append(stage)
  stage.append(embed)
  await party.roster()
  const marks = stage.appendChild(document.createElement('div'))
  marks.style.cssText = 'position:absolute;inset:0;pointer-events:none'
  const sample = () => {
    const box = marks.querySelector('[data-party-positions]')?.getBoundingClientRect()
    frames.push(box ? box.width * box.height : null)
    requestAnimationFrame(sample)
  }
  requestAnimationFrame(sample)
  render(<RawIntlProvider value={intl}><PartyPositions link={{ duration: () => duration }} embed={mode === 'embed' ? embed : undefined}/></RawIntlProvider>, marks)
}
