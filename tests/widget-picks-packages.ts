import type { IncomingConnection, IncomingConnectionInfo } from '@fkn/lib/packages'

// What tests/widget-picks.spec.ts builds the widget's entry with in place of @fkn/lib/packages, so the real entry and
// Social's real `serveWidget` run in the frame: the one connection Social's page would make through FKN, made over
// postMessage with the frame's parent, tests/widget-picks-host.ts, which answers as Social's WidgetPanel does. A
// `watch` listener stays in the frame and hears each `told` the parent sends.

const INFO: IncomingConnectionInfo = {
  from: 'https:social.fkn.app', brokered: true, package: null, protocol: 'social-widget@1', uri: 'npm:@banou/stub', name: '@banou/stub', version: '',
}

let next = 0
const waiting = new Map<number, (value: unknown) => void>()
const watchers = new Set<(told: unknown) => void>()

const call = <T>(method: 'resize' | 'open' | 'save', ...args: unknown[]) => new Promise<T>((resolve) => {
  const id = ++next
  waiting.set(id, resolve as (value: unknown) => void)
  parent.postMessage({ kind: 'call', id, method, args }, '*')
})

addEventListener('message', ({ data, source }) => {
  if (source !== parent || typeof data !== 'object' || data === null) return
  if (data.kind === 'answer') {
    waiting.get(data.id)?.(data.value)
    waiting.delete(data.id)
  }
  if (data.kind === 'told') for (const watcher of watchers) watcher(data.told)
})

const remote = {
  watch: async (listener: (told: unknown) => void) => {
    watchers.add(listener)
    parent.postMessage({ kind: 'watch' }, '*')
  },
  resize: (height: number) => call<number>('resize', height),
  open: (url: string) => call<boolean>('open', url),
  save: (data: unknown) => call<boolean>('save', data),
}

export const onConnect = <T, P>(createPayload: (info: IncomingConnectionInfo, connection: { closed: Promise<void> }) => P | Promise<P>, handler?: (connection: IncomingConnection<T> & { payload: P }) => void) => {
  const closed = new Promise<void>(() => {})
  void Promise.resolve(createPayload(INFO, { closed })).then(payload => handler?.({ ...INFO, remote, closed, payload } as unknown as IncomingConnection<T> & { payload: P }))
  return { unsubscribe: () => {} }
}

const absent = () => { throw new Error('not in the widget\'s frame') }
export const connect = absent
export const install = absent
