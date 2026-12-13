import { resolve } from 'path'
import { defineConfig } from 'vite-plus'
import preact from '@preact/preset-vite'

import { widgetWords } from './src/widget-picks/messages'

/** The file the package ships the widget as, beside build/index.js: an entry an app's package.json may name. */
export const WIDGET_FILE = 'widget-picks.js'

const SRC = resolve(__dirname, 'src')

// what of stub's own code the widget may carry: its folder, its words of each catalogue, and the language matcher,
// which imports nothing. Anything else of src would bring the app's state along
const OWN = [/\/src\/widget-picks\//, /\/src\/locales\/[\w-]+\.json$/, /\/src\/i18n\/best-language\.ts$/]

// The picks shelf uses only the data Social supplies. Keep Stub's account and storage out of this entry.
const REFUSED = /\/node_modules\/@fkn\/lib\/(?:account|cloud|fs|opfs|rooms|storage)\b/

/**
 * The widget's build, run after the npm entry's: one module, build/widget-picks.js, which the platform loads alone in
 * the widget's frame as it loads `main` in an app's (see vite.lib.config.ts). Its own build and not an entry of that
 * one, which would share chunks with build/index.js and rename them: the app ships exactly as it would without the
 * widget. Everything the widget runs is in the one file, its words of every language included, so it loads no other
 * file and its address never matters.
 */
export default defineConfig({
  publicDir: false,
  base: './',
  // emotion's and preact's builds branch on it, and nothing bundles this file after this build
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  resolve: {
    alias: { react: 'preact/compat', 'react-dom': 'preact/compat', 'react/jsx-runtime': 'preact/jsx-runtime' },
    dedupe: ['preact', '@emotion/react'],
  },
  build: {
    target: 'esnext',
    outDir: 'build',
    // the app's builds ran first and own build/
    emptyOutDir: false,
    lib: { entry: 'src/widget-picks/index.ts', formats: ['es'], fileName: () => WIDGET_FILE },
    rollupOptions: {
      // @banou/social's module ends by building its hub client, `socialAt("https:social.fkn.app")`, unmarked as pure,
      // so the widget would carry the whole hub (social@2, install, presence, the popup) for the serveWidget it imports.
      // scripts/check-npm-entry.mjs refuses a widget file that names social@2
      treeshake: { manualPureFunctions: ['socialAt'] },
      output: { codeSplitting: false, minify: true },
    },
  },
  plugins: [
    {
      // each catalogue as the widget's messages alone: its bundle carries its own words, not stub's thousand
      name: 'widget-words',
      enforce: 'pre',
      transform: {
        filter: { id: /\/src\/locales\/[\w-]+\.json$/ },
        handler: code => ({ code: JSON.stringify(widgetWords(JSON.parse(code) as Record<string, unknown>)), map: null }),
      },
    },
    {
      name: 'widget-contract',
      apply: 'build',
      generateBundle: {
        order: 'post',
        handler(_options, bundle) {
          const outputs = Object.values(bundle)
          const [chunk] = outputs
          if (outputs.length !== 1 || chunk?.type !== 'chunk' || chunk.fileName !== WIDGET_FILE) {
            throw new Error(`the widget build has to emit ${WIDGET_FILE} alone, and emitted ${outputs.map(output => output.fileName).join(', ')}`)
          }
          const wrong = chunk.moduleIds.filter(id => (id.startsWith(SRC) && !OWN.some(own => own.test(id))) || REFUSED.test(id))
          if (wrong.length) throw new Error(`the widget carries what it must not:\n${wrong.join('\n')}`)
        },
      },
    },
    preact({ jsxImportSource: '@emotion/react' }),
  ],
})
