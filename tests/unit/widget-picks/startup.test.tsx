import '../components/dom'

import type { Widget, WidgetContext } from '@banou/social'

import { act } from 'preact/test-utils'
import { expect, test, vi } from 'vite-plus/test'
import { never } from 'wonka'

const boot = vi.hoisted(() => ({
  order: [] as string[],
  register: vi.fn<(start: (widget: Widget) => () => void) => void>(),
  wait: Promise.withResolvers<void>(),
  query: vi.fn(() => never),
}))

vi.mock('@banou/social', () => ({
  serveWidget: (start: (widget: Widget) => () => void) => {
    boot.order.push('register')
    boot.register(start)
  },
}))
vi.mock('../../../src/urql', async () => {
  boot.order.push('catalogue')
  await boot.wait.promise
  return { default: { executeSubscription: boot.query } }
})
vi.mock('lucide-react', () => ({ ChevronDown: () => null, ChevronRight: () => null, ChevronUp: () => null, X: () => null }))

test('a slow worker cannot hold up Social and only the latest shelf connects after a retry', async () => {
  vi.stubGlobal('addEventListener', vi.fn())
  vi.stubGlobal('removeEventListener', vi.fn())
  vi.stubGlobal('innerWidth', 650)
  let stop: (() => void) | undefined
  const entry = import('../../../src/widget-picks')
  try {
    await vi.waitFor(() => expect(boot.order[0]).toBe('register'), { timeout: 10_000 })
    await entry
    let tell!: (context: WidgetContext & { editing?: boolean }) => void
    const theme: WidgetContext['theme'] = {
      name: 'steel', mode: 'dark', accent: 'theme',
      colors: { bg: '#111111', panel: '#222222', raised: '#333333', text: '#ffffff', muted: '#eeeeee', line: '#777777', accent: '#ffaaff', control: '#777d87', accentText: '#111111' },
    }
    const shelf = { name: 'Shelf', theme, posts: [] }
    const show = (id: number) => act(() => tell({ ...shelf, editing: false, data: { v: 2, picks: [`ag:(example:${id})`] } }))
    vi.useFakeTimers()
    const start = () => boot.register.mock.calls[0]![0]({
      watch: async fn => { tell = fn }, resize: async h => h, save: async () => false, open: async () => false, closed: new Promise(() => {}),
    })
    stop = start()
    act(() => tell({ ...shelf, data: null, editing: true }))
    const field = document.querySelector<HTMLInputElement>('input[type=search]')!
    expect(field).toBeTruthy()
    expect(document.body.textContent).not.toContain('Loading...')
    act(() => {
      field.value = 'Galaxy'
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => { vi.advanceTimersByTime(400) })
    expect(document.body.textContent).toContain('Searching...')
    act(() => { vi.advanceTimersByTime(30_000) })
    act(() => document.querySelector<HTMLButtonElement>('[data-retry]')!.click())
    expect(document.querySelector('input')).toBe(field)
    expect(field.value).toBe('Galaxy')
    act(() => stop?.())
    expect(document.querySelector('input')).toBeNull()

    stop = start()
    show(1)
    expect(document.querySelector('[data-pick]')?.textContent).toContain('Loading...')
    show(2)
    expect(boot.query).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(30_000) })
    const retry = document.querySelector<HTMLButtonElement>('[data-retry]')
    expect(retry?.textContent).toBe('Retry')
    await act(async () => {
      retry!.click()
      boot.wait.resolve()
      await vi.dynamicImportSettled()
    })
    expect(document.querySelector('[data-retry]')).toBeNull()
    expect(document.querySelector('[data-pick] a')?.getAttribute('href')).toBe('https://stub.fkn.app/title/ag:(example:2)')
    expect(boot.query).toHaveBeenCalledWith(expect.objectContaining({ variables: expect.objectContaining({ input: { uri: 'ag:(example:2)' } }) }), undefined)
    act(() => stop?.())
    stop = undefined
    show(3)
    expect(document.querySelector('[data-pick]')).toBeNull()

    vi.doMock('../../../src/urql', () => { throw new Error('Module failed') })
    stop = start()
    show(4)
    await act(async () => { await vi.dynamicImportSettled() })
    expect(document.querySelector('[role=alert]')?.textContent?.trim()).toBe('Search did not answer.')
    expect(document.querySelector('[data-retry]')).toBeNull()
  } finally {
    vi.doUnmock('../../../src/urql')
    boot.wait.resolve()
    act(() => stop?.())
    vi.useRealTimers()
    vi.unstubAllGlobals()
    await entry
  }
})
