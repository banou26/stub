# Stub

Anime, shows, movies, manga and webtoons in one place. stub gathers the sites you would otherwise check one by
one into a single page per title. You can play videos on your own accounts and read chapters inside Stub. It runs on the
[FKN platform](https://fkn.app), which carries its requests, installs the sources you add and holds the
rooms for watch parties, so stub has no server of its own.

- Live at [anime.fkn.app](https://anime.fkn.app), and inside FKN at
  [fkn.app/app/npm:@banou/stub](https://fkn.app/app/npm:@banou/stub)
- Published on npm as [`@banou/stub`](https://www.npmjs.com/package/@banou/stub)

## Features

- **Settings > Tracking > Export My list** downloads a [private JSON file](docs/list-export.md).
  Choose Stub or connected trackers and optionally include dated Stub history.
- **My list > Rewind** opens your private year of watching and reading. Select a month or title to
  inspect its dated records. Episodes, films, chapters and repeats are counted separately. Progress
  jumps remain single updates. Old entries without dates cannot be assigned to a year.
- **One page per title.** AniList, MyAnimeList, Kitsu, LiveChart, TMDB, TVmaze, IMDb, Trakt, Simkl,
  TheTVDB and more are merged into one page: episodes, trailers, scores, related titles and every
  place to watch it.
- **Search everything at once**, or browse a season by genre, tag, format, status and year, shown as
  covers, cards or a list.
- **Watch on your own accounts.** Crunchyroll plays in stub's own player on your Crunchyroll account,
  Netflix through the FKN browser extension, and your volume carries over from one episode to the next.
- **Read in Stub.** Read starts at the first chapter or continues from your progress. Some publishers, including
  MANGA Plus, display their own viewer inside Stub. Your access depends on the publisher and edition.
- **Movies get a page of their own**, with the runtime, the release date and one Play button.
- **Track as you watch.** One row updates AniList, MyAnimeList, Crunchyroll and stub's own list
  together; hover a tracker to change just that one. A movie is a single Watched button.
- **Watch party.** Share a party link and every guest's player follows the host's, with a chat.
- **Your sources, your way.** Turn any built-in source off in Settings, or add community sources
  published on npm, each running isolated from stub.
- **No API keys, no stub account, no analytics.** Your settings stay in your browser, and your list
  can live in your FKN account, encrypted in your browser before it leaves.

## Built-in media sources

Keep catalogue lookups separate from playback. Stub can display metadata from any catalogue, including song credits
and availability. Only integrate actual media from licensed sites and distributors. If a service has no in-app player,
show its availability without a link that launches playback elsewhere. User-installed plugins run separately.

### Built-in publishers and streaming services

Open a title to see the available editions. [Manga and webtoon publishers](docs/sources/reading.md),
[regional streaming offers](docs/sources/streaming.md) and [public films](docs/sources/public-films.md)
work without a plugin. Use **Settings > Sources** to turn individual sites off or change the play order.
The selected country determines the regional catalogue. A provider can still require sign-in or payment.

## How it is built

- **UI**: Preact, routed with wouter and styled with Emotion, in `src/router` and `src/components`.
  urql is the GraphQL client.
- **Data**: a GraphQL Yoga server in a Web Worker (`src/worker`), reached from the page over
  [osra](https://github.com/banou26/osra). The schema is the `.gql` files under `src`, and
  `npm run gql-generate` writes the types to `src/generated`.
- **Sources**: one extractor per source, `src/sources/<name>/extractor.ts`, listed in
  `src/sources/index.ts`. Every request goes through `cloud.fetch` from `@fkn/lib`.
- **Merge**: `src/worker/store` joins the answers that describe the same title into one record. It
  lives in memory, so a reload starts fresh.
- **Player**: [`@banou/media-player`](https://www.npmjs.com/package/@banou/media-player) on its own
  page (`embed.html`, `src/embed.tsx`).
- **Widgets** ship in this package, under `fkn.widgets` in `package.json`. Each frame loads one entry.
  - The npm keyword `fkn-widget` advertises Calendar for FKN Home. Home loads
    `build/widget-calendar.js` from `src/widget-calendar`. It sits on the tile's own surface in FKN's
    theme, light or dark, and lists the releases of the chosen dates in time order, opening at the next
    one: a few fill the tile as large cards, many become compact rows in as many columns as fit. Select the
    range or sliders to combine categories and list statuses. **Save** keeps these choices in Stub's
    settings. **Reset** returns to seven days of anime with the full calendar's list filter. Where
    the tile has room, **Calendar** adds a small month beside the list and **Rows** leaves it out.
    **Month** draws a whole month, or one week where a month does not fit, with each show in a colour of
    its own and, beside or under it, the releases from the chosen day to the month's end, each with its
    cover; its arrows go a month or a week at a time.
    Today, 7 days, This week and This month follow local time. Custom dates include both ends and
    can span up to six weeks.
    Anime uses the public schedule and My list. Manga, webtoons, series and movies use dated
    entries for titles on My list. **Show more** checks another eight listed titles at a time.
    **Trackers**, last in the settings, shows where each tracker of My list stands on this device and
    Stub's own list. Where Home can open a link, a tracker not signed in has the button of its card in
    Stub's Settings, which opens that card in a new tab; the sign in happens there, and the widget
    follows it with no reload. My list with no tracker connected and nothing listed leads there too.
    Use Home's Open app link to browse Stub.
  - The npm keyword `fkn-extra:social-widget@1` advertises **Media picks** to Social.
    Social connects to `build/widget-picks.js` using the `social-widget@1` protocol. In
    **Page > Panels**, search by title or paste a Stub link into the widget. The same shelf can
    hold anime, shows, films, manga, webtoons and one-shots. A direct link also works for titles
    outside search. Select a result, then choose **Add**. Each change saves automatically.
    **Preview** shows the visitor view. Stub uses its video and reading searches and resolves each
    selection through the title details subscription. The panel holds only the ordered aggregate URIs
    (`{ "picks": ["ag:(first:7,second:19)"], "v": 2 }`), or `null` when cleared. Visitors resolve
    each address through their own Stub catalogue. Source preferences, ranking and merging apply as
    on a title page. No title text or image URL is saved. The shelf fits up to 12 titles within
    Social's 2,048-byte limit. Both widgets share the app's catalogue chunks in the package build.
- **Docs**: `docs/` is a Starlight site that maps how data moves through stub, with diagrams.

## Development

Use Node 24 (`.node-version` names 24.21.0, which CI uses).

```sh
npm ci
npm run data:build     # the anime id data, from the newest anime-offline-database release
npm run gql-generate   # the GraphQL types, into src/generated
npm run dev            # http://localhost:4560
```

`npm run data:build-offline` rebuilds the anime data from the last download instead of fetching it.

```sh
npm run type-check
npm run test:unit      # vitest, tests/unit
npm test               # the unit tests, a test build, then the Playwright specs in tests/*.spec.ts
npm run build          # the app and the npm entry, into build/
```

The Playwright specs run against a test server on port 7357, which `playwright.config.ts` starts.

A push to `main` publishes to npm when `package.json` names a version the registry does not have yet
(`.github/workflows/publish-lib.yml`).

### Signed website releases

To update Home between npm releases, run **Publish signed website package** on the tested
`main` revision. It builds with a temporary version such as `0.0.146-site.1` in the runner,
leaving `0.0.145` on npm. The next regular `0.0.146` takes precedence.

The job uses the existing release key, verifies the archive and uploads it before changing
the default package index. Both `stub.fkn.app` and `anime.fkn.app` serve the same
`/.well-known/fkn-package.json` and versioned `/packages/stub-<version>.zip` downloads.
Check both downloads with `fkn-sign verify`. Start a new run for changed files so people
who pinned an earlier release can still download it.

### The docs site

```sh
cd docs
npm install
npm run dev     # http://localhost:4321
npm run build
```

`npm run check` builds the site and checks every diagram in a real browser. `docs/README.md` covers
what it needs and how to write a page.

## Writing a browsing interface

Open **Settings > Appearance** to try [Paper](examples/interface/README.md) or choose a separate
FKN plugin. Preview lets you browse without changing the default. Back to Stub closes it. A signed-in
viewer can make Paper or a permanently installed, versioned package the default on this device and
site. Use Stub resets the choice. A new package version needs another preview and confirmation.

An interface controls home, search, title pages and episode or chapter lists. Stub keeps its bar,
permission prompts, player and reader. The viewer confirms each handoff. The interface can see
text typed into it and public catalogue data. Its connection has no access to tracker sessions,
private sources, saved lists, history, media streams, arbitrary requests or the worker.

Use the [typed interface contract](src/plugin-sdk.ts) and the [example entry](examples/interface/index.ts)
to implement `stub-ui@1`. The two plugin protocols are independent. A package offering both should
register one `onConnect` provider that dispatches by protocol and keeps each connection separate.

## Writing a source

Follow [Build a Stub source plugin](https://stub.fkn.app/docs/plugins/) to add a small catalogue,
test its connection and make it discoverable under **Settings > Sources > Browse sources**.
The [guide source](docs/src/content/docs/plugins.md) doubles as a tested example.

Starting with version 0.0.147, install both library entries from npm.

```sh
npm install -D @banou/stub
```

Import the [source contract](src/plugin-sdk.ts) from `@banou/stub/plugin` and the
[title matcher](src/plugin-utils.ts) from `@banou/stub/plugin-utils`. Both are self-contained ES
modules with TypeScript declarations. The package root starts the app. The
[larger example](examples/source-plugin/) also shows how to use a package's own fetch and cloud storage.

To share multiple sources, put their addresses in one comma-separated list, for example
`?plugins=https:source.example.org,npm:@example/catalogue`. Stub also reads older links
with repeated `plugins` or `plugin` parameters.

A source can add manga and webtoon chapters with two optional `stub-source@1` hooks.
`chapters({ uri, languages })` receives the book's aggregate URI on the catalogue connection.
Return a list of `PluginChapter` entries. Each entry has a stable `origin:id` key. Include a
chapter number only when the publisher supplies one. Stub combines matching numbers across
editions and keeps unnumbered entries separate. The reader accepts up to 5,000 entries per
source and waits up to 22 seconds for its list. Other sources can appear while it loads.

Opening a listed chapter mounts a fresh copy of the package and calls
`read({ uri, bookUri, languages })` on the corresponding source. Check the key against that
book, open the publisher inside the package, and resolve `true` when its reader is ready.
Keep publisher addresses and account data inside the package. Stub supplies the chapter
list and navigation. Neither hook is required for video sources.

## Privacy

stub has no accounts and no server of its own, and runs no analytics. What it fetched stays in the
tab's memory until you reload. Your settings stay in your browser, and stub's list moves to your FKN
account only when you choose to, encrypted in your browser first. Sign-ins to Crunchyroll, AniList and
MyAnimeList are kept by FKN, or by your browser with the FKN extension, never by stub. The
[privacy page](https://anime.fkn.app/privacy) lists everything stub keeps, where and for how long
(`src/router/privacy`).

## License

MIT, see [LICENSE](./LICENSE).

<!--

Decisions to impl:

Sanitize descriptions in the worker's GraphQL resolvers, on demand, not in the react UI: done, `type: HTML` answers sanitized HTML (sanitize-html), and the pages draw it as it comes
Offer each description's form from the graphql API, not compute it in the react UI: done, `type: HTML` or `TEXT`. Sources send HTML or plain text (a few Kitsu synopses use `*emphasis*`), not Markdown, so the HTML keeps the source's own and only the plain text reads Markdown, as it did


## todo:

make it so that shortDescriptions use the description if unset

re-implement the title infer system for low count searches using smith waterman + sorensen dice coef = magic alignment

make inferred information (episode released so far based on start release date / weeks since then) special colors for the user to distinguish between factual information

make use of Taiga's https://github.com/erengy/anime-relations list to try and infer as accurate episode number as possible.
4k res?:

- https://github.com/bloc97/Anime4K/issues/7
- https://github.com/bloc97/Anime4K/issues/106
- https://github.com/Duke-13/Test_AnimeSuperResolutionForChromeExtensions
- https://gist.github.com/Juszoe/4680d0cb18811a459cc7fa83214e499c#gistcomment-3259179
- https://gist.github.com/NeuroWhAI/ce524cdf6913fae5eee830561bf32f40

IMPL MAL INTEGRATION // https://github.com/prince-ao/myanimelist-oauth/blob/main/lib/malOauth.js

https://unsplash.com/photos/3dnZdTseNKg

-->
