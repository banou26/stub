// Writes the picture jobs for shoot.mjs: node tools/calendar-widget/jobs.mjs <jobs.json> [month | covers | trackers | reached]
// (covers: Month's list with its covers, for a build whose MonthView is given `cover`; trackers: for a build of
// build.mjs --lists)
import { writeFileSync } from 'node:fs'

// The owner's tile is the screenshot's at its 1.5 device px per CSS px: a 7 by 2 tile, its frame 2230 by 546. The
// public season stands in for the owner's list, which no picture signs in to read. Each Home theme is photographed on
// a computer set the other way, so a picture shows the widget following Home and not the computer.
const MONTH = { layout: 'calendar', categories: ['ANIME'], statuses: ['ALL'], range: 'month' }
const OTHER = { dark: 'light', light: 'dark' }
const job = (name, width, height, data, theme, extra = {}) => ({
  name: `${name}_${width}x${height}_${data}_${theme}-home_${OTHER[theme]}-computer`, width, height, data, theme, system: OTHER[theme], prefs: MONTH, ...extra,
})

// View Month, saved over the 7 days of Rows: each size class of today's Home and of its grid of 10 rem squares
// (FKN-2350, each tile less 2 px, and less still where that draws otherwise), the states, the settings, the small
// month of View Calendar, right to left and at 200 percent text.
const VIEW = { ...MONTH, layout: 'month', range: 'days' }
const both = (name, width, height, data, extra = {}) => ['dark', 'light'].map(theme => job(name, width, height, data, theme, { prefs: VIEW, ...extra }))
const month = [
  ...[['month-owner', 2230, 546], ['month-2x2', 584, 548], ['month-phone', 358, 548], ['month-large', 1400, 900]].flatMap(([name, width, height]) =>
    ['few', 'season'].flatMap(data => both(name, width, height, data))),
  // January 2027, six weeks, away from today's month: drawn as December is, the first day with a release chosen, and Today
  ...[['month-owner-january', 2230, 546], ['month-2x2-january', 584, 548], ['month-phone-january', 358, 548], ['month-big-january', 478, 638]]
    .flatMap(([name, width, height]) => both(name, width, height, 'season', { press: ['Next month'] })),
  ...[['month-1x2', 284, 548], ['month-2x1', 584, 240], ['month-1x1', 284, 240], ['month-square', 318, 318], ['month-square', 308, 318],
    ['month-square', 296, 296], ['month-wide', 478, 318], ['month-tall', 318, 638], ['month-tall', 296, 616], ['month-big', 478, 638]]
    .flatMap(([name, width, height]) => both(name, width, height, 'season')),
  // a short tile on today: its list opens on the first release still to come
  ...both('month-short', 640, 360, 'season'),
  // the evening, today's first releases out: the list opens on the next one, under today's line stuck at its top
  ...both('month-phone-evening', 358, 548, 'season', { at: '22:00' }),
  ...both('month-owner-evening', 2230, 546, 'season', { at: '22:00' }),
  ...both('month-owner-empty', 2230, 546, 'next'),
  ...both('month-2x2-refused', 584, 548, 'refused'),
  ...both('month-2x2-settings', 584, 548, 'season', { open: true }),
  ...both('month-owner-rtl', 2230, 546, 'season', { language: 'ar' }),
  ...both('month-2x2-rtl', 584, 548, 'season', { language: 'ar' }),
  // a title longer than its row, shortened with an ellipsis left to right and right to left
  ...both('month-phone-long', 358, 548, 'long'),
  ...both('month-2x2-rtl-long', 584, 548, 'long', { language: 'ar' }),
  ...both('month-owner-200', 2230, 546, 'season', { text: 2 }),
  ...both('month-2x2-150', 584, 548, 'season', { text: 1.5 }),
  ...[['calendar-owner', 2230, 546], ['calendar-2x2', 584, 548], ['calendar-3x2', 884, 548]].flatMap(([name, width, height]) =>
    ['dark', 'light'].map(theme => job(name, width, height, 'season', theme))),
]

const covers = [...both('month-2x2-covers', 584, 548, 'season'), ...both('month-owner-covers', 2230, 546, 'few')]

// The settings' Trackers page in a build of build.mjs --lists (./lists.ts), AniList and MyAnimeList connected: with the
// controls where Home opens a link (-link) and without, in each size class, right to left and at 200 percent text
const PAGE = { trackers: true, sessions: ['anilist', 'mal'] }
const LINK = { ...PAGE, opens: ['link'] }
const trackers = [
  ...[['trackers-2x2', 584, 548], ['trackers-phone', 358, 548], ['trackers-1x1', 246, 238], ['trackers-owner', 2230, 546]].flatMap(([name, width, height]) =>
    [...both(`${name}-link`, width, height, 'season', LINK), ...both(name, width, height, 'season', PAGE)]),
  ...both('trackers-2x2-rtl-link', 584, 548, 'season', { ...LINK, language: 'ar' }),
  ...both('trackers-1x1-200-link', 246, 238, 'season', { ...LINK, text: 2 }),
]
// In the widget as built: the settings ending with Trackers, and My list with no tracker connected and nothing in Stub's
// list, whose No releases leads to the trackers, in Rows and in Month
const MINE = { statuses: ['LISTED'] }
const reached = [
  ...both('trackers-settings', 584, 548, 'season', { open: true }),
  ...both('trackers-settings-phone', 358, 548, 'season', { open: true }),
  ...both('trackers-empty-rows', 584, 548, 'season', { prefs: { ...VIEW, ...MINE, layout: 'rows' } }),
  ...both('trackers-empty-month', 584, 548, 'season', { prefs: { ...VIEW, ...MINE } }),
  ...both('trackers-empty-owner-month', 2230, 546, 'season', { prefs: { ...VIEW, ...MINE } }),
]
const named = { month, covers, trackers, reached }

writeFileSync(process.argv[2], JSON.stringify(named[process.argv[3]] ?? [
  ...[['01-owner', 2230, 546], ['02-2x2', 584, 548], ['03-phone2', 358, 548]].flatMap(([name, width, height]) =>
    ['few', 'season'].flatMap(data => ['dark', 'light'].map(theme => job(name, width, height, data, theme)))),
  // December holds no release, the next one is in January: the empty range with the small month
  ...['dark', 'light'].map(theme => job('04-owner-empty', 2230, 546, 'next', theme)),
  job('05-owner-fkn2356', 2230, 546, 'few', 'dark', { fkn2356: true }),
]))
