import type { Access, SetupView, Social } from '@banou/social'

// Social's live package already reports these states. The 0.1.4 client passes
// them through and opens the same popup, but predates the typed shortcut.
type DiscordState = 'connected' | 'paused' | 'expired' | 'disconnected'
type DiscordAccess = Access & { integrations?: { discord?: DiscordState } }
type DiscordClient = Pick<Social, 'setup'> & { reconnect?: (platform: 'discord') => Promise<Access> }

/** No information about another account or an unknown provider state is shown. */
export const discordState = (access: DiscordAccess): DiscordState | undefined => {
  if (!access.ready || !access.activity) return
  const state = access.integrations?.discord
  if (state === 'connected' || state === 'paused' || state === 'expired' || state === 'disconnected') return state
}

/** Run directly in the button click. Only Social handles the Discord sign-in. */
export const openDiscord = (client: DiscordClient, state: DiscordState) => {
  if (state === 'connected' || state === 'paused') return client.setup('integrations')
  if (client.reconnect) return client.reconnect('discord')
  return client.setup('integrations/discord' as SetupView)
}
