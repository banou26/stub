import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vite-plus/test'

const text = (path: string) => readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf-8')
const read = (path: string) => JSON.parse(text(path)) as { description: string }

// stub.fkn.app lists manga since the owner's answer of 2026-12-07, so the store listing (package.json) and the installed
// app's description (the web manifest) stop describing a video app alone; since the answer of 2026-12-09 they name manga
// and webtoons in the owner's words, and no novel, which stub lists nowhere for now
test('the store listing, the installed app and the README name the manga and webtoons beside the videos, and no novel nor book', () => {
  for (const path of ['package.json', 'public/app.webmanifest']) {
    const { description } = read(path)
    expect(description, path).toMatch(/\banime\b/i)
    expect(description, path).toMatch(/\bmanga and webtoons\b/)
    expect(description, path).not.toMatch(/\b(novels?|books?)\b/i)
  }
  const readme = text('README.md').split('\n\n')[1]
  expect(readme, 'the README').toMatch(/\bmanga and webtoons\b/)
  expect(readme, 'the README').not.toMatch(/\b(novels?|books?)\b/i)
})
