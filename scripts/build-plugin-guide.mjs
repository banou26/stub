import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { marked, Renderer } from 'marked'

// The app's static site shares the Starlight source but needs no app or docs runtime.
const root = resolve(import.meta.dirname, '..')
const markdown = readFileSync(join(root, 'docs/src/content/docs/plugins.md'), 'utf8')
const [, title, description, body] = /^---\ntitle: (.+)\ndescription: (.+)\n---\n([\s\S]*)$/.exec(markdown)
const sections = []
const renderer = new Renderer()
renderer.heading = function ({ text, tokens, depth }) {
  const id = text.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  if (depth === 2) sections.push(`<a href="#${id}">${text}</a>`)
  return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}</h${depth}>`
}
const article = marked.parse(body, { renderer, async: false })
const out = join(root, 'build/docs/plugins')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'index.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | Stub</title>
<meta name="description" content="${description}">
<link rel="canonical" href="https://stub.fkn.app/docs/plugins/">
<link rel="icon" href="/icons/icon.svg">
<style>
  :root { color-scheme: light dark; --line: light-dark(#dddeda, #3a3b3b); --paper: light-dark(#f5f5f2, #232527) }
  body { margin: auto; padding: 2rem clamp(1rem, 4vw, 3rem) 6rem; max-width: 68rem;
    font: 1.05rem/1.65 system-ui, sans-serif; color: light-dark(#242525, #eeeeeb); background: light-dark(white, #18191b) }
  header { border-bottom: 1px solid var(--line); padding-bottom: 1.25rem }
  header a { display: inline-flex; align-items: center; gap: .65rem; text-decoration: none; font-size: 1.25rem; font-weight: 750 }
  a { color: light-dark(#a12e17, #ff9c84); text-underline-offset: .18em }
  header a, nav a { color: inherit }
  a:focus-visible { outline: 2px solid currentColor; outline-offset: 4px }
  h1, h2 { line-height: 1.2; letter-spacing: -.03em }
  h1 { font-size: clamp(2rem, 5vw, 3.25rem); margin: 2.5rem 0 1.25rem }
  h2 { font-size: 1.65rem; margin: 2.75rem 0 .75rem; scroll-margin-top: 1rem }
  nav { display: grid; gap: .6rem; font-size: .92rem }
  article { max-width: 48rem; min-width: 0; overflow-wrap: anywhere }
  article > :first-child { margin-top: 0 }
  table { width: 100%; border-collapse: collapse; line-height: 1.45 }
  th, td { text-align: start; vertical-align: top; padding: .6rem .25rem; border-bottom: 1px solid var(--line) }
  @media (max-width: 30rem) { table { font-size: .875rem } }
  li + li { margin-top: .75em }
  code { font: .9em/1.6 ui-monospace, monospace; background: var(--paper); padding: .12em .3em; border-radius: .25em }
  pre { background: var(--paper); padding: 1.1rem; border: 1px solid var(--line); border-radius: .6rem; overflow-x: auto }
  pre code { padding: 0; font-size: .9rem }
  @media (min-width: 60rem) {
    main { display: grid; grid-template-columns: minmax(0, 1fr) 14rem; gap: 4rem }
    nav { grid-column: 2; grid-row: 1; align-self: start; position: sticky; top: 2rem; padding-left: 1.5rem; border-left: 1px solid var(--line) }
    article { grid-column: 1; grid-row: 1 }
  }
  @media (max-width: 59.99rem) { nav { margin-bottom: 2rem } }
</style>
</head>
<body>
<header><a href="/"><img src="/icons/icon.svg" alt="" width="34" height="34">Stub</a></header>
<h1>${title}</h1>
<main>
<nav aria-label="On this page"><strong>On this page</strong>${sections.join('\n')}</nav>
<article>${article}</article>
</main>
</body>
</html>
`)
