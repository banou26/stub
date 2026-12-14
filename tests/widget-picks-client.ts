// Same urql subscriptions as production. Playwright supplies the catalogue responses.
import { Client, fetchExchange } from 'urql'
export default new Client({
  url: 'https://widget.test/catalogue',
  exchanges: [fetchExchange],
  fetchSubscriptions: true,
  fetchOptions: { credentials: 'omit', referrerPolicy: 'no-referrer' },
})
