import { widgetWords } from '../src/widget-picks/messages'

export const widgetCatalogues = {
  name: 'stub-widget-words',
  enforce: 'pre' as const,
  transform: {
    filter: { id: /\/src\/locales\/[\w-]+\.json\?widget$/ },
    handler: (code: string) => ({ code: `export default ${JSON.stringify(widgetWords(JSON.parse(code) as Record<string, unknown>))}`, map: null }),
  },
}
