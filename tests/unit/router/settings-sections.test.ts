import { expect, test } from 'vite-plus/test'

import { intl } from '../../../src/i18n'
import { SETTINGS_SECTIONS, sectionFromHash } from '../../../src/router/settings/sections'

test('each category has a name and a stable fragment in navigation order', () => {
  expect(SETTINGS_SECTIONS.map(section => intl.formatMessage(section.title))).toEqual(['Sources', 'Plugins', 'Tracking', 'Playback', 'Appearance', 'Language'])
  expect(SETTINGS_SECTIONS.map(section => section.id)).toEqual(['sources', 'plugins', 'tracking', 'playback', 'appearance', 'language'])
})

test('a fragment picks its category, spelled as location.hash spells it', () => {
  expect(sectionFromHash('#sources')).toBe('sources')
  expect(sectionFromHash('#plugins')).toBe('plugins')
  expect(sectionFromHash('#tracking')).toBe('tracking')
  expect(sectionFromHash('#playback')).toBe('playback')
  expect(sectionFromHash('#appearance')).toBe('appearance')
  expect(sectionFromHash('#language')).toBe('language')
})

// the owner, 2026-10-25 (HOR-1019): "I think we can completely remove that Accounts category"
test('no fragment, or one naming no category, Accounts included, picks Sources', () => {
  expect(sectionFromHash('')).toBe('sources')
  expect(sectionFromHash('playback'), 'without its #').toBe('sources')
  expect(sectionFromHash('#Playback')).toBe('sources')
  for (const removed of ['#accounts', '#data', '#api-keys']) expect(sectionFromHash(removed), removed).toBe('sources')
})
