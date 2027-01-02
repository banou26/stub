import { allowOf, backgroundRunOf, notificationsOf } from '@fkn/package-manifest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vite-plus/test'

// stub is a MANAGED app since 2026-09-23 (HOR-224 slice 6): it holds no key, and its npm source is
// claimed by this field, which the api reads from registry.npmjs.org/@banou%2fstub/latest and
// compares with EXACT equality. A wrong id reads as another app's claim, and a missing one leaves the
// source pending with every gate green, so both are pinned here rather than noticed at Check now.

// the id fkn.dev minted for Stub on 2026-09-24, founder-derived so it can sign; its website, anime.fkn.app,
// claims the same one by TXT record
const APP = 'fkn:app:173elff365hgaijng4mufbd4zo6lypfskb3zdd5jkpgd4hj4ovjjq'
// the founderless managed app it replaced, stopped 2026-09-24 because nothing could ever sign for it
const RETIRED = 'fkn:app:1opu7jofekzvrc4cuyx4hgbhhn6ifzzqsgi5asopkshqvmznbxfda'

const gitignore = readFileSync(fileURLToPath(new URL('../../.gitignore', import.meta.url)), 'utf-8')

const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf-8')) as {
  name: string
  files: string[]
  keywords: string[]
  fkn?: unknown
}

// since HOR-233 slice 9 every release is signed IN PLACE: `signed: true` is what makes a device ask
// unpkg for the release's fkn.json, and without it a signed package runs unchecked on every device
// that holds no list for Stub
// it also names stub's own address, the sites it reaches and its store images, which the api's claim reader ignores
// (it reads `app` and `signed` only), and the trailer player and music recognizer,
// so that fkn.app can ask for the app and its plugin on one arrival card (FKN-1923) and not on two
test('package.json claims the signed Stub app and names its address, sites, plugin, widgets and store images', () => {
  expect(pkg.name).toBe('@banou/stub')
  expect(pkg.keywords).toEqual(expect.arrayContaining(['fkn', 'fkn-type:app', 'fkn-widget', 'fkn-extra:social-widget@1']))
  expect(pkg.keywords.some(tag => tag.startsWith('fkn-widget:'))).toBe(false)
  // the whole object, so a reserved key riding along is caught too; fkn-network.test.ts checks the sites and
  // store-listing.test.ts the images
  expect(pkg.fkn).toEqual({
    app: APP,
    signed: true,
    url: 'https://stub.fkn.app/',
    sources: ['npm:@banou/stub', 'https:stub.fkn.app', 'https:anime.fkn.app'],
    allow: ['display-capture', 'microphone', 'speaker-selection'],
    backgroundRun: { page: '/episode-alerts', everyHours: 1 },
    notifications: [{ id: 'new-episodes', title: 'New episodes' }],
    network: expect.any(Array),
    plugins: ['npm:@banou/ftube', 'https:magni.fkn.app'],
    // Only the calendar can run directly on Home.
    widgets: [
      { id: 'picks', title: 'Media picks', entry: 'build/widget-picks.js', protocol: 'social-widget@1' },
      { id: 'recent', title: 'Watched and read lately', entry: 'build/widget-recent.js', protocol: 'social-widget@1' },
      // Home puts the default first. Older hosts need one of the original shortcuts.
      { id: 'calendar', title: 'Calendar', entry: 'build/widget-calendar.js', sizes: ['30x30', '60x30', '30x60', '60x60', '1x1'] },
    ],
    background: expect.any(String),
    cover: expect.any(String),
    screenshots: expect.any(Array),
  })
})

test('the release validator accepts tab capture and the sound output picker', () => {
  expect(allowOf(pkg.fkn)).toEqual({ features: ['display-capture', 'microphone', 'speaker-selection'], problems: [] })
  expect(notificationsOf(pkg.fkn)).toEqual({ categories: [{ id: 'new-episodes', title: 'New episodes' }], problems: [] })
  expect(backgroundRunOf(pkg.fkn)).toEqual({ page: '/episode-alerts', everyHours: 1, problems: [] })
})

test('the claim is a managed app id, and not the retired signed one', () => {
  expect(APP).toMatch(/^fkn:app:1[a-z2-7]{52}$/)
  expect(APP).not.toBe(RETIRED)
})

// the release is fkn.json at the package root, which `fkn-sign release . --npm` writes in CI after
// the build: `files` has to ship it, and git never holds one, since each is for one version
test('fkn.json is published with the package, and never committed', () => {
  // what ships, besides negations that leave generated data out of build (tests/unit/npm-entry.test.ts)
  expect(pkg.files.filter(entry => !entry.startsWith('!'))).toEqual(['build', 'build/assets/lib-*', 'fkn.json', 'store'])
  expect(gitignore.split('\n')).toContain('/fkn.json')
})
