// Playback sync through a source PLUGIN, across two real browser contexts and all three hops: stub's
// page, the plugin's frame (a sandbox origin), and a nested player embed inside it. A host and a guest open
// the same extsrc release through the plugin, the host's player is paused and moved from inside its
// embed frame, and the guest's embed is read back to see it follow.
//
// HEADFUL. The players stream remote media, and a headless Chromium never gets past "Loading metadata…"
// (measured 2026-08-05), so this needs a compositor: `xvfb-run -s "-screen 0 1280x720x24"` when the
// owner is at the machine. Muted, always.
//
//   STUB_ORIGIN=http://localhost:4560 node scripts/check-party-plugin-playback.mjs
//
// Both contexts ACCEPT the source the link offers before anything else: a `?plugin=` url only opens
// an "Add this source?" prompt, so a run that ignores it has no plugin and no player.
//
// The plugin and its nested player are the deployed ones, because the
// plugin hardcodes the player's embed origin and the package loader fetches over HTTPS. So this runs after
// those two ship, against whichever stub is named. Run it from INSIDE the repo.

import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'

const ORIGIN = process.env.STUB_ORIGIN ?? 'http://localhost:4560'
const PLUGIN = process.env.STUB_PLUGIN ?? 'https:stub.plugins.banou.dev'
// the owner's example: a source release of a fall 2026 episode, played through the plugin
const WATCH = process.env.STUB_WATCH_PATH ?? '/watch/ag:(anilist:207141,anizip:19873,jw:518630-563252,kitsu:50551,mal:63403,nf:82760630-1,extsrc:19873,offline:mal-63403,tvmaze:92274-s1)/ag:(anizip:19873-5,jw:10560899,kitsu:394560,nf:82760636,extsrc:9139402,extsrc:9139482,tvmaze:3668029)/extsrc:9139402'

const chromePath = () => {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  if (!existsSync('/etc/NIXOS')) return undefined
  for (const bin of ['google-chrome-stable', 'chromium']) {
    try { return execFileSync('which', [bin], { encoding: 'utf-8' }).trim() } catch {}
  }
  return undefined
}

let failures = 0
const ok = (label, detail = '') => console.log(`  ok    ${label}${detail ? `  (${detail})` : ''}`)
const bad = (label, detail = '') => { failures++; console.log(`  FAIL  ${label}${detail ? `  (${detail})` : ''}`) }
const check = (condition, label, detail) => condition ? ok(label, detail) : bad(label, detail)

const until = async (read, want, timeout = 60_000, every = 500) => {
  const started = Date.now()
  let last
  while (Date.now() - started < timeout) {
    last = await read().catch(() => undefined)
    if (want(last)) return last
    await new Promise(resolve => setTimeout(resolve, every))
  }
  return last
}

/** The nested player embed frame inside a page, once it exists. */
const embedOf = page => page.frames().find(frame => /player\.example\/embed/.test(frame.url()))

/** What the video in a page's embed is doing, or undefined before there is one. */
const videoOf = async page => {
  const frame = embedOf(page)
  if (!frame) return undefined
  return frame.evaluate(() => {
    const video = document.querySelector('video')
    return video ? { paused: video.paused, time: video.currentTime, ready: video.readyState } : undefined
  }).catch(() => undefined)
}

const widget = page => page.getByRole('button', { name: /Watch together|Hosting|Following|Joining|Party/ })

/**
 * Accept the source this link offers, which is what makes the plugin exist at all.
 *
 * A `?plugin=` url does not install anything: it OFFERS an invite, and stub renders "Add this
 * source?" over the page until somebody answers. A run that skipped it got a watch page with no
 * plugin, no player and nothing to sync, which reads exactly like a broken chain (2026-09-07).
 * Tolerant of the prompt being absent, since a context that already accepted will not see it.
 */
const addTheSource = async page => {
  const add = page.getByRole('button', { name: 'Add source', exact: true })
  if (!await add.count()) return false
  await add.click()
  // gone means FKN took it; still there means it failed and the dialog says so
  await until(() => add.count(), count => count === 0, 60_000)
  return true
}

const run = async () => {
  const browser = await chromium.launch({
    headless: false,
    executablePath: chromePath(),
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'],
  })
  const host = await browser.newContext().then(context => context.newPage())
  const guest = await browser.newContext().then(context => context.newPage())
  for (const [name, page] of [['host', host], ['guest', guest]]) {
    page.on('pageerror', error => bad(`an uncaught page error on the ${name}`, String(error).slice(0, 160)))
  }

  console.log(`\n[party playback via plugin] ${ORIGIN} plugin=${PLUGIN}`)

  console.log('\nthe host starts a party and opens the release through the plugin')
  await host.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' })
  await host.getByRole('button', { name: 'Watch together' }).waitFor({ timeout: 20_000 })
  let hosting = ''
  for (let attempt = 0; attempt < 4 && !/Hosting|Joining/.test(hosting); attempt++) {
    await host.getByRole('button', { name: 'Watch together' }).click().catch(() => {})
    hosting = await until(() => widget(host).innerText(), text => /Hosting|Joining/.test(text), 4_000)
  }
  hosting = await until(() => widget(host).innerText(), text => /Hosting/.test(text), 30_000)
  check(/Hosting/.test(hosting), 'the host is hosting', hosting.replace(/\s+/g, ' '))
  if (!/Hosting/.test(hosting)) { console.log('\nRIG BLIND: no party'); await browser.close(); process.exit(2) }
  await widget(host).dispatchEvent('click')
  const link = await host.getByRole('textbox', { name: 'Invite link' }).inputValue()
  await host.keyboard.press('Escape')

  await host.goto(`${ORIGIN}${WATCH}?plugin=${PLUGIN}`, { waitUntil: 'domcontentloaded' })
  await addTheSource(host)
  const hostVideo = await until(() => videoOf(host), video => video && video.ready >= 2, 180_000, 1_000)
  check(Boolean(hostVideo), 'the host’s embed has a video with data', JSON.stringify(hostVideo))
  if (!hostVideo) { console.log('\nRIG BLIND: the host never got a player, so nothing can be synced'); await browser.close(); process.exit(2) }
  const hostPlaying = await until(() => videoOf(host), video => video && !video.paused && video.time > 1, 60_000, 1_000)
  check(Boolean(hostPlaying), 'and it is playing', JSON.stringify(hostPlaying))

  console.log('\nthe guest joins and lands on the same release')
  await guest.goto(link, { waitUntil: 'domcontentloaded' })
  const landed = await until(() => new URL(guest.url()).pathname, path => path.startsWith('/watch/'), 60_000)
  check(landed === WATCH, 'the guest is on the host’s watch page', landed)
  await addTheSource(guest)
  const guestVideo = await until(() => videoOf(guest), video => video && video.ready >= 2, 180_000, 1_000)
  check(Boolean(guestVideo), 'the guest’s embed has a video with data', JSON.stringify(guestVideo))
  if (!guestVideo) { console.log('\nRIG BLIND: the guest never got a player'); await browser.close(); process.exit(2) }

  console.log('\nthe host pausing and seeking moves the guest')
  // driven from INSIDE the host's embed, the way a viewer's click on the player would land
  const target = 40
  await embedOf(host).evaluate(t => { const v = document.querySelector('video'); v.pause(); v.currentTime = t }, target)
  const guestPaused = await until(() => videoOf(guest), video => video && video.paused && Math.abs(video.time - target) < 3, 30_000)
  check(Boolean(guestPaused), 'the guest paused near the host’s position', JSON.stringify(guestPaused))

  console.log('\nand the host playing again plays the guest')
  await embedOf(host).evaluate(() => document.querySelector('video').play())
  const guestPlaying = await until(() => videoOf(guest), video => video && !video.paused && video.time > target, 60_000, 1_000)
  check(Boolean(guestPlaying), 'the guest is playing, ahead of where it paused', JSON.stringify(guestPlaying))

  console.log('\nCONTROL: the guest’s own pause does not move the host')
  const hostBefore = await videoOf(host)
  await embedOf(guest).evaluate(() => document.querySelector('video').pause())
  await new Promise(resolve => setTimeout(resolve, 3_000))
  const hostAfter = await videoOf(host)
  check(hostAfter && !hostAfter.paused && hostAfter.time > hostBefore.time, 'the host kept playing', JSON.stringify(hostAfter))
  const guestBack = await until(() => videoOf(guest), video => video && !video.paused, 15_000)
  check(Boolean(guestBack), 'and the guest was put back to playing by the next heartbeat', JSON.stringify(guestBack))

  await browser.close()
  console.log(failures ? `\n${failures} failed\n` : '\nall good\n')
  process.exit(failures ? 1 : 0)
}

run().catch(error => { console.error(error); process.exit(1) })
