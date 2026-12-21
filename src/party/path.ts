import type { PartyState } from './store'

import { withoutPluginUris } from '../utils/plugin-links'

/** Guests supply their own plugins. In an automatic party the host shares only the current video path. */
export const partyPath = (state: PartyState, pathname: string, search: string) =>
  state.status === 'active' && state.automatic
    ? pathname
    : withoutPluginUris(search ? `${pathname}?${search.replace(/^\?/, '')}` : pathname)
