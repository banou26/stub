import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vite-plus/test'

const read = (path: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf-8')) as { description: string }

// stub.fkn.app lists manga and light novels since the owner's answer of 2026-12-07, so the store listing (package.json)
// and the installed app's description (the web manifest) stop describing a video app alone
test('the store listing and the installed app name the books beside the videos', () => {
  for (const path of ['package.json', 'public/app.webmanifest']) {
    const { description } = read(path)
    expect(description, path).toMatch(/\banime\b/i)
    expect(description, path).toMatch(/\bmanga and light novels\b/)
  }
})
