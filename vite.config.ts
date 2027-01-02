import { execSync } from 'child_process'
import { lstatSync, readFileSync } from 'fs'
import { resolve } from 'path'
import { defineConfig, lazyPlugins } from 'vite-plus'
import { nodePolyfills } from 'vite-plugin-node-polyfills'
import preact from '@preact/preset-vite'

import { brokerFrame } from './scripts/broker-frame'
import { embedPage } from './scripts/embed-page'
import { MESSAGE_RULES } from './scripts/i18n-check.mjs'
import { pageScript } from './scripts/page-script'
import { widgetCatalogues } from './scripts/widget-catalogues'
import { appWords } from './src/widget-picks/messages'

// read rather than imported so the manifest does not end up in the bundle
const { name, version, fkn } = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8'))
export { version }

// the header draws stub's icon inline, and vite imports nothing from public/, where the favicon and the web app
// manifest need it
export const icon = readFileSync(resolve(__dirname, 'public/icons/icon.svg'), 'utf8')

// Cloudflare Pages hands the sha in as an env var, and its checkout may carry no usable git metadata, so
// that is the source to trust there. Falls back to git for a local build, and to 'dev' when neither
// answers, because a footer that renders `undefined` is worse than one that admits it does not know.
export const commitOf = (length: number) => {
  const fromPages = process.env.CF_PAGES_COMMIT_SHA
  if (fromPages) return fromPages.slice(0, length)
  try {
    return execSync(`git rev-parse --short=${length} HEAD`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return 'dev'
  }
}

export const commit = commitOf(7)

// A locally linked FKN build must stay live, with only its CommonJS dependency pre-bundled.
const linkedFkn = lstatSync(resolve(__dirname, 'node_modules/@fkn/lib'), { throwIfNoEntry: false })?.isSymbolicLink()

export default defineConfig(() => ({
  define: {
    __STUB_VERSION__: JSON.stringify(version),
    // read off index.html's meta: a sha in the js renames the entry on every commit, and every open tab
    // would take a deploy that changes no code for an update. Off globalThis because the dev server runs every
    // define in each worker too, where there is no document
    __STUB_COMMIT__: `globalThis.document?.querySelector('meta[name="stub-commit"]')?.content`,
    __STUB_ICON__: JSON.stringify(icon),
  },
  fmt: { semi: false, singleQuote: true },
  lint: {
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }, { name: 'formatjs', specifier: 'eslint-plugin-formatjs' }],
    rules: {
      'vite-plus/prefer-vite-plus-imports': 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      ...MESSAGE_RULES,
    },
    options: { typeAware: true, typeCheck: true },
    // docs/ is its own Astro project, left out of tsconfig.json for the same reason: its tsconfig extends
    // astro/tsconfigs/strict, which only its own install provides, so the type check cannot even load it here
    ignorePatterns: ['docs/**'],
    overrides: [
      {
        files: ['tests/**', '**/*.spec.ts', '**/*.test.ts', 'examples/**'],
        rules: {
          'no-floating-promises': 'off',
          'no-unused-vars': 'off',
          'no-unused-expressions': 'off',
        },
      },
    ],
  },
  build: {
    target: 'esnext',
    outDir: 'build',
    rollupOptions: {
      // The website and its lazy views share many small imports. Leave the
      // independent package entries out of this group so widgets stay small.
      output: {
        // A website chunk named lib would otherwise match the npm package's lib-* files.
        chunkFileNames: 'assets/web-[name]-[hash].js',
        // Shared modules may depend on each other's initializers across chunks.
        strictExecutionOrder: true,
        codeSplitting: { groups: [{ name: 'common', minShareCount: 3, includeDependenciesRecursively: false }] },
      },
    },
  },
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    // Vite's HTML scan stops at the worker boundary. Discover its imports and the Node shims before
    // loading home, or a fresh install reloads the page each time another group is discovered.
    entries: ['index.html', 'src/worker/index.ts'],
    exclude: linkedFkn ? ['@fkn/lib'] : [],
    include: [
      ...(linkedFkn ? ['@fkn/lib > ip-address'] : []),
      'buffer',
      'events',
      'stream',
      // Pre-bundle one shared preact/compat via the aliases below, including the player's React icons.
      'react',
      'react-dom',
      '@banou/media-player > lucide-react',
    ],
  },
  resolve: {
    alias: {
      react: 'preact/compat',
      'react-dom': 'preact/compat',
      'react/jsx-runtime': 'preact/jsx-runtime',
    },
    // One @videojs/core is load-bearing: two means the chrome subscribes to one store while the
    // player writes the other, and nothing throws, the controls simply stop responding. Same for
    // emotion, whose second copy would inject into a different cache and lose the styles.
    dedupe: ['react', 'react-dom', '@emotion/react', '@videojs/core', '@videojs/react'],
  },
  plugins: lazyPlugins(() => [
    {
      // Vite merges named inputs. Supply both website pages only when the caller
      // hasn't supplied its own entry points, such as a standalone player.
      name: 'stub-background-page',
      apply: ({ build }, env) => env.command === 'build' && !build?.lib
        && !build?.rollupOptions?.input && !build?.rolldownOptions?.input,
      config: () => ({
        build: {
          rollupOptions: {
            input: { main: resolve(__dirname, 'index.html'), alerts: resolve(__dirname, 'episode-alerts.html') },
          },
        },
      }),
      generateBundle() {
        this.emitFile({
          type: 'asset', fileName: 'package.json',
          source: JSON.stringify({
            name, version, main: 'index.html', keywords: ['fkn', 'fkn-type:app'],
            fkn: { backgroundRun: fkn.backgroundRun, notifications: fkn.notifications },
          }),
        })
      },
    },
    // the shim's dual exports map bundles buffer twice unless pinned to one build, and a resolve.alias won't do it: rolldown doesn't re-alias
    {
      name: 'fkn-resolve-node-polyfill-buffer-shim',
      enforce: 'pre',
      resolveId(id) {
        if (id === 'vite-plugin-node-polyfills/shims/buffer') {
          return resolve(
            __dirname,
            'node_modules/vite-plugin-node-polyfills/shims/buffer/dist/index.js',
          )
        }
      },
    },
    {
      name: 'stub-commit',
      transformIndexHtml: () => [{ tag: 'meta', attrs: { name: 'stub-commit', content: commit }, injectTo: 'head' }],
    },
    {
      // the words only the picks widget shows stay out of each language's chunk, which ships as it did before the
      // widget: its explicit catalogue imports below carry them
      name: 'stub-app-words',
      enforce: 'pre',
      transform: {
        filter: { id: /\/src\/locales\/[\w-]+\.json$/ },
        handler: (code: string) => ({ code: JSON.stringify(appWords(JSON.parse(code) as Record<string, unknown>)), map: null }),
      },
    },
    widgetCatalogues,
    brokerFrame(),
    pageScript(),
    nodePolyfills(),
    embedPage(),
    preact({
      jsxImportSource: '@emotion/react',
    }),
  ]),
}))
