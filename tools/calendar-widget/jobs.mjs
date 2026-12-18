// Writes the picture jobs for shoot.mjs: node tools/calendar-widget/jobs.mjs <jobs.json>
import { writeFileSync } from 'node:fs'

// The owner's tile is the screenshot's at its 1.5 device px per CSS px: a 7 by 2 tile, its frame 2230 by 546. The
// public season stands in for the owner's list, which no picture signs in to read.
const MONTH = { layout: 'calendar', categories: ['ANIME'], statuses: ['ALL'], range: 'month' }
const WEEK = { ...MONTH, layout: 'rows', range: 'days' }
const job = (name, width, height, data, theme = 'dark', extra = {}) => ({ name: `${name}_${width}x${height}_${data}_${theme}`, width, height, data, theme, prefs: MONTH, ...extra })

writeFileSync(process.argv[2], JSON.stringify([
  ...['dark', 'light'].flatMap(theme => ['few', 'season', 'partial'].map(data => job('01-owner', 2230, 546, data, theme))),
  job('02-1x1', 284, 240, 'few'), job('02-1x1', 284, 240, 'season'),
  job('03-smallest', 246, 238, 'few'), job('03-smallest', 246, 238, 'season'),
  job('04-phone2', 358, 548, 'usual'), job('04-phone2', 358, 548, 'few', 'light'),
  job('05-2x2', 584, 548, 'usual'),
  job('06-3x2', 884, 548, 'usual'),
  job('07-largest', 3526, 1162, 'season'),
  job('08-settings-open', 246, 238, 'few', 'dark', { open: true }),
  job('09-arabic', 584, 548, 'usual', 'dark', { language: 'ar' }),
  job('10-text200', 584, 548, 'usual', 'dark', { text: 2 }),
  job('11-2x1-week', 584, 240, 'usual', 'dark', { prefs: WEEK }),
  job('12-next-after-range', 584, 240, 'next', 'dark', { prefs: { ...WEEK, range: 'today' } }),
  job('13-owner-dark-home-light-computer', 2230, 546, 'few', 'dark', { system: 'light' }),
  job('14-settings-open-wide', 884, 548, 'usual', 'dark', { open: true }),
]))
