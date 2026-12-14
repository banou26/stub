
/** Injected by vite from package.json's version; rendered in the footer. */
declare const __STUB_VERSION__: string
declare const __STUB_COMMIT__: string
/** Defined only for the app and widget entries built for npm. */
declare const __STUB_PACKAGE__: boolean
/** public/icons/icon.svg's markup, read by vite.config.ts. */
declare const __STUB_ICON__: string
/** stub's embed.html, resolved by vite against the chunk that names it. See scripts/embed-page.ts. */
declare const __STUB_EMBED_PAGE__: string

/** A module bundled into one function expression for `frame.evaluate`. See scripts/page-script.ts. */
declare module '*?page-script' {
  const source: string
  export default source
}

/** A saved page, as vite's `?raw` hands it over. */
declare module '*.html?raw' {
  const source: string
  export default source
}

interface ImportMeta {
  /** True in a production build. */
  readonly env: { readonly PROD: boolean }
  /**
   * vite's glob import, in the two forms used: each matching file's default export by its path, `eager` at once or
   * else through a lazy importer.
   */
  glob<T>(pattern: string, options: { import: 'default', eager: true, query?: string }): Record<string, T>
  glob<T>(pattern: string, options: { import: 'default' }): Record<string, () => Promise<T>>
}
