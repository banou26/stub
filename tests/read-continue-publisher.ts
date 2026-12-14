// Stand-in for the frame transport, scoped to the reader in read-continue.spec.ts.
// The publisher lists chapters 1, 2 and 51. The missing third must never open 51.
export const attachFrame = async ({ iframe, domains }: { iframe: HTMLIFrameElement, domains: string[] }) => {
  if (!localStorage.getItem('spec.publisher')) throw new Error('Permission declined')
  const host = 'https://mangaplus.shueisha.co.jp'
  const frame = iframe.dataset
  let page = Number(localStorage.getItem('spec.firstPage') ?? 1)
  return {
    goto: async (url: string) => {
      if (!domains.includes(new URL(url).host)) throw new Error('Unexpected publisher')
      if (url === host + '/titles/100037') frame.titleId = '100037'
      else if (url.startsWith(host + '/viewer/') && frame.titleId) frame.viewer = url
      else throw new Error('Unlisted edition')
    },
    evaluate: async (_fn: unknown, request: string | { page?: number }) => {
      if (typeof request === 'string' && request === frame.titleId) return [
        { id: '1051', number: 51 }, { id: '1002', number: 2 }, { id: '1001', number: 1 },
      ]
      if (typeof request === 'string' || !frame.viewer) throw new Error('Missing viewer')
      if (frame.reset) {
        page = Number(frame.reset)
        delete frame.reset
      } else {
        page = Number(frame.moved ?? request.page ?? page)
      }
      frame.position = String(page)
      return { chapter: frame.viewer.split('/').at(-1), current: page, total: 59, interacted: Boolean(frame.moved) }
    },
  }
}
