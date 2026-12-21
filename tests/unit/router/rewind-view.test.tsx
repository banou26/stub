import { mount, unmount, withIntl } from '../components/dom'

import type { RewindRecord, RewindYear } from '../../../src/tracking/rewind'

import { afterEach, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'

vi.mock('lucide-react', () => ({
  BookMarked: () => null, BookOpen: () => null, ChevronRight: () => null, Film: () => null, History: () => null,
  LockKeyhole: () => null, Rewind: () => null, RotateCw: () => null, SquarePlay: () => null, X: () => null,
}))

const { RewindView } = await import('../../../src/router/rewind/view')
const at = (month: number, day = 3) => new Date(2024, month - 1, day, 14).getTime()
const log = (kind: RewindRecord['kind'], month: number, entry = 'Frieren'): RewindRecord =>
  ({ at: at(month), entry, title: entry, kind, uri: entry === 'Frieren' ? 'ag:(anilist:154587)' : undefined, number: 8 })
const display = (records: RewindRecord[], options: Partial<RewindYear> = {}) => {
  vi.stubGlobal('location', { pathname: '/rewind' })
  vi.stubGlobal('addEventListener', vi.fn())
  vi.stubGlobal('removeEventListener', vi.fn())
  const onYear = vi.fn()
  const data = { years: [2025, 2024], year: 2024, records, ...options }
  const root = mount(withIntl(<RewindView data={data} onYear={onYear}/>))
  const press = (label: string) => {
    const button = [...root.querySelectorAll('button')].find(item => (item.getAttribute('aria-label') ?? item.textContent)?.includes(label))
    expect(button, label).toBeTruthy()
    act(() => { button!.click() })
  }
  return { root, press, onYear }
}
afterEach(() => {
  while (document.body.firstElementChild) unmount(document.body.firstElementChild as HTMLElement)
  vi.unstubAllGlobals()
})

test('unknown months, a known zero and a peak remain distinct, and a month filters the titles', () => {
  const { root, press } = display([
    log('episode', 6), log('episode', 10, 'Cowboy Bebop'), log('episode', 10, 'Cowboy Bebop'),
    log('chapter', 11, 'Witch Hat Atelier'), log('reread', 11, 'Yotsuba'),
  ], { firstAt: at(5) })
  expect(root.textContent).toContain('First record May 3')
  expect(root.querySelector('[aria-label="April · Before first record"]')?.hasAttribute('disabled')).toBe(true)
  expect(root.querySelector('[aria-label="May · 0 episodes"]')).toBeTruthy()
  expect(root.textContent).toContain('Peak')
  press('October · 2 episodes')
  expect(root.querySelector('[aria-label="October · 2 episodes"]')?.getAttribute('aria-pressed')).toBe('true')
  expect(root.textContent).toContain('Cowboy Bebop')
  expect(root.querySelector('.titles span.cover')?.textContent).toBe('C')
  expect(root.querySelector('img')).toBeNull()
  expect(root.textContent).not.toContain('Frieren')
  press('All months')
  expect(root.textContent).toContain('Frieren')
  press('Chapters')
  expect(root.textContent).toContain('Witch Hat Atelier')
  press('Rereads')
  expect(root.textContent).toContain('Yotsuba')
})

test('episode and film repeats stay separate, with a dated record and a normal title link', () => {
  const { root, press } = display([
    { ...log('rewatch', 3), unit: 'episode' }, { ...log('rewatch', 4, 'Your Name'), unit: 'film' },
  ])
  const dialog = document.createElement('dialog')
  const proto = Object.getPrototypeOf(dialog)
  Object.assign(proto, { showModal(this: HTMLElement) { this.setAttribute('open', '') }, close(this: HTMLElement) { this.removeAttribute('open') } })
  try {
    expect(root.textContent).not.toContain('Peak')
    expect(root.textContent).toContain('Movie')
    press('Frieren')
    expect(root.querySelector('dialog[open]')?.textContent).toContain('Episode 8')
    expect(root.querySelector('dialog time')?.getAttribute('datetime')).toBe(new Date(at(3)).toISOString())
    expect(root.querySelector('dialog a')?.getAttribute('href')).toMatch(/^\/title\/ag:\(anilist:154587\)/)
    press('Close')
    expect(root.querySelector('dialog')).toBeNull()
  } finally {
    delete proto.showModal
    delete proto.close
  }
})

test('a saved endpoint alone goes straight to dated updates, with no completion totals', () => {
  const { root } = display([{ ...log('update', 11), unit: 'chapter', imported: true, title: undefined, uri: undefined }])
  expect(root.textContent).toContain('Unknown title')
  expect(root.textContent).toContain('Imported')
  expect(root.textContent).toContain('Chapter 8')
  expect(root.querySelectorAll('time')).toHaveLength(1)
  expect(root.querySelector('a, [aria-pressed]')).toBeNull()
})

test('titles shared by different entries keep one cover, and progress updates have their own filter', () => {
  const { root, press } = display([
    log('episode', 6), { ...log('episode', 7), entry: 'restored' }, log('update', 7, 'Another title'),
  ])
  expect(root.querySelectorAll('.titles button')).toHaveLength(1)
  expect(root.querySelector('.titles')?.textContent).toContain('2 episodes')
  press('Progress updates')
  expect(root.querySelector('.titles')?.textContent).toContain('Another title')
  expect(root.querySelector('.titles')?.textContent).not.toContain('Frieren')
})

test('an empty year offers another year without drawing empty charts', () => {
  const { root, press, onYear } = display([])
  expect(root.textContent).toContain('No saved activity for 2024')
  expect(root.querySelector('[aria-pressed]')).toBeNull()
  press('View 2025')
  expect(onYear).toHaveBeenCalledWith(2025)
})
