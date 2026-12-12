// Stands in for @fkn/lib in tests/read-page.spec.ts's build, for src/tracking/site-sessions.ts and src/utils/fkn-backend.ts
// alone: the FKN extension is there while the page's `specExtension` is true, and its fetch with the browser's own
// cookies answers as tapas.io's page on the session does (./read-page-tapas.ts). Everything else is the lib's own.
import { fetch as fknFetch, isExtensionExposed as fknExposed } from '@fkn/lib'

import { sessionFetch } from './read-page-tapas'

export * from '@fkn/lib'

const extension = () => (globalThis as { specExtension?: boolean }).specExtension === true

export const isExtensionExposed = () => extension() || fknExposed()

export const fetch = (input: string | URL, init?: RequestInit & { reason?: string }) =>
  extension() && init?.credentials === 'include' ? sessionFetch(input.toString(), init) : fknFetch(input, init)
