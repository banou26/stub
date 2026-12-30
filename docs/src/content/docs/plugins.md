---
title: Build a Stub source plugin
description: Match title aliases, connect a small catalogue to Stub, test it in isolation and make it discoverable.
---

A source plugin answers catalogue requests from Stub. This example adds a film called **Star Voyage**. A search for either its English or Japanese title returns the same film. Opening it asks the source for its stable ID.

## Install the SDK

Use Node.js 24 or later. Install [`@banou/stub`](https://www.npmjs.com/package/@banou/stub) as a development dependency.

```sh
npm install -D @banou/stub
```

Starting with version 0.0.147, the package includes `@banou/stub/plugin` for the connection contract and `@banou/stub/plugin-utils` for title matching. Both modules include TypeScript declarations and have no runtime dependencies. Import these subpaths directly. The package root starts the app.

Commit `package-lock.json` so `npm ci` installs the same version. Existing projects can keep their pinned SDK downloads.

For a new project, start with this `package.json` in an empty directory. Replace the package name with one you control before publishing.

```json
{
  "name": "voyage-catalogue-example",
  "version": "1.0.0",
  "type": "module",
  "main": "dist/index.js",
  "files": ["dist"],
  "keywords": ["fkn", "fkn-type:plugin", "fkn-plugin:stub"],
  "scripts": {
    "test": "node --test test.mjs",
    "check": "tsc --strict --noEmit --target ES2022 --module preserve --skipLibCheck index.ts",
    "build": "esbuild index.ts --bundle --platform=browser --format=esm --outfile=dist/index.js"
  }
}
```

Install the SDK and the tools that compile and bundle the browser entry.

```sh
npm install -D @banou/stub @fkn/lib@^0.9.119 typescript esbuild
```

## Match and return a title

Save this as `source.ts`. Compile the aliases once and reuse the resulting predicate for each search. The two subscriptions are async generators. Each yields one answer here and then finishes.

```ts title="source.ts"
import { STUB_SOURCE_PROTOCOL, type StubSource } from '@banou/stub/plugin'
import { titleMatcher } from '@banou/stub/plugin-utils'

const aliases = ['Star Voyage', '星の旅'] as const
const matches = titleMatcher(aliases)
const film = {
  origin: 'voyage', id: '1', uri: 'voyage:1', _id: 'voyage:1',
  categories: ['MOVIE'], handles: [],
  titles: [
    { language: 'en', title: aliases[0] },
    { language: 'ja', title: aliases[1] },
  ],
}
type Args = { input?: { search?: string, uri?: string } }

export function connect({ protocol }: { protocol: string | null }) {
  if (protocol !== STUB_SOURCE_PROTOCOL) throw new Error('Unsupported protocol')
  return {
    origin: film.origin,
    originUrl: 'https://example.org/',
    name: 'Voyage Catalogue',
    isApiOnly: false,
    metadataOnly: true,
    resolvers: {
      Subscription: {
        mediaPage: {
          async *subscribe(_: unknown, { input }: Args) {
            const found = matches(input?.search ?? '')
            yield { mediaPage: { nodes: found ? [film] : [] } }
          },
        },
        media: {
          async *subscribe(_: unknown, { input }: Args) {
            const ids = input?.uri?.split(/[(),]/)
            yield { media: ids?.includes(film.uri) ? film : null }
          },
        },
      },
    },
  } satisfies StubSource
}
```

`titleMatcher(aliases: readonly string[]): (name: string) => boolean` recognizes spelling variations such as `STAR.VOYAGE` and `Ｓｔａｒ　Ｖｏｙａｇｅ`. Supply translations explicitly. An empty alias list matches nothing. The matcher can group multiple seasons, so check the year, season and episode separately when choosing a specific item.

Pick a unique `origin` of 1 to 32 lowercase letters, digits or hyphens, starting with a letter or digit. Keep it stable across versions. Every returned row needs the same origin and a unique `origin:id`. Stub can ask for a single ID or a group such as `ag:(voyage:1,other:42)`. Check whole IDs so `voyage:10` never selects `voyage:1`.

## Connect to Stub

Save the browser entry as `index.ts`. Register the handler as the module loads. FKN calls it once per connection with the protocol requested by the host. Stub asks for `stub-source@1`. Throwing refuses a different protocol.

```ts title="index.ts"
import { onConnect } from '@fkn/lib/packages'
import { connect } from './source.js'

onConnect(connect)
```

FKN runs the package in its own frame. Opening the module in a tab won't connect it to Stub. Keep the handshake short and fetch data only when a resolver needs it. For per-connection resources, use the second argument to [onConnect](https://docs.fkn.dev/guides/packages/#answering-from-the-package) and clean up when its `closed` promise settles.

## Test and bundle

Save this as `test.mjs`. Node can run the source directly, so the tests need neither a browser nor an account.

```js title="test.mjs"
import assert from 'node:assert/strict'
import test from 'node:test'
import { connect } from './source.ts'

test('the source accepts only the Stub protocol', () => {
  assert.throws(() => connect({ protocol: null }), /Unsupported protocol/)
})

test('search and lookup agree on the film ID', async () => {
  const source = connect({ protocol: 'stub-source@1' })
  const { mediaPage, media } = source.resolvers.Subscription
  const first = async (field, input) =>
    (await field.subscribe(undefined, { input }).next()).value

  for (const search of ['STAR.VOYAGE', '星の旅']) {
    const page = await first(mediaPage, { search })
    assert.deepEqual(page.mediaPage.nodes.map(row => row.uri), ['voyage:1'])
  }
  const miss = await first(mediaPage, { search: 'Star Voyagers' })
  assert.deepEqual(miss.mediaPage.nodes, [])
  const hit = await first(media, { uri: 'ag:(other:42,voyage:1)' })
  assert.equal(hit.media.uri, 'voyage:1')
  assert.equal((await first(media, { uri: 'voyage:10' })).media, null)
})
```

```sh
npm run check
npm test
npm run build
npm pack --dry-run
```

Both tests should pass. Check that the file list includes `dist/index.js`, the browser ES module named by `main`. The bundle must include the SDK and `@fkn/lib/packages` because the frame loads files from your package and cannot resolve bare npm imports.

## Add and discover the source

To try the build before publishing, put `index.html` and the `dist/` directory side by side at the root of an HTTPS site you control. Allow the page to run in a frame. This is the entire `index.html`.

```html title="index.html"
<!doctype html>
<meta charset="utf-8">
<title>Voyage Catalogue</title>
<script type="module" src="./dist/index.js"></script>
```

1. In [Stub](https://stub.fkn.app/), open **Settings > Sources**. Under **Or add one by its address**, enter your [site root](https://docs.fkn.dev/guides/packages/#sources-over-https), such as `https://voyage.example.org/`. Use a lowercase hostname and omit any port, file path, query or fragment.
2. Choose **Add** and confirm. Look for **Voyage Catalogue** under **Added**. Search for **Star Voyage** and open the result. This example supplies metadata only.
3. To make the plugin discoverable, [publish the built package](https://docs.fkn.dev/recipes/build-a-package/) publicly on npm with all three keywords from the manifest. Stub asks FKN for plugins with ID `stub` when someone chooses **Browse sources**. Registry indexing can take time. You can add a published package immediately by its address, such as `npm:@your-scope/voyage`.

If the package appears but fails to connect, check that `main` exists in the archive, the module registers `onConnect`, and the protocol matches. If Stub rejects a source, check for an invalid origin or a collision with an installed source. A package can return `{ sources: [...] }` to serve several distinct origins on one connection.

## Play several episodes in one frame

Stub keeps your frame mounted and calls `play` for each new release. Return `false` if you cannot play an item. Treat `languages` and `anime` as starting hints. The viewer's saved choices take precedence.

If you provide `onPlayback`, replace the previous listener and report the current file only. Use `picked` and `autoplayNext` for choices the viewer made. When a sleep timer should stop playback at the end of this episode, include `stopAtEnd: true` on each report with `ended: true`, including the final pause. Stub keeps **Next episode** available and skips the countdown. Omit the flag for normal playback. Older sources can keep using `stub-source@1` unchanged.

An empty list sent to `applyExternalSubtitles` clears the previous tracks. Discard pending loads when changing files, even if the next file uses the same track IDs.

## Handle a site check

After a search settles, Stub calls your optional `check()`. Return `null` if the source has no pending check. Otherwise return the check page's `url` and a nonempty `passed` selector. The URL must use your source's host or a subdomain, with the same scheme and port as `originUrl`. Stub displays the source name, an **Extension** badge and **Close**. Your source handles the check in its own frame.

When the viewer presses **Close**, Stub uses the `backend` hint and the extension's availability to choose the argument to `checkDone`. Without a hint, Stub calls `checkDone()` with no arguments.

| `backend` | Extension available | Extension unavailable |
| --- | --- | --- |
| `extension` | `'extension'` | `'cloud'` |
| `cloud` | `'cloud'` | `'cloud'` |
| Omitted | No argument | No argument |

Use `checkDone` to clear pending state. Closing the badge dismisses it for this episode without repeating the search. It does not confirm that the check passed.
