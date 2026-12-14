import { spawnSync } from 'node:child_process'
import { chromium } from 'playwright'

/** Respect CHROME_PATH or the system Chrome on Linux. On macOS use Playwright's full Chromium. */
export const probeBrowser = () => {
  const executablePath = process.env.CHROME_PATH || (process.platform === 'linux'
    ? spawnSync('which', ['google-chrome-stable'], { encoding: 'utf8' }).stdout?.trim()
    : undefined)
  return chromium.launch({
    headless: true,
    args: ['--mute-audio'],
    ...executablePath ? { executablePath } : { channel: 'chromium' },
  })
}
