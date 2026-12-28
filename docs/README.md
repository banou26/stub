# stub docs

The data flow of stub, as a diagram-heavy Starlight site. Same stack as fkn.dev: Astro, Starlight,
`astro-mermaid`.

```sh
npm install
npm run dev          # localhost:4321
npm run build
npm run check        # build, check every diagram in a real browser, then every citation
npm run check-citations  # every src/, tests/ and scripts/ citation points inside its file
```

## The diagram check is not optional

`astro-mermaid` rewrites a ```` ```mermaid ```` fence into a holder at BUILD time and mermaid draws into
it in the BROWSER. So a diagram with a syntax error builds perfectly and renders as an empty box for
every reader. With the preview server running, `npm run check` loads every page in both themes and asserts:

- the number of holders on a page equals the number of fences in its source
- every holder drew a real `<svg>`, and not mermaid's own syntax-error graphic
- no page scrolls horizontally
- no figure runs under the sidebar or the table-of-contents rail

The last one exists because it was measured wrong twice. A figure that breaks out of the text column
by a fixed amount is centred, does not overflow the viewport, and does not make the body scroll, and
still runs 72px under the TOC at 1280 and 120px at 1920. A check watching only overflow and body
scroll calls that a pass. The breakout is now bounded by `--sl-content-pad-x`, which is the whole of
the honest budget, and a diagram wider than the pane scrolls inside its own figure.

The preview server must be running for `check-diagrams` (`npm run preview -- --port 4321`), and it
resolves `playwright` by walking up to the stub repo's `node_modules`.

## Plugin guide and SDK

The root website build also renders [the plugin guide](src/content/docs/plugins.md) at
`/docs/plugins/`. Edit the Markdown once for both sites. The root unit tests install the archive in
an empty project and compile and run the named code blocks from that page.

From the repository root, run `npm run sdk:check` to rebuild the two modules and declarations
and compare the unpacked archive. The download's exact SHA-512 is pinned in
[`plugin-sdk.test.ts`](../tests/unit/plugin-sdk.test.ts) for existing lockfiles.
For a new SDK, increase `revision` in [the pack script](../scripts/pack-plugin-sdk.mjs), run
`npm run sdk:pack`, add the new archive and its cache headers, and update the guide and
consumer test. Retain every previous download and integrity check. The SDK revision is
independent of the app version.

## Writing a page

Conventions live at `/start/reading-the-diagrams`. The short version: every diagram is a mermaid
fence, every decision node carries the VERBATIM condition under its question, edge labels say what the
branch is rather than yes or no, anything touching `graph.link` or `graph.set` carries an
irreversibility aside, and code comments are quoted as blockquotes with their file:line. The code is
the authority: where it disagrees with a page, the page is what changes.
