import type { ExtractorDefinition } from '../worker/extractor'

import * as modules from './index'

/** A module of `./index.ts`: one source, or several under a `sources` export, as the shared reader's eleven sites. */
type SourceModule = ExtractorDefinition | { sources: readonly ExtractorDefinition[] }

/** The sources these modules ship, in their order, a module's `sources` each in its own place. */
export const sourcesOf = (of: Record<string, SourceModule>): ExtractorDefinition[] =>
  Object.values(of).flatMap(module => 'sources' in module ? module.sources : [module])

/** Every source stub runs, flattened once: the worker builds its extractors from it, and every list of origins reads it. */
export const sourceList = sourcesOf(modules)
