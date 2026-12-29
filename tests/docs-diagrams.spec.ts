import { expect, test } from '@playwright/test'

import { waitForDiagrams } from '../docs/scripts/wait-for-diagrams.mjs'

test('documentation checks wait for the last diagram even when the others are ready', async ({ page }) => {
  const drawing = '<svg><g><path/><path/></g></svg>'
  await page.setContent(`<div class="mermaid">${drawing}</div><div class="mermaid"></div>`)
  await page.evaluate(svg => {
    setTimeout(() => { document.querySelectorAll('.mermaid')[1]!.innerHTML = svg }, 2600)
  }, drawing)
  await waitForDiagrams(page, 2)
  expect(await page.locator('.mermaid svg').count()).toBe(2)
})

test('a missing diagram fails within the check deadline', async ({ page }) => {
  await page.setContent('<div class="mermaid"></div>')
  await expect(waitForDiagrams(page, 1, 200)).rejects.toThrow(/Timeout/)
})
