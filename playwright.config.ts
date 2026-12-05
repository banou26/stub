import { defineConfig } from '@playwright/test'
import { existsSync } from 'fs'
import { execFileSync } from 'child_process'

const detectChromePath = (): string | undefined => {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  if (!existsSync('/etc/NIXOS')) return undefined
  for (const bin of ['google-chrome-stable', 'chromium']) {
    try {
      return execFileSync('which', [bin], { encoding: 'utf-8' }).trim()
    } catch {}
  }
  return undefined
}

export default defineConfig({
  // Both suites live under tests/, so the split is by suffix: .spec.ts is the browser rig, .test.ts
  // is vitest. testMatch is what enforces it; without it playwright collects tests/unit and dies
  // trying to run describe() from the wrong runner.
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  use: {
    // the browser's language is what stub's text follows, so a runner's own never changes what a test reads
    locale: 'en-US',
    // a failed test leaves a picture of its page under test-results, which the Test workflow uploads. Not a trace: with
    // one recording, the short tap of tests/sites.spec.ts ("on a busy page a long press...") failed in 3 CI runs of 3,
    // and in none of the 13 before
    screenshot: 'only-on-failure',
    // the Chromium a viewer's Chrome is, not Playwright's headless shell: that other build makes an empty frame, as FKN's
    // broker frame is in a spec, a Tab stop of its own (Chromium 148, measured 2026-11-02)
    channel: 'chromium',
    launchOptions: {
      executablePath: detectChromePath(),
      // this is the owner's machine: no run gets to make noise on it, headless or not. And no page reaches past the test
      // servers: every other host fails to resolve, whatever a spec's routes miss
      args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE *.localhost, EXCLUDE 127.0.0.1'],
    },
  },
  webServer: {
    command: 'npm run test-server',
    url: 'http://localhost:7357',
    stdout: 'ignore',
    stderr: 'pipe'
  }
})
