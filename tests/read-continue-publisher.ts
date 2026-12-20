// Stand-in for the frame transport, scoped to the reader in read-continue.spec.ts.
// The publisher lists chapters 1, 2 and 51. The missing third must never open 51.
export const isExtensionExposed = () => false
export const attachFrame = async ({ iframe, domains }: { iframe: HTMLIFrameElement, domains: string[] }) => {
  if (!localStorage.getItem('spec.publisher')) throw new Error('Permission declined')
  const host = 'https://mangaplus.shueisha.co.jp'
  const frame = iframe.dataset
  let page = Number(localStorage.getItem('spec.firstPage') ?? 1)
  const doc = iframe.contentDocument!
  return {
    goto: async (url: string) => {
      if (!domains.includes(new URL(url).host)) throw new Error('Unexpected publisher')
      if (url === host + '/titles/100037') frame.titleId = '100037'
      else if (url.startsWith(host + '/viewer/') && frame.titleId) {
        frame.viewer = url
        doc.body.innerHTML = '<div class="Viewer-module_viewerContainer_test"><div class="zao-surface">Page</div></div><p class="Viewer-module_pageNumber_test">1 / 59</p>'
          + '<button class="Viewer-module_leaveBtn_test">Leave</button><button>Privacy</button>'
      }
      else if (url.startsWith('https://www.omoi.com/series/bird/read/')) {
        frame.viewer = url
        doc.body.textContent = url.includes('/abc78700') ? 'Sign in with Premium' : 'Chapter one'
      }
      else if (url.startsWith('https://shonenjumpplus.com/episode/')) {
        frame.viewer = url
        doc.body.id = 'page-viewer'
        doc.body.innerHTML = '<header class="header js-header">Search</header><div class="viewer js-viewer"><canvas></canvas>'
          + '<button class="js-slide-forward">Turn page</button></div><div class="viewer-controller">Controls</div>'
          + '<div class="viewer-controller trial">Unlock</div><section class="js-login-modal-container">Sign in</section>'
      }
      else throw new Error('Unlisted edition')
    },
    on: (_: string, callback: () => void, { signal }: { signal: AbortSignal }) => {
      iframe.addEventListener('spec-document', callback, { signal })
    },
    addStyleTag: async ({ content }: { content: string }) => {
      if (localStorage.getItem('spec.noStyle')) throw new Error('Style declined')
      doc.head.appendChild(doc.createElement('style')).textContent = content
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
