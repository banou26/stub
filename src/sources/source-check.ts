import type { SourceCheck } from '../plugin-api'

import { isExtensionExposed } from '@fkn/lib'

/** Older sources always search in the cloud, even with an extension on the watch page. */
export const sourceCheckBackend = ({ backend }: SourceCheck) =>
  backend === 'extension' && !isExtensionExposed() ? 'cloud' : backend
