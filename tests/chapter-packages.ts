import type { StubSource } from '../src/plugin-sdk'

/** Stand in for the fresh mounted package. The catalogue still communicates through the real worker port. */
export const packages = {
  mount: async (plugin: string, { iframe, protocol }: { iframe: HTMLIFrameElement, protocol: string }) => {
    if (protocol !== 'stub-source@1' || plugin !== 'npm:@spec/reader') throw new Error('Unexpected package')
    const closed = Promise.withResolvers<void>()
    const read: StubSource['read'] = async ({ bookUri, uri, languages }) => {
      if (!bookUri.includes('anilist:900180') || !languages.language.startsWith('en')) return false
      iframe.srcdoc = `<!doctype html><p>${uri}</p>`
      return true
    }
    const remote = { sources: [{ origin: 'other', read: async () => false }, { origin: 'specbooks', read }] }
    return { remote, closed: closed.promise, unmount: () => { closed.resolve() } }
  },
}
