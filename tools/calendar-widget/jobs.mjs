// Writes the picture jobs for shoot.mjs: node tools/calendar-widget/jobs.mjs <jobs.json>
import { writeFileSync } from 'node:fs'

// The owner's tile is the screenshot's at its 1.5 device px per CSS px: a 7 by 2 tile, its frame 2230 by 546. The
// public season stands in for the owner's list, which no picture signs in to read. Each Home theme is photographed on
// a computer set the other way, so a picture shows the widget following Home and not the computer.
const MONTH = { layout: 'calendar', categories: ['ANIME'], statuses: ['ALL'], range: 'month' }
const OTHER = { dark: 'light', light: 'dark' }
const job = (name, width, height, data, theme, extra = {}) => ({
  name: `${name}_${width}x${height}_${data}_${theme}-home_${OTHER[theme]}-computer`, width, height, data, theme, system: OTHER[theme], prefs: MONTH, ...extra,
})

writeFileSync(process.argv[2], JSON.stringify([
  ...[['01-owner', 2230, 546], ['02-2x2', 584, 548], ['03-phone2', 358, 548]].flatMap(([name, width, height]) =>
    ['few', 'season'].flatMap(data => ['dark', 'light'].map(theme => job(name, width, height, data, theme)))),
  // December holds no release, the next one is in January: the empty range with the small month
  ...['dark', 'light'].map(theme => job('04-owner-empty', 2230, 546, 'next', theme)),
  job('05-owner-fkn2356', 2230, 546, 'few', 'dark', { fkn2356: true }),
]))
