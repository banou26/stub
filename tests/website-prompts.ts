import type { CloudPermissionRequest } from '@fkn/lib/cloud'

// Only the first permission card. The other FKN calls keep each journey's own transport.
export const websitePrompts = {
  name: 'spec-first-permissions',
  enforce: 'pre' as const,
  resolveId: (source: string, importer?: string) => source === '@fkn/lib' && importer?.endsWith('/tracking/permission-batch.ts')
    ? import.meta.filename : undefined,
}

const request = async (rows: CloudPermissionRequest[]) => {
  const { specWebsiteCard } = window as Window & {
    specWebsiteCard?: (reasons: string[]) => Promise<boolean>
  }
  const allow = await specWebsiteCard?.(rows.map(row => row.reason ?? '')) ?? true
  return rows.map(row => ({ ...row, allow }))
}

export const permissions = { request }
export const cloud = { permissions }
