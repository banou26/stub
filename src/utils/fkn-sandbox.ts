/**
 * Whether this page runs as a package inside fkn.app, on one of its sandbox hosts, rather than on a website of its
 * own. There FKN names what the page may reach and frame, and asks the viewer for anything else.
 */
export const inFknSandbox = (loc: { hostname?: string } | undefined = globalThis.location): boolean => {
  const hostname = (loc?.hostname ?? '').toLowerCase()
  return hostname === 'sdbx.app' || hostname.endsWith('.sdbx.app')
}
