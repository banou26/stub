import type { Access, IntegrationState, Social } from '@banou/social'

/** No information about another account or an unknown provider state is shown. */
export const discordState = (access: Access): IntegrationState | undefined => {
  if (!access.ready || !access.activity) return
  const state = access.integrations?.discord
  if (state === 'connected' || state === 'paused' || state === 'expired' || state === 'disconnected') return state
}

/** Run directly in the button click. Only Social handles the Discord sign-in. */
export const openDiscord = (client: Pick<Social, 'setup' | 'reconnect'>, state: IntegrationState) => {
  if (state === 'connected' || state === 'paused') return client.setup('integrations')
  return client.reconnect('discord')
}
