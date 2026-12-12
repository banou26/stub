/**
 * Stub's own mark, the header's, as a data URL. The build inlines the markup, so drawing it fetches nothing and resolves
 * no path: it draws wherever stub runs, inside fkn.app on a package's origin too.
 */
export const STUB_ICON = `data:image/svg+xml,${encodeURIComponent(__STUB_ICON__)}`
