# Paper

To try this example, open Stub, go to **Settings > Appearance** and preview **Paper**. Press `/` to search and `Escape` to dismiss the search field. The format buttons filter loaded results.

To build the independent FKN plugin, run `npm --prefix examples/interface run build` from a Stub checkout with dependencies installed. The package entry is `dist/index.js`. Building the package leaves it unpublished.

[The entry](./index.ts) handles one `stub-ui@1` connection in its own document. It returns a surface before FKN supplies the host API. [The view](./paper.tsx) uses the same surface in the bundled preview. Stub calls `display` for navigation, including browser Back and Forward. Each display cancels the outgoing request and obtains fresh references. Choosing a chapter, episode or film asks Stub to confirm and open it.

The example imports [the SDK](../../src/plugin-sdk.ts) from this checkout. In a separate project, import those declarations from `@banou/stub/plugin` using a release that exports `STUB_UI_PROTOCOL`.

## Authoring another interface

Keep the four [package keywords](./package.json) so the interface picker can find your release.
Declare the public image hosts your design uses in `fkn.network`. FKN asks for package permissions
separately. A pasted HTTPS package can be previewed even when FKN has no version to pin.
An installed Stub may offer **Reload** to refresh its frame policy after a new install. Return to
Appearance and preview the selected package again.

1. Register one `onConnect` handler for `stub-ui@1`. Return a fresh `UiSurface` per connection.
   `describe()` returns the protocol and the three supported screens, `home`, `search` and `title`.
   Wait for `display(screen, scrollTop)` before asking for data. A direct mount cannot authenticate
   its caller by the claimed name or address.
2. Call `host.browse({ id, screen }, receive)`. Use distinct request IDs of 1 to 64 letters, digits,
   dots, underscores or hyphens. Searches accept up to 128 characters. A page contains up to 24 cards
   or 40 parts. Pass `next` as `cursor` with the same screen for another page. A request can also
   end as `denied`, `unavailable` or `cancelled`. Cancel superseded reads with `host.cancel(id)`.
3. Use `host.navigate(screen, scrollTop)` for history and `host.requestOpen(ref, scrollTop)` for
   a native title, episode or chapter. Both offsets refer to the outgoing screen. Stub supplies the
   next screen and its offset to `display`. Treat references as opaque and temporary. Fetch a new
   page if one goes stale. Release the view and its subscriptions on `closed`.

The catalogue uses anonymous public results from AniList and JustWatch, with aired episodes and
published chapters from supported editions when available. The site and disabled sources limit
the result. An empty part list still permits a request to open the native title page.
