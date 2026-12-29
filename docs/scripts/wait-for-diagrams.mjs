// Mermaid draws the diagrams one at a time after hydration. Network idle can precede the last SVG.
export const waitForDiagrams = async (page, count, timeout = 15_000) => {
  if (!count) return
  const ready = await page.waitForFunction(expected => {
    const holders = [...document.querySelectorAll('.mermaid')]
    return holders.length === expected && holders.every(holder => holder.querySelector('svg *'))
  }, count, { timeout })
  await ready.dispose()
}
