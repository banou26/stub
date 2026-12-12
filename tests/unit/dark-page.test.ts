import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, test } from 'vite-plus/test'

// APP-1263: on series.fkn.app Dark Reader painted html its own grey, and below the first screen, past body's 100vh box,
// the page showed it. stub is dark by design and says so: to the browser from the first paint, and to Dark Reader,
// whose documented lock leaves a page that is dark already as it is. The link preview serves index.html, tags added
// (functions/_middleware.ts), so it says it too.

const ROOT = resolve(import.meta.dirname, '../..')
const text = (path: string) => readFileSync(resolve(ROOT, path), 'utf8')
const head = (path: string) => /<head>([\s\S]*)<\/head>/.exec(text(path))![1]!

describe('stub\'s pages say they are dark', () => {
  test.each(['index.html', 'embed.html'])('%s, to the browser and to Dark Reader', path => {
    expect(head(path)).toContain('<meta name="color-scheme" content="dark" />')
    expect(head(path)).toContain('<meta name="darkreader-lock" />')
  })

  test('the app paints html as it paints body, so no colour of another\'s shows past body\'s screen', () => {
    // src/index.tsx's root styles, as the app's Global writes them
    const rule = (selector: string) => new RegExp(`\\n  ${selector} \\{([^}]*)\\}`).exec(text('src/index.tsx'))![1]!
    const background = (selector: string) => /background-color: (#[0-9a-f]+);/.exec(rule(selector))?.[1]
    expect(background('body')).toBe('#0f0f0f')
    expect(background('html')).toBe(background('body'))
    expect(rule(':root')).toContain('color-scheme: dark;')
  })

  test('the player page paints html and body black', () => {
    expect(/html, body \{([^}]*)\}/.exec(head('embed.html'))![1]).toContain('background: #000;')
  })
})
