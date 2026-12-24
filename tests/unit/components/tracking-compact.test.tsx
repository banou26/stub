// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { button, mount, unmount, withIntl } from './dom'

import { afterEach, describe, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'
import { useState } from 'preact/hooks'

import type { WindowSignIn } from '../../../src/sources/login-window'
import type { CompactPrefs } from '../../../src/tracking/compact-prefs'
import type { CompactAnswer, CompactTracking, Fields, TrackerOutcome } from '../../../src/tracking/compact'
import { simklCapabilities } from '../../../src/sources/simkl/capabilities'

// lucide-react is CommonJS and requires react under node; no behaviour here
vi.mock('lucide-react', () => Object.fromEntries(
  ['Check', 'ChevronsLeftRight', 'ChevronsRightLeft', 'Frown', 'LoaderCircle', 'Meh', 'Minus', 'Plus', 'Smile', 'Star']
    .map(name => [name, name === 'LoaderCircle' ? (props: Record<string, unknown>) => <svg data-icon="LoaderCircle" {...props}/> : () => null]),
))

const { default: TrackingCompact } = await import('../../../src/components/tracking-compact')
const { createCompactPrefs } = await import('../../../src/tracking/compact-prefs')

const anilist: CompactAnswer = {
  state: 'LISTED',
  candidates: [],
  tracker: { id: 'anilist', name: 'AniList', canWrite: true, account: 'banou', scoreScale: 'POINT_10' },
  entry: { status: 'PAUSED', progress: 13, score: 60, episodeCount: 14 },
}
const stub: CompactAnswer = {
  state: 'NOT_LISTED',
  candidates: [],
  tracker: { id: 'stub', name: 'Stub', canWrite: true, scoreScale: 'POINT_100' },
  entry: null,
}
const mal: CompactAnswer = {
  state: 'SIGNED_OUT',
  candidates: [],
  tracker: { id: 'mal', name: 'MyAnimeList', canWrite: true, scoreScale: 'POINT_10' },
  entry: null,
}
const tracking: CompactTracking = {
  summary: { status: 'WATCHING', progress: 13, score: 80, episodeCount: 14 },
  disagreements: [],
  answers: [anilist, mal, stub],
}
const nothing: CompactTracking = { summary: null, disagreements: [], answers: [{ ...anilist, state: 'NOT_LISTED', entry: null }, stub] }

const memory = () => {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
}

const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.useRealTimers()
  delete (document as { activeElement?: Element }).activeElement
})

// linkedom tracks no focus, so this says which element a browser would report as focused
const focusOn = (element: Element) => {
  Object.defineProperty(document, 'activeElement', { configurable: true, get: () => element })
}

type Props = Partial<Parameters<typeof TrackingCompact>[0]>

// the chips are what most tests here drive, so the row starts with its trackers expanded unless a test passes a store
const expandedStore = () => {
  const store = createCompactPrefs(memory())
  store.write({ targets: {}, expanded: true })
  return store
}

const render = (props: Props = {}, store = expandedStore()) => {
  const onSaveFields = vi.fn(async (targets: string[], _entry: Fields) => targets.map(tracker => ({ tracker, outcome: 'SAVED' })))
  const onRemove = vi.fn(async (targets: string[]) => targets.map(tracker => ({ tracker, outcome: 'SAVED' })))
  let answer: (next: CompactTracking) => void = () => {}
  const Harness = () => {
    const [prefs, setPrefs] = useState(store.read)
    const [live, setLive] = useState(props.tracking ?? tracking)
    answer = setLive
    const onPrefs = (next: CompactPrefs) => { store.write(next); setPrefs(next) }
    return <TrackingCompact episodeCount={14} onSaveFields={onSaveFields} onRemove={onRemove} prefs={prefs} onPrefs={onPrefs} {...props} tracking={live}/>
  }
  const host = mount(withIntl(<Harness/>))
  hosts.push(host)
  // the trackers answering again, as the subscription does after a write
  const setTracking = async (next: CompactTracking) => { await act(async () => { answer(next) }) }
  return { host, onSaveFields, onRemove, store, setTracking }
}

const q = <T extends Element = HTMLElement>(host: HTMLElement, selector: string) => host.querySelector<T & HTMLElement>(selector)!
const named = (host: HTMLElement, name: string) => q(host, `[aria-label="${name}"]`)
const click = async (element: HTMLElement) => { await act(async () => { element.click() }) }
const fire = async (target: EventTarget, type: string, extra: Record<string, unknown> = {}) => {
  await act(async () => { target.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), extra)) })
}
// on the whole row this is the row's menu, and on a card the card's
const pickStatus = async (host: HTMLElement, value: string) => {
  const select = host.querySelector<HTMLSelectElement>('select[name="compact-status"]') ?? q<HTMLSelectElement>(host, 'select')
  // linkedom's select has a getter alone
  Object.defineProperty(select, 'value', { value, configurable: true })
  await fire(select, 'change')
}
const tick = async (input: HTMLInputElement, on: boolean) => {
  Object.assign(input, { checked: on })
  await fire(input, 'change')
}
const settle = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
const wait = async (ms: number) => {
  if (vi.isFakeTimers()) await settle(ms)
  else await act(async () => { await new Promise(resolve => setTimeout(resolve, ms)) })
}
const chip = (host: HTMLElement, id: string) => q(host, `[data-chip="${id}"]`)
const cardOf = (host: HTMLElement, id: string) => host.querySelector<HTMLElement>(`[data-card="${id}"]`)
// linkedom delivers an event to preact's handlers only on the element it is dispatched on, so these
// fire on the chip itself what a browser bubbles up to it
const hover = async (host: HTMLElement, id: string, pointerType = 'mouse') => {
  await fire(chip(host, id), 'pointerenter', { pointerType })
  await fire(chip(host, id), 'mouseenter')
  await wait(150)
  return cardOf(host, id)!
}

describe('the compact tracking row', () => {
  test('lays out the expand button and the chips, then star, status and episodes, with no advanced toggle', () => {
    const { host } = render()
    const order = [...host.querySelectorAll('.expand, .star, select, .progress-field, [data-chip], .advanced')]
      .map(element => element.getAttribute('data-chip') ?? (element.className.split(' ')[0] || element.tagName))
    expect(order).toEqual(['expand', 'anilist', 'mal', 'stub', 'star', 'SELECT', 'progress-field'])
    expect(host.querySelector('[aria-label="Advanced tracking"]')).toBeNull()
  })

  test('three + clicks save once, after a second of quiet, to every checked tracker', async () => {
    vi.useFakeTimers()
    const long: CompactTracking = {
      ...tracking,
      summary: { ...tracking.summary!, episodeCount: 28 },
      answers: [{ ...anilist, entry: { ...anilist.entry!, episodeCount: 28 } }, mal, stub],
    }
    const { host, onSaveFields } = render({ tracking: long })
    for (let index = 0; index < 3; index++) {
      await click(named(host, 'One episode more'))
      await settle(300)
    }
    expect(q<HTMLInputElement>(host, '#compact-progress').value, 'the row shows the viewer its clicks').toBe('16')
    expect(onSaveFields).not.toHaveBeenCalled()
    await settle(1000)
    expect(onSaveFields.mock.calls).toEqual([
      [['anilist'], { progress: 16 }],
      [['stub'], { status: 'WATCHING', progress: 16, score: 80 }],
    ])
  })

  test('a status pick saves at once: the status alone to a listed tracker, the whole row to one that lists nothing', async () => {
    const { host, onSaveFields } = render()
    await pickStatus(host, 'DROPPED')
    expect(onSaveFields.mock.calls).toEqual([
      [['anilist'], { status: 'DROPPED' }],
      [['stub'], { status: 'DROPPED', progress: 13, score: 80 }],
    ])
  })

  test('Remove from list goes to each checked tracker that lists the media, and to no other', async () => {
    const stubListed: CompactAnswer = { ...stub, state: 'LISTED', entry: { status: 'WATCHING', progress: 13, episodeCount: 14 } }
    const { host, onRemove, onSaveFields } = render({ tracking: { ...tracking, answers: [anilist, mal, stubListed, { ...stub, tracker: { ...stub.tracker, id: 'kitsu', name: 'Kitsu' } }] } })
    await tick(q(host, 'input[name="compact-target-stub"]'), false)
    await pickStatus(host, 'REMOVE')
    expect(onRemove.mock.calls).toEqual([[['anilist']]])
    expect(onSaveFields).not.toHaveBeenCalled()
    expect(q(host, '[role="status"]').textContent).toBe('Removed from AniList')
  })

  test('Remove from list is offered only while a checked tracker lists the media', async () => {
    const options = (host: HTMLElement) => [...host.querySelectorAll('select option')].map(option => option.textContent)
    expect(options(render().host)).toContain('Remove from list')
    expect(options(render({ tracking: nothing }).host)).not.toContain('Remove from list')
    const unchecked = render()
    await tick(q(unchecked.host, 'input[name="compact-target-anilist"]'), false)
    expect(options(unchecked.host)).not.toContain('Remove from list')
  })

  test('a removal that fails says so, and Retry sends the removal again', async () => {
    const { host, onRemove } = render()
    onRemove.mockImplementation(async targets => targets.map(tracker => ({ tracker, outcome: 'FAILED', error: 'AniList is down' })))
    await pickStatus(host, 'REMOVE')
    await act(async () => {})
    expect(q(host, '[data-note="anilist"]').textContent).toContain('AniList did not save the removal: AniList is down')
    await click(button(q(host, '[data-note="anilist"]'), 'Retry')!)
    expect(onRemove.mock.calls).toEqual([[['anilist']], [['anilist']]])
  })

  test('Retry on a failed removal sends the + made while it was in flight, never the removal', async () => {
    vi.useFakeTimers()
    let answer: (outcomes: TrackerOutcome[]) => void = () => {}
    const { host, onRemove, onSaveFields } = render()
    onRemove.mockImplementation(() => new Promise(resolve => { answer = resolve }))
    await pickStatus(host, 'REMOVE')
    await click(named(host, 'One episode more'))
    answer([{ tracker: 'anilist', outcome: 'FAILED', error: 'AniList is down' }])
    await settle()
    expect(q(host, '[data-note="anilist"]').textContent).toContain('did not save the removal')
    await click(button(q(host, '[data-note="anilist"]'), 'Retry')!)
    expect(onRemove).toHaveBeenCalledTimes(1)
    expect(onSaveFields.mock.calls.filter(([targets]) => targets[0] === 'anilist')).toEqual([[['anilist'], { progress: 14 }]])
  })

  test('a tracker that could not take a removal and then a status retries the status alone', async () => {
    const paused: CompactAnswer = { ...mal, state: 'PAUSED' }
    const { host, onRemove, onSaveFields, setTracking } = render({ tracking: { ...tracking, answers: [anilist, paused, stub] } })
    await pickStatus(host, 'REMOVE')
    await pickStatus(host, 'WATCHING')
    onRemove.mockClear()
    onSaveFields.mockClear()
    await setTracking({ ...tracking, answers: [anilist, { ...mal, state: 'LISTED', entry: { status: 'PAUSED', progress: 3 } }, stub] })
    await click(button(q(host, '[data-note="mal"]'), 'Retry')!)
    expect(onRemove).not.toHaveBeenCalled()
    expect(onSaveFields.mock.calls).toEqual([[['mal'], { status: 'WATCHING' }]])
  })

  test('a removal kept for a paused tracker is dropped once it answers that it lists nothing', async () => {
    const paused: CompactAnswer = { ...mal, state: 'PAUSED' }
    const { host, onRemove, setTracking } = render({ tracking: { ...tracking, answers: [anilist, paused, stub] } })
    await pickStatus(host, 'REMOVE')
    expect(q(host, '[data-note="mal"]').textContent, 'the control').toContain('MyAnimeList did not save the removal: Paused for a while')
    await setTracking({ ...tracking, answers: [anilist, { ...mal, state: 'NOT_LISTED' }, stub] })
    expect(host.querySelector('[data-note="mal"]')).toBeNull()
    expect(host.querySelector('[data-chip="mal"] [data-badge]')).toBeNull()
    expect(onRemove.mock.calls).toEqual([[['anilist']]])
  })

  test('the star is disabled while nothing is listed', () => {
    const { host } = render({ tracking: nothing })
    expect(q<HTMLButtonElement>(host, '.star').disabled).toBe(true)
    expect(q<HTMLSelectElement>(host, 'select').textContent).toContain('Add to list')
  })

  test('the star opens on the coarsest checked scale, a pick is written at once, no score clears, Escape sends nothing', async () => {
    const { host, onSaveFields } = render()
    expect(named(host, 'Score, 8 out of 10')).toBeTruthy()
    await click(q(host, '.star'))
    expect(q(host, '[role="dialog"]').getAttribute('aria-label')).toBe('Score')
    expect(host.querySelectorAll('[role="dialog"] .grid button').length).toBe(10)
    expect(q(host, '.caption').textContent).toContain('Out of 10')
    await click(named(host, '9 out of 10'))
    expect(onSaveFields.mock.calls).toEqual([[['anilist'], { score: 90 }], [['stub'], { status: 'WATCHING', progress: 13, score: 90 }]])
    expect(host.querySelector('[role="dialog"]')).toBeNull()

    await click(q(host, '.star'))
    await click(button(q(host, '[role="dialog"]'), 'No score')!)
    expect(onSaveFields).toHaveBeenCalledWith(['anilist'], { score: null })

    onSaveFields.mockClear()
    await click(q(host, '.star'))
    await fire(q(host, '[role="dialog"]'), 'keydown', { key: 'Escape' })
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(onSaveFields).not.toHaveBeenCalled()
  })

  test('an unchecked tracker is remembered across a remount and gets no write', async () => {
    const first = render()
    await tick(q(first.host, 'input[name="compact-target-stub"]'), false)
    expect(first.store.read().targets).toEqual({ stub: false })
    unmount(hosts.pop()!)

    const second = render({}, first.store)
    expect(q(second.host, '[data-chip="stub"]').className).toContain('off')
    await pickStatus(second.host, 'DROPPED')
    expect(second.onSaveFields.mock.calls).toEqual([[['anilist'], { status: 'DROPPED' }]])
  })

  test('a signed out tracker offers Log in, opens it inside the click, and says when the window was blocked', async () => {
    let finish: (outcome: WindowSignIn) => void = () => {}
    const signIn = vi.fn(() => new Promise<WindowSignIn>(resolve => { finish = resolve }))
    const { host, onSaveFields } = render({ signIns: { mal: signIn } })
    const login = named(host, 'Log in to MyAnimeList')
    expect(login.textContent).toBe('Log in')
    login.click()
    expect(signIn, 'called synchronously, inside the click').toHaveBeenCalledTimes(1)
    await act(async () => {})
    expect(named(host, 'Log in to MyAnimeList').textContent).toBe('Logging in')
    await hover(host, 'mal')
    const logins = [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Log in to MyAnimeList"]')]
    expect(logins.map(login => [login.textContent, login.disabled]), "the chip's and the card's").toEqual([['Logging in', true], ['Logging in', true]])
    logins[1]!.click()
    expect(signIn, 'one window at a time').toHaveBeenCalledTimes(1)
    await act(async () => {
      finish('blocked')
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    expect(q(host, '[data-note="mal"]').textContent).toContain('blocked the sign-in window')
    await pickStatus(host, 'DROPPED')
    expect(onSaveFields.mock.calls.map(([targets]) => targets[0])).not.toContain('mal')
  })

  test('a failed save marks the chip, and Retry resends its fields; a refusal says why with nothing to retry', async () => {
    const { host, onSaveFields } = render()
    onSaveFields.mockImplementation(async targets => targets.map(tracker => tracker === 'anilist'
      ? { tracker, outcome: 'FAILED', error: 'AniList asked stub to wait a minute' }
      : { tracker, outcome: 'REFUSED', error: 'Stub cannot' }))
    await pickStatus(host, 'DROPPED')
    await act(async () => {})
    expect(q(host, '[data-chip="anilist"] [data-badge="red"]')).toBeTruthy()
    const note = [...host.querySelectorAll('[data-note="anilist"]')].map(element => element.textContent).join()
    expect(note).toContain('AniList did not save the status: AniList asked stub to wait a minute')
    const refused = q(host, '[data-note="stub"]')
    expect(refused.textContent).toContain('Stub cannot')
    expect(button(refused, 'Retry')).toBeUndefined()

    onSaveFields.mockClear()
    await click(button(q(host, '[data-note="anilist"]'), 'Retry')!)
    expect(onSaveFields.mock.calls).toEqual([[['anilist'], { status: 'DROPPED' }]])
  })

  test('a chip is busy while its save is pending, and not once it settles', async () => {
    let finish: () => void = () => {}
    const { host, onSaveFields } = render()
    onSaveFields.mockImplementation(targets => new Promise(resolve => { finish = () => resolve(targets.map(tracker => ({ tracker, outcome: 'SAVED' }))) }))
    await tick(q(host, 'input[name="compact-target-stub"]'), false)
    await pickStatus(host, 'DROPPED')
    expect(q(host, '[data-chip="anilist"]').getAttribute('aria-busy')).toBe('true')
    await act(async () => {
      finish()
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    expect(q(host, '[data-chip="anilist"]').hasAttribute('aria-busy')).toBe(false)
  })

  test('suggests Mark completed at the total and Set 14 / 14 when completed below it, and Completed alone sends no progress', async () => {
    const atTotal = render({ tracking: { ...tracking, summary: { ...tracking.summary!, progress: 14 } } })
    await click(button(atTotal.host, 'Mark completed')!)
    expect(atTotal.onSaveFields).toHaveBeenCalledWith(['anilist'], { status: 'COMPLETED' })

    const below = render({ tracking: { ...tracking, summary: { ...tracking.summary!, status: 'COMPLETED' } } })
    expect(button(below.host, 'Set 14 / 14')).toBeTruthy()
    await click(button(below.host, 'Set 14 / 14')!)
    expect(below.onSaveFields).toHaveBeenCalledWith(['anilist'], { progress: 14 })

    const picked = render()
    await pickStatus(picked.host, 'COMPLETED')
    expect(picked.onSaveFields).toHaveBeenCalledWith(['anilist'], { status: 'COMPLETED' })
  })

  test('offers Sync all when any checked tracker is out of sync, sends patches at once, and hides once synced', async () => {
    const stubListed: CompactAnswer = { ...stub, state: 'LISTED', entry: { status: 'WATCHING', progress: 13, score: 80, episodeCount: 14 } }
    const { host, onSaveFields, setTracking } = render({
      tracking: {
        summary: { status: 'WATCHING', progress: 13, score: 80, episodeCount: 14 },
        disagreements: ['STATUS', 'SCORE'],
        answers: [anilist, mal, stub],
      },
    })
    const syncButton = button(host, 'Sync all')
    expect(syncButton).toBeTruthy()
    await click(syncButton!)
    expect(onSaveFields.mock.calls).toEqual([
      [['anilist'], { status: 'WATCHING', score: 80 }],
      [['stub'], { status: 'WATCHING', progress: 13, score: 80 }],
    ])

    await setTracking({
      summary: { status: 'WATCHING', progress: 13, score: 80, episodeCount: 14 },
      disagreements: [],
      answers: [{ ...anilist, entry: { status: 'WATCHING', progress: 13, score: 80, episodeCount: 14 } }, mal, stubListed],
    })
    expect(button(host, 'Sync all')).toBeFalsy()
    await click(q(host, '.more'))
    expect(button(host, 'Sync all'), 'does not flash during an optimistic +1 save').toBeFalsy()
    expect(button(render({ tracking: nothing }).host, 'Sync all')).toBeFalsy()
    expect(button(render({ tracking: { summary: { status: 'WATCHING', progress: 14, episodeCount: 14 }, disagreements: [], answers: [anilist] } }).host, 'Sync all'), 'hidden when only one tracker answers').toBeFalsy()
  })

  test('names every control for a screen reader', () => {
    const { host } = render()
    expect(q(host, 'input[name="compact-target-anilist"]').getAttribute('aria-label')).toBe('Save to AniList')
    expect(named(host, 'Score, 8 out of 10').tagName).toBe('BUTTON')
    expect(named(host, 'One episode more').tagName).toBe('BUTTON')
    expect(q(host, 'label[for="compact-progress"]').textContent).toBe('Episodes')
  })

  test('with no checked tracker that can write, every editing control is disabled', async () => {
    const { host } = render()
    await tick(q(host, 'input[name="compact-target-anilist"]'), false)
    await tick(q(host, 'input[name="compact-target-stub"]'), false)
    for (const selector of ['.star', 'select', '#compact-progress', '.more']) {
      expect(q<HTMLButtonElement>(host, selector).disabled, selector).toBe(true)
    }
  })

  test('marks a field the trackers hold differently, naming each value and nothing else', () => {
    const stubListed: CompactAnswer = { ...stub, state: 'LISTED', entry: { status: 'WATCHING', progress: 11, episodeCount: 14 } }
    const { host } = render({ tracking: { ...tracking, disagreements: ['PROGRESS'], answers: [anilist, mal, stubListed] } })
    const marker = q(host, '.progress-field [data-differs="PROGRESS"]')
    expect(marker.title).toBe('AniList 13, Stub 11')
    expect(host.querySelector('[data-differs="STATUS"]')).toBeNull()
  })

  test("unchecking a chip drops the row's waiting change for it, never what its own card holds", async () => {
    vi.useFakeTimers()
    const row = render()
    await click(q(q(row.host, '.row > .edit'), '.more'))
    await tick(q(row.host, 'input[name="compact-target-anilist"]'), false)
    await settle(1000)
    expect(row.onSaveFields.mock.calls.map(([targets]) => targets[0])).toEqual(['stub'])

    const card = render()
    await click(q(await hover(card.host, 'stub'), '.more'))
    await tick(q(card.host, 'input[name="compact-target-stub"]'), false)
    await settle(1000)
    expect(card.onSaveFields.mock.calls).toEqual([[['stub'], { status: 'WATCHING', progress: 1 }]])

    // the card's 14 and the row's 11 wait as one write to AniList
    const both = render({ tracking: { ...tracking, summary: { ...tracking.summary!, progress: 10 }, disagreements: ['PROGRESS'] } })
    await click(q(await hover(both.host, 'anilist'), '.more'))
    await click(q(q(both.host, '.row > .edit'), '.more'))
    await tick(q(both.host, 'input[name="compact-target-anilist"]'), false)
    await settle(1000)
    expect(both.onSaveFields.mock.calls.filter(([targets]) => targets[0] === 'anilist')).toEqual([[['anilist'], { progress: 14 }]])

    // a card's removal already sent is not sent again
    const removed = render()
    await pickStatus(await hover(removed.host, 'anilist'), 'REMOVE')
    await click(q(q(removed.host, '.row > .edit'), '.more'))
    await tick(q(removed.host, 'input[name="compact-target-anilist"]'), false)
    await settle(1000)
    expect(removed.onRemove.mock.calls).toEqual([[['anilist']]])
    expect(removed.onSaveFields.mock.calls.map(([targets]) => targets[0])).toEqual(['stub'])
  })

  test("unchecking a chip keeps a removal its card made while that tracker's save was in flight", async () => {
    vi.useFakeTimers()
    const { host, onSaveFields, onRemove } = render()
    let land = () => {}
    onSaveFields.mockImplementation(async (targets: string[]) => {
      if (targets[0] === 'anilist') await new Promise<void>(resolve => { land = resolve })
      return targets.map(tracker => ({ tracker, outcome: 'SAVED' }))
    })
    await click(q(await hover(host, 'anilist'), '.more'))
    await settle(1000)
    await pickStatus(cardOf(host, 'anilist')!, 'REMOVE')
    await tick(q(host, 'input[name="compact-target-anilist"]'), false)
    await act(async () => { land() })
    await settle(3000)
    expect(onSaveFields.mock.calls).toEqual([[['anilist'], { progress: 14 }]])
    expect(onRemove.mock.calls).toEqual([[['anilist']]])
  })

  test('a tracker that counts other episodes gets no progress from the row, which says so, and its card takes it', async () => {
    vi.useFakeTimers()
    const { host, onSaveFields } = render({ tracking: { ...tracking, answers: [{ ...anilist, entry: { ...anilist.entry!, episodeCount: 28 } }, mal, stub] } })
    await click(q(q(host, '.row > .edit'), '.more'))
    await settle(1000)
    expect(onSaveFields.mock.calls.map(([targets]) => targets[0])).toEqual(['stub'])
    expect(q(host, '[data-note="anilist"]').textContent).toBe('AniList: set progress on its card')
    expect(host.querySelector('[data-note="stub"]'), 'the control: stub counts what the row counts').toBeNull()

    onSaveFields.mockClear()
    const card = await hover(host, 'anilist')
    expect(card.textContent).not.toMatch(/advanced|sync/i)
    expect(q(card, '.of').textContent, 'counted on its own episodes').toBe('/ 28')
    await click(q(card, '.more'))
    await settle(1000)
    expect(onSaveFields.mock.calls).toEqual([[['anilist'], { progress: 14 }]])
  })
})

describe('a tracker with no id for the media', () => {
  // AniList and MyAnimeList key an entry on their own id, which no live-action title has
  test('has no chip, while one that is signed out still offers Log in', () => {
    const { host } = render({ tracking: { ...tracking, answers: [{ ...anilist, state: 'NO_ID', entry: null }, mal, stub] } })
    expect(host.querySelector('[data-chip="anilist"]')).toBeNull()
    expect(chip(host, 'mal').classList.contains('login')).toBe(true)
    expect(chip(host, 'stub')).toBeTruthy()
  })

  test('a media no tracker has an id for has no row', () => {
    const { host } = render({ tracking: { summary: null, disagreements: [], answers: [{ ...anilist, state: 'NO_ID', entry: null }, { ...stub, state: 'NO_ID' }] } })
    expect(host.querySelector('.tracking-compact')).toBeNull()
  })
})

describe('Simkl', () => {
  const simkl = (film: boolean, show = false, entry?: CompactAnswer['entry']): CompactAnswer => ({
    state: entry ? 'LISTED' : 'NOT_LISTED',
    candidates: [],
    tracker: { id: 'simkl', name: 'Simkl', canWrite: true, scoreScale: 'POINT_10', ...simklCapabilities(film, show) },
    entry,
  })

  test('an unlisted movie offers its three statuses and Watched, with scoring held for a status', async () => {
    const { host, onSaveFields } = render({
      movie: true, episodeCount: 1, tracking: { summary: null, disagreements: [], answers: [simkl(true)] },
    })
    const card = await hover(host, 'simkl')
    for (const controls of [q(host, '.row > .edit'), card]) {
      expect([...controls.querySelectorAll('select option')].map(option => option.textContent))
        .toEqual(['Add to list', 'Plan to watch', 'Completed', 'Dropped'])
      expect(q<HTMLButtonElement>(controls, '.star').disabled).toBe(true)
    }
    await click(q(card, 'button.watched'))
    expect(onSaveFields.mock.calls).toEqual([[['simkl'], { status: 'COMPLETED', progress: 1 }]])
  })

  test('two quick episode raises create one anime entry with the final count', async () => {
    vi.useFakeTimers()
    const { host, onSaveFields } = render({ tracking: { summary: null, disagreements: [], answers: [simkl(false)] } })
    const card = await hover(host, 'simkl')
    await click(named(card, 'One episode more'))
    await settle(300)
    await click(named(card, 'One episode more'))
    await settle(1000)
    expect(onSaveFields.mock.calls).toEqual([[['simkl'], { progress: 2, status: 'WATCHING' }]])
  })

  test('a whole-show count stays visible but read only, with the status still editable', async () => {
    const entry = { status: 'WATCHING', progress: 3, episodeCount: 14 }
    const { host, onSaveFields } = render({ tracking: { summary: entry, disagreements: [], answers: [simkl(false, true, entry)] } })
    const card = await hover(host, 'simkl')
    for (const controls of [q(host, '.row > .edit'), card]) {
      const count = q<HTMLInputElement>(controls, 'input[type="number"]')
      expect(count.value).toBe('3')
      expect(count.disabled).toBe(true)
      expect(q<HTMLButtonElement>(controls, '.more').disabled).toBe(true)
      expect(q<HTMLButtonElement>(controls, '.star').disabled).toBe(false)
    }
    await pickStatus(card, 'PAUSED')
    expect(onSaveFields.mock.calls).toEqual([[['simkl'], { status: 'PAUSED' }]])
  })
})

describe('Crunchyroll, which keeps the episodes watched, 5 stars and Plan to watch as its Watchlist', () => {
  const cr = (state: string, entry: CompactAnswer['entry'] = null, extra: Partial<CompactAnswer> = {}): CompactAnswer => ({
    state,
    candidates: [],
    tracker: { id: 'cr', name: 'Crunchyroll', canWrite: state === 'LISTED' || state === 'NOT_LISTED', statuses: ['PLANNING'], scoreScale: 'POINT_5', canClearScore: false },
    entry,
    ...extra,
  })
  const crWrites = (onSaveFields: ReturnType<typeof render>['onSaveFields']) =>
    onSaveFields.mock.calls.filter(([targets]) => targets.includes('cr')).map(([, fields]) => fields)

  test('its chip is a check, checked from the start, and its card has the episode field, the + and a star on 5, with Plan to watch the one status', async () => {
    const { host } = render({ tracking: { ...tracking, answers: [anilist, mal, stub, cr('LISTED', { progress: 8, score: 80 })] } })

    expect(named(host, 'Save to Crunchyroll')).toBeTruthy()
    expect(chip(host, 'cr').querySelector('.slot .check'), 'checked').toBeTruthy()
    const card = await hover(host, 'cr')
    expect(q<HTMLInputElement>(card, '#card-cr-progress').value).toBe('8')
    expect(named(card, 'One episode more')).toBeTruthy()
    expect(named(card, 'Score, 4 out of 5')).toBeTruthy()
    expect([...card.querySelectorAll('select option')].map(option => option.textContent)).toEqual(['Add to list', 'Plan to watch'])
  })

  test('once rated there, its card offers the 5 stars and no No score, which Crunchyroll cannot do', async () => {
    const { host } = render({ tracking: { ...tracking, answers: [anilist, mal, stub, cr('LISTED', { progress: 8, score: 80 })] } })
    const menuOf = async (id: string) => {
      const card = await hover(host, id)
      await click(q(card, '.star'))
      return q(card, '[aria-label="Score"]')
    }

    const own = await menuOf('cr')
    expect(own.querySelectorAll('.grid button').length).toBe(5)
    expect(button(own, 'No score')).toBeFalsy()
    expect(button(await menuOf('anilist'), 'No score'), "the control: AniList's card").toBeTruthy()
  })

  // a removal there takes the series off the Watchlist, and the episodes and stars can never come off
  test('Remove from list reaches it only while it holds Plan to watch, on the row and on its card', async () => {
    const options = (host: HTMLElement) => [...host.querySelectorAll('select option')].map(option => option.textContent)
    const unlisted = [{ ...anilist, state: 'NOT_LISTED', entry: null }, mal, stub]

    const watched = render({ tracking: { summary: { progress: 3 }, disagreements: [], answers: [...unlisted, cr('LISTED', { progress: 3, score: 80 })] } })
    expect(options(watched.host), 'the row').not.toContain('Remove from list')
    expect(options(await hover(watched.host, 'cr')), 'its card').not.toContain('Remove from list')

    const planned = render({ tracking: { summary: { progress: 0 }, disagreements: [], answers: [...unlisted, cr('LISTED', { status: 'PLANNING', progress: 0 })] } })
    expect(options(await hover(planned.host, 'cr')), 'its card').toContain('Remove from list')
    await pickStatus(planned.host, 'REMOVE')
    expect(planned.onRemove.mock.calls).toEqual([[['cr']]])
  })

  test('its card offers no Mark completed at the total, a status it keeps no place for', async () => {
    const { host } = render({ tracking: { ...tracking, answers: [{ ...anilist, entry: { ...anilist.entry!, progress: 14 } }, mal, stub, cr('LISTED', { progress: 14 })] } })
    expect(button(await hover(host, 'cr'), 'Mark completed')).toBeFalsy()
    expect(button(await hover(host, 'anilist'), 'Mark completed'), 'the control: AniList at its total').toBeTruthy()
  })

  test('a + on the row, or on its card, reaches it', async () => {
    vi.useFakeTimers()
    const { host, onSaveFields } = render({ tracking: { ...tracking, answers: [anilist, mal, stub, cr('LISTED', { progress: 8 })] } })

    await click(named(host, 'One episode more'))
    await settle(1000)
    expect(crWrites(onSaveFields)).toEqual([{ progress: 14 }])

    await click(named(await hover(host, 'cr'), 'One episode more'))
    await settle(1000)
    expect(crWrites(onSaveFields)).toEqual([{ progress: 14 }, { progress: 9 }])
  })

  // a save there marks the one episode it names, so two + folded into one save would skip the first
  test('two quick + on its card mark both episodes, a save each, while AniList folds them into one', async () => {
    vi.useFakeTimers()
    const { host, onSaveFields } = render({ tracking: { ...tracking, answers: [{ ...anilist, entry: { ...anilist.entry!, progress: 8 } }, mal, stub, cr('LISTED', { progress: 8 })] } })
    for (const id of ['cr', 'anilist']) {
      const card = await hover(host, id)
      await click(named(card, 'One episode more'))
      await settle(300)
      await click(named(card, 'One episode more'))
      await settle(1000)
    }
    expect(crWrites(onSaveFields)).toEqual([{ progress: 9 }, { progress: 10 }])
    expect(onSaveFields.mock.calls.filter(([targets]) => targets.includes('anilist')).map(([, fields]) => fields), 'the control').toEqual([{ progress: 10 }])
  })

  test("a score or a status on the row sends it only what it keeps, never the row's episodes, whether it lists the show or not", async () => {
    for (const answer of [cr('NOT_LISTED'), cr('LISTED', { progress: 8 })]) {
      const { host, onSaveFields } = render({ tracking: { ...tracking, answers: [anilist, mal, stub, answer] } })
      await click(q(host, '.star'))
      await click(named(host, '3 out of 5'))
      await pickStatus(host, 'WATCHING')
      await pickStatus(host, 'PLANNING')
      expect(crWrites(onSaveFields), answer.state).toEqual([{ score: 60 }, { status: 'PLANNING' }])
      expect(onSaveFields, `the control: ${answer.state}`).toHaveBeenCalledWith(['stub'], { status: 'WATCHING', progress: 13, score: 60 })
    }
  })

  test('the row marks where its progress differs from the others, naming each', () => {
    const answers = [anilist, mal, stub, cr('LISTED', { progress: 8 })]
    const { host } = render({ tracking: { summary: { ...tracking.summary, progress: 13 }, disagreements: ['PROGRESS'], answers } })
    expect(q(host, '.progress-field [data-differs="PROGRESS"]').title).toBe('AniList 13, Crunchyroll 8')
  })

  test('signed out, it offers its sign in like any tracker', () => {
    const { host } = render({ tracking: { ...tracking, answers: [anilist, mal, stub, cr('SIGNED_OUT')] } })
    expect(chip(host, 'cr').classList.contains('login')).toBe(true)
  })

  test("a refusal says why with Dismiss while the others save", async () => {
    vi.useFakeTimers()
    const { host, onSaveFields } = render({ tracking: { ...tracking, answers: [anilist, mal, stub, cr('LISTED', { progress: 13 })] } })
    onSaveFields.mockImplementation(async targets => targets.map(tracker => tracker === 'cr'
      ? { tracker, outcome: 'REFUSED', error: 'Crunchyroll cannot remove a rating' }
      : { tracker, outcome: 'SAVED' }))

    const input = q<HTMLInputElement>(host, '#compact-progress')
    await fire(Object.assign(input, { value: '10' }), 'input')
    await fire(input, 'blur')
    await settle(1000)

    expect(onSaveFields.mock.calls.flatMap(([targets]) => targets).sort()).toEqual(['anilist', 'cr', 'stub'])
    expect(q(host, '[data-note="cr"]').textContent).toContain('Crunchyroll did not save: Crunchyroll cannot remove a rating')
    expect(button(q(host, '[data-note="cr"]'), 'Dismiss')).toBeTruthy()
    expect(host.querySelector('[data-note="anilist"]')).toBeNull()
  })
})

describe('a tracker that has not answered yet', () => {
  test('has its chip at once, busy, with nothing to check, and the row writes to the trackers that answered', async () => {
    vi.useFakeTimers()
    const loading: CompactAnswer = { ...mal, state: 'LOADING' }
    const { host, onSaveFields } = render({ tracking: { ...tracking, answers: [anilist, loading, stub] } })

    expect(chip(host, 'mal').classList.contains('loading')).toBe(true)
    expect(chip(host, 'mal').getAttribute('aria-busy')).toBe('true')
    expect(named(host, 'MyAnimeList loading')).toBeTruthy()
    expect(chip(host, 'mal').querySelector('input, .login-button')).toBeNull()

    await click(named(host, 'One episode more'))
    await settle(1000)
    expect(onSaveFields.mock.calls.map(([targets]) => targets).flat().sort()).toEqual(['anilist', 'stub'])
  })

  test('its card names it and offers nothing to change', async () => {
    const { host } = render({ tracking: { ...tracking, answers: [anilist, { ...mal, state: 'LOADING' }, stub] } })
    const card = await hover(host, 'mal')
    expect(card.querySelector('.head')?.textContent).toContain('MyAnimeList')
    expect(card.querySelector('select, button, .why')).toBeNull()
  })

  // A connection remembered here can still answer signed out. The width of the control needs
  // to be the same while it loads and whichever of the two answers arrives.
  test('every tracker with a sign-in holds the same space for its spinner, check and Log in', () => {
    const signIn = async (): Promise<WindowSignIn> => 'authed'
    const signIns = { anilist: signIn, mal: signIn }
    const { host } = render({
      tracking: { ...tracking, answers: [anilist, mal, stub].map(answer => ({ ...answer, state: 'LOADING', entry: null })) },
      signIns,
    })
    const room = (element: HTMLElement) => {
      const words = element.querySelector('.slot.room > .words')
      return words && [words.getAttribute('data-reserve'), words.getAttribute('aria-hidden')]
    }
    expect(['anilist', 'mal', 'stub'].map(id => room(chip(host, id)))).toEqual([['Log in', 'true'], ['Log in', 'true'], null])
    const pending = render({ signIns: { ...signIns, anilist: undefined } }).host
    expect(room(chip(pending, 'anilist')), 'still choosing the sign-in window').toEqual(['Log in', 'true'])
    expect(named(host, 'MyAnimeList loading').querySelector('[data-icon="LoaderCircle"]'), 'its spinner over them').toBeTruthy()
    expect(chip(host, 'mal').querySelector('input, button.login-button'), 'and nothing to press').toBeNull()

    const ready = render({ signIns }).host
    expect(room(chip(ready, 'anilist'))).toEqual(['Log in', 'true'])
    expect(chip(ready, 'anilist').querySelector('input[type="checkbox"]')).toBeTruthy()
    expect(chip(ready, 'anilist').querySelector('button.login-button')).toBeNull()
    expect(room(chip(ready, 'stub'))).toBeNull()
  })
})

// HOR-329: a movie is watched or not, so its row and cards carry one Watched toggle instead of a count
describe('a movie', () => {
  const movieAnilist: CompactAnswer = { ...anilist, entry: { status: 'PLANNING', progress: 0, score: null, episodeCount: 1 } }
  const planned: CompactTracking = { summary: { status: 'PLANNING', progress: 0, score: null, episodeCount: 1 }, disagreements: [], answers: [movieAnilist, mal, stub] }
  const watchedOnes: CompactTracking = {
    summary: { status: 'COMPLETED', progress: 1, score: null, episodeCount: 1 },
    disagreements: [],
    answers: [{ ...movieAnilist, entry: { status: 'COMPLETED', progress: 1, score: null, episodeCount: 1 } }, mal, stub],
  }
  const watchedButton = (host: HTMLElement) => q<HTMLButtonElement>(host, 'button.watched')

  test('the row has a Watched toggle and no episode count, Mark completed or Set 1 / 1', () => {
    const { host } = render({ movie: true, episodeCount: 1, tracking: planned })
    expect(watchedButton(host).textContent).toBe('Watched')
    expect(watchedButton(host).getAttribute('aria-pressed')).toBe('false')
    expect(host.querySelector('.progress-field'), 'no episode count').toBeNull()
    expect(button(host, 'Mark completed')).toBeFalsy()
    expect(button(host, 'Set 1 / 1')).toBeFalsy()
  })

  test('Watched marks it completed with its one episode, on every checked tracker', async () => {
    const { host, onSaveFields } = render({ movie: true, episodeCount: 1, tracking: planned })
    await click(watchedButton(host))
    expect(onSaveFields.mock.calls.map(([targets]) => targets).flat().sort()).toEqual(['anilist', 'stub'])
    for (const [, fields] of onSaveFields.mock.calls) expect(fields).toEqual({ progress: 1, status: 'COMPLETED' })
  })

  test('once watched it reads as pressed, and turning it off takes it back to the plan with no progress', async () => {
    const { host, onSaveFields } = render({ movie: true, episodeCount: 1, tracking: watchedOnes })
    expect(watchedButton(host).getAttribute('aria-pressed')).toBe('true')
    expect(watchedButton(host).classList.contains('on')).toBe(true)
    await click(watchedButton(host))
    expect(onSaveFields.mock.calls.find(([targets]) => targets.includes('anilist'))?.[1]).toEqual({ progress: 0, status: 'PLANNING' })
  })

  test('APP-1132: picking Completed on a movie leaves Watched off until progress reaches 1, so clicking Watched marks it watched instead of resetting to Plan to watch', async () => {
    const { host, onSaveFields } = render({ movie: true, episodeCount: 1, tracking: planned })
    await pickStatus(host, 'COMPLETED')
    onSaveFields.mockClear()

    expect(watchedButton(host).getAttribute('aria-pressed')).toBe('false')
    await click(watchedButton(host))
    expect(onSaveFields.mock.calls.map(([targets]) => targets).flat().sort()).toEqual(['anilist', 'stub'])
    for (const [, fields] of onSaveFields.mock.calls) expect(fields).toEqual({ progress: 1, status: 'COMPLETED' })
  })

  test('APP-1132: Watched stays off when trackers disagree on movie progress or when episodeCount is 0', async () => {
    const split: CompactTracking = {
      summary: { status: 'COMPLETED', progress: 1, score: null, episodeCount: 1 },
      disagreements: ['PROGRESS'],
      answers: [
        { ...movieAnilist, entry: { status: 'COMPLETED', progress: 1, score: null, episodeCount: 1 } },
        { ...stub, state: 'LISTED', entry: { status: 'COMPLETED', progress: 0, score: null, episodeCount: 1 } },
      ],
    }
    const { host: splitHost, onSaveFields: onSaveSplit } = render({ movie: true, episodeCount: 1, tracking: split })
    expect(watchedButton(splitHost).getAttribute('aria-pressed')).toBe('false')
    await click(watchedButton(splitHost))
    for (const [, fields] of onSaveSplit.mock.calls) expect(fields).toEqual({ progress: 1, status: 'COMPLETED' })

    const zeroTotal: CompactTracking = {
      summary: { status: 'COMPLETED', progress: 0, score: null, episodeCount: 0 },
      disagreements: [],
      answers: [{ ...movieAnilist, entry: { status: 'COMPLETED', progress: 0, score: null, episodeCount: 0 } }],
    }
    const { host: zeroHost, onSaveFields: onSaveZero } = render({ movie: true, episodeCount: 0, tracking: zeroTotal })
    expect(watchedButton(zeroHost).getAttribute('aria-pressed')).toBe('false')
    await click(watchedButton(zeroHost))
    expect(onSaveZero.mock.calls).toEqual([[['anilist'], { progress: 1, status: 'COMPLETED' }]])
  })

  test("a tracker's card carries the same toggle, writing to that tracker alone", async () => {
    const { host, onSaveFields } = render({ movie: true, episodeCount: 1, tracking: planned })
    const card = await hover(host, 'anilist')
    expect(card.querySelector('.progress-field')).toBeNull()
    await click(watchedButton(card))
    expect(onSaveFields.mock.calls).toEqual([[['anilist'], { progress: 1, status: 'COMPLETED' }]])
  })

  test('a series keeps its episode count', () => {
    const { host } = render()
    expect(host.querySelector('button.watched')).toBeNull()
    expect(host.querySelector('.progress-field')).toBeTruthy()
  })
})

describe("a tracker's card", () => {
  test("opens on hover over the chip, with that tracker's own entry in the same controls as the row", async () => {
    const { host } = render()
    expect(cardOf(host, 'anilist')).toBeNull()
    const card = await hover(host, 'anilist')
    expect(card.getAttribute('role')).toBe('dialog')
    expect(card.textContent).toContain('AniList')
    expect(card.textContent).toContain('banou')
    expect(named(card, 'Score, 6 out of 10'), 'its own score, where the row shows the summary 8').toBeTruthy()
    expect(q<HTMLInputElement>(card, 'input[type="number"]').value).toBe('13')
    expect([...card.querySelectorAll('select option')].map(option => option.textContent)).toContain('Remove from list')
    expect(named(chip(host, 'anilist'), 'AniList entry').getAttribute('aria-expanded')).toBe('true')
  })

  test('a change on a card goes to that tracker alone, checked or not', async () => {
    const { host, onSaveFields, onRemove } = render()
    await tick(q(host, 'input[name="compact-target-stub"]'), false)
    const stubCard = await hover(host, 'stub')
    await pickStatus(stubCard, 'PLANNING')
    expect(onSaveFields.mock.calls).toEqual([[['stub'], { status: 'PLANNING', progress: 0 }]])

    onSaveFields.mockClear()
    const anilistCard = await hover(host, 'anilist')
    await pickStatus(anilistCard, 'REMOVE')
    expect(onRemove.mock.calls).toEqual([[['anilist']]])
    expect(onSaveFields).not.toHaveBeenCalled()
  })

  test('the card of a tracker that lists nothing offers Add to list, no Remove from list, and a star that waits for a status', async () => {
    const { host } = render()
    const card = await hover(host, 'stub')
    const options = [...card.querySelectorAll('select option')].map(option => option.textContent)
    expect(options).toContain('Add to list')
    expect(options).not.toContain('Remove from list')
    expect(q<HTMLButtonElement>(card, '.star').disabled).toBe(true)
  })

  test("a card's star is on its own tracker's scale, not the row's", async () => {
    const stubListed: CompactAnswer = { ...stub, state: 'LISTED', entry: { status: 'WATCHING', progress: 2, score: 80, episodeCount: 14 } }
    const { host } = render({ tracking: { ...tracking, answers: [anilist, mal, stubListed] } })
    expect(named(q(host, '.row > .edit'), 'Score, 8 out of 10'), 'the row is on AniList\'s ten points').toBeTruthy()
    expect(named(await hover(host, 'stub'), 'Score, 80 out of 100')).toBeTruthy()
  })

  test("a card keeps the viewer's pick until its own tracker answers with it, whatever the row shows", async () => {
    const { host, onSaveFields, setTracking } = render()
    onSaveFields.mockImplementation(() => new Promise(() => {}))
    await pickStatus(await hover(host, 'stub'), 'WATCHING')
    await setTracking({ ...tracking })
    expect(q(cardOf(host, 'stub')!, 'select').textContent, 'the row reads Watching, and stub has not answered').not.toContain('Add to list')
  })

  test("once its tracker answers with the viewer's value, a card shows what the tracker holds next", async () => {
    const { host, setTracking } = render()
    await click(q(await hover(host, 'anilist'), '.more'))
    const input = () => q<HTMLInputElement>(cardOf(host, 'anilist')!, 'input[type="number"]')
    expect(input().value).toBe('14')
    await setTracking({ ...tracking, answers: [{ ...anilist, entry: { ...anilist.entry!, progress: 14 } }, mal, stub] })
    await setTracking({ ...tracking, answers: [{ ...anilist, entry: { ...anilist.entry!, progress: 9 } }, mal, stub] })
    expect(input().value, 'set elsewhere since').toBe('9')
  })

  test('+ clicks on a card show at once and save once, after a second of quiet, to that tracker', async () => {
    vi.useFakeTimers()
    const long: CompactTracking = {
      ...tracking,
      summary: { ...tracking.summary!, episodeCount: 28 },
      answers: [{ ...anilist, entry: { ...anilist.entry!, episodeCount: 28 } }, mal, stub],
    }
    const { host, onSaveFields } = render({ tracking: long })
    const card = await hover(host, 'anilist')
    await click(q(card, '.more'))
    await click(q(card, '.more'))
    expect(q<HTMLInputElement>(card, 'input[type="number"]').value).toBe('15')
    expect(q<HTMLInputElement>(host, '#compact-progress').value, 'the row keeps the summary').toBe('13')
    expect(onSaveFields).not.toHaveBeenCalled()
    await settle(1000)
    expect(onSaveFields.mock.calls).toEqual([[['anilist'], { progress: 15 }]])
  })

  test('Escape and a press outside close it, and Escape inside it hands focus back to the logo', async () => {
    const { host } = render()
    await hover(host, 'anilist')
    // linkedom bubbles nothing up to the document, so the press lands there directly
    await fire(document, 'pointerdown', { pointerType: 'mouse', button: 0 })
    expect(cardOf(host, 'anilist'), 'closed by a press outside').toBeNull()

    const logo = named(chip(host, 'anilist'), 'AniList entry')
    const focus = vi.spyOn(logo, 'focus')
    await hover(host, 'anilist')
    await fire(document, 'keydown', { key: 'Escape' })
    expect(cardOf(host, 'anilist'), 'closed by Escape').toBeNull()
    expect(focus, 'focus was not in the card').not.toHaveBeenCalled()

    const card = await hover(host, 'anilist')
    focusOn(q(card, '.more'))
    await fire(document, 'keydown', { key: 'Escape' })
    expect(cardOf(host, 'anilist')).toBeNull()
    expect(focus).toHaveBeenCalledTimes(1)
  })

  test('stays open while focus is inside it, wherever the pointer goes', async () => {
    const { host } = render()
    await hover(host, 'stub')
    await fire(document.documentElement, 'mouseleave')
    expect(cardOf(host, 'stub'), 'the control: a pointer leaving closes it').toBeNull()

    const card = await hover(host, 'stub')
    focusOn(q(card, 'input[type="number"]'))
    await fire(document.documentElement, 'mouseleave')
    expect(cardOf(host, 'stub')).toBeTruthy()
  })

  test("a paused or failing tracker's card says why in its own words, and nothing in it can be changed", async () => {
    const paused: CompactAnswer = { ...anilist, state: 'PAUSED', entry: null }
    const failing: CompactAnswer = { ...stub, state: 'ERROR', error: 'Stub is down' }
    const { host } = render({ tracking: { ...tracking, answers: [paused, mal, failing] } })
    for (const [id, why] of [['anilist', 'Paused for a while'], ['stub', 'Stub is down']] as const) {
      const card = await hover(host, id)
      expect(card.textContent).toContain(why)
      for (const selector of ['.star', 'select', 'input[type="number"]', '.more']) {
        expect(q<HTMLButtonElement>(card, selector).disabled, `${id} ${selector}`).toBe(true)
      }
    }
  })

  // the owner saw "MyAnimeList cannot track this media: Is read only" for a read that had failed
  test('a paused or failing tracker that has not read the account yet shows its badge and its reason, and keeps a change for Retry', async () => {
    const paused: CompactAnswer = { ...mal, state: 'PAUSED', tracker: { ...mal.tracker, canWrite: false } }
    const failing: CompactAnswer = { ...anilist, state: 'ERROR', entry: null, error: 'AniList answered 502', tracker: { ...anilist.tracker, canWrite: false, account: null } }
    const { host, onSaveFields } = render({ tracking: { ...tracking, answers: [failing, paused, stub] } })

    expect(host.querySelector('[data-chip="anilist"] [data-badge="red"]')).toBeTruthy()
    expect(host.querySelector('[data-chip="mal"] [data-badge="amber"]')).toBeTruthy()
    expect(host.innerHTML).not.toContain('read only')
    expect((await hover(host, 'anilist')).textContent).toContain('AniList answered 502')

    await pickStatus(host, 'COMPLETED')
    expect(q(host, '[data-note="mal"]').textContent).toContain('MyAnimeList did not save')
    expect(q(host, '[data-note="anilist"]').textContent).toContain('AniList answered 502')
    expect(onSaveFields.mock.calls.flatMap(([targets]) => targets)).toEqual(['stub'])
  })

  test('Retry sends a change kept while its tracker could not answer as that tracker takes a change once it answers', async () => {
    const failing: CompactAnswer = { ...mal, state: 'ERROR', error: 'boom', tracker: { ...mal.tracker, canWrite: false } }
    const listed: CompactAnswer = { ...stub, state: 'LISTED', entry: { status: 'WATCHING', progress: 3, score: 80, episodeCount: 12 } }
    const twelve: CompactTracking = { summary: { status: 'WATCHING', progress: 3, score: 80, episodeCount: 12 }, disagreements: [], answers: [failing, listed] }
    const added = render({ tracking: twelve })
    await click(named(added.host, 'One episode more'))
    expect(q(added.host, '[data-note="mal"]').textContent).toContain('MyAnimeList did not save episode 4: boom')
    await added.setTracking({ ...twelve, answers: [{ ...mal, state: 'NOT_LISTED' }, listed] })
    await click(button(q(added.host, '[data-note="mal"]'), 'Retry')!)
    expect(added.onSaveFields.mock.calls.filter(([targets]) => targets[0] === 'mal'), 'the whole row to one listing nothing')
      .toEqual([[['mal'], { status: 'WATCHING', progress: 4, score: 80 }]])

    const long: CompactTracking = { ...twelve, summary: { ...twelve.summary, episodeCount: 24 }, answers: [failing, { ...listed, entry: { ...listed.entry, progress: 13, episodeCount: 24 } }] }
    const counted = render({ tracking: long })
    await click(named(counted.host, 'One episode more'))
    await counted.setTracking({ ...long, answers: [{ ...mal, state: 'LISTED', entry: { status: 'WATCHING', progress: 3, episodeCount: 12 } }, long.answers[1]!] })
    await click(button(q(counted.host, '[data-note="mal"]'), 'Retry')!)
    expect(counted.onSaveFields.mock.calls.filter(([targets]) => targets[0] === 'mal'), 'no progress to one counting other episodes').toEqual([])
  })

  test('opening a card closes the one open before it, but a hover never takes over a card holding focus', async () => {
    const { host } = render()
    await hover(host, 'stub')
    await hover(host, 'mal')
    expect(cardOf(host, 'stub'), 'one card at a time').toBeNull()

    focusOn(q(await hover(host, 'stub'), 'input[type="number"]'))
    await hover(host, 'mal')
    expect(cardOf(host, 'stub'), 'still being typed in').toBeTruthy()
    expect(cardOf(host, 'mal')).toBeNull()
    await click(named(chip(host, 'mal'), 'MyAnimeList entry'))
    expect(cardOf(host, 'mal'), 'a press on its logo moves to it').toBeTruthy()
    expect(cardOf(host, 'stub')).toBeNull()
  })

  test('opens on keyboard focus inside the chip', async () => {
    const { host } = render()
    await fire(chip(host, 'stub'), 'focusin')
    expect(cardOf(host, 'stub')).toBeTruthy()
  })

  test('on a touch screen a touch is no hover, and a tap on the logo opens it without checking or unchecking', async () => {
    const { host, store } = render()
    expect(await hover(host, 'anilist', 'touch'), 'a touch is not a hover').toBeNull()
    const logo = named(chip(host, 'anilist'), 'AniList entry')
    await fire(logo, 'pointerdown', { pointerType: 'touch' })
    await click(logo)
    expect(cardOf(host, 'anilist')).toBeTruthy()
    expect(store.read().targets, 'the logo is not the check').toEqual({})
  })

  test('a signed out tracker offers its sign in, and one that cannot track says why', async () => {
    const signIn = vi.fn(() => new Promise<WindowSignIn>(() => {}))
    const ambiguous: CompactAnswer = { ...stub, state: 'AMBIGUOUS', candidates: ['stub:1', 'stub:2'], tracker: { ...stub.tracker, id: 'kitsu', name: 'Kitsu' } }
    const { host } = render({ signIns: { mal: signIn }, tracking: { ...tracking, answers: [anilist, mal, ambiguous] } })
    const malCard = await hover(host, 'mal')
    expect(malCard.textContent).toContain('Signed out')
    button(malCard, 'Log in')!.click()
    expect(signIn).toHaveBeenCalledTimes(1)
    const kitsuCard = await hover(host, 'kitsu')
    expect(kitsuCard.textContent).toContain('Kitsu cannot track this media: Names stub:1 and stub:2, cannot tell which')
    expect(kitsuCard.querySelector('select')).toBeNull()
  })
})

describe('the trackers, as the row starts', () => {
  test('are chips for a viewer who never chose, as for one who expanded them, under the toggle that folds them', () => {
    for (const [who, store] of [['never chose', createCompactPrefs(memory())], ['expanded them', expandedStore()]] as const) {
      const { host } = render({}, store)
      const toggle = q<HTMLButtonElement>(host, 'button.expand')
      expect([toggle.getAttribute('aria-expanded'), toggle.getAttribute('aria-label')], who).toEqual(['true', 'Trackers'])
      expect([...host.querySelectorAll('[data-chip]')].map(chip => chip.getAttribute('data-chip')), who).toEqual(['anilist', 'mal', 'stub'])
      expect(host.querySelector('[data-tile]'), who).toBeNull()
    }
  })
})

// APP-1322: they start as chips, so a fold is the viewer's own and is kept as expanded: false
describe('the trackers, folded by the viewer', () => {
  const folded = (targets: Record<string, boolean> = {}) => {
    const store = createCompactPrefs(memory())
    store.write({ targets, expanded: false })
    return store
  }
  const tiles = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('[data-tile]')]
    .map(tile => [tile.getAttribute('data-tile'), tile.className, tile.getAttribute('aria-label')])

  test('are a grid of tiles in the expand button, before the controls, each named by its tracker and state, with no chip', () => {
    const { host } = render({}, folded())
    const toggle = q<HTMLButtonElement>(host, 'button.expand')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.hasAttribute('aria-label'), 'named by its tiles').toBe(false)
    expect([...toggle.querySelectorAll('[data-tile]')].map(tile => [tile.getAttribute('role'), tile.getAttribute('aria-label'), tile.getAttribute('title')])).toEqual([
      ['img', 'AniList: connected', 'AniList: connected'],
      ['img', 'MyAnimeList: signed out', 'MyAnimeList: signed out'],
      ['img', 'Stub: connected', 'Stub: connected'],
    ])
    expect(host.querySelector('[data-chip], [aria-label="Log in to MyAnimeList"]')).toBeNull()
    expect([...host.querySelectorAll('.expand, .star')].map(element => element.className.split(' ')[0])).toEqual(['expand', 'star'])
  })

  test('a tile reads each state its chip draws: paused, error, off, loading and cannot track', () => {
    const answers: CompactAnswer[] = [
      { ...anilist, state: 'PAUSED' },
      { ...mal, state: 'ERROR' },
      stub,
      { ...stub, state: 'LOADING', tracker: { ...stub.tracker, id: 'cr', name: 'Crunchyroll' } },
      { ...stub, state: 'AMBIGUOUS', candidates: ['stub:1', 'stub:2'], tracker: { ...stub.tracker, id: 'kitsu', name: 'Kitsu' } },
    ]
    const { host } = render({ tracking: { ...tracking, answers } }, folded({ stub: false }))
    expect(tiles(host)).toEqual([
      ['anilist', 'tile paused', 'AniList: paused'],
      ['mal', 'tile error', 'MyAnimeList: error'],
      ['stub', 'tile off', 'Stub: off'],
      ['cr', 'tile loading', 'Crunchyroll: loading'],
      ['kitsu', 'tile cannot', 'Kitsu: cannot track this media'],
    ])
  })

  test('a tile reads updating while its save is pending, and error once it failed', async () => {
    const finishes: (() => void)[] = []
    const { host, onSaveFields } = render({}, folded())
    onSaveFields.mockImplementation(targets => new Promise(resolve => {
      finishes.push(() => resolve(targets.map(tracker => ({ tracker, outcome: 'FAILED', error: 'Asked to wait a minute' }))))
    }))
    await pickStatus(host, 'DROPPED')
    expect(tiles(host)).toContainEqual(['anilist', 'tile busy', 'AniList: updating'])
    await act(async () => {
      for (const finish of finishes) finish()
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    expect(tiles(host)).toContainEqual(['anilist', 'tile error', 'AniList: error'])
  })

  test('the expand button turns the tiles into the chips and back, staying one button, and the choice is kept', async () => {
    const { host, store } = render({}, folded())
    const toggle = q<HTMLButtonElement>(host, 'button.expand')
    await click(toggle)
    expect(q(host, 'button.expand'), 'the same button, so focus stays on it').toBe(toggle)
    expect([toggle.getAttribute('aria-expanded'), toggle.getAttribute('aria-label')]).toEqual(['true', 'Trackers'])
    expect(host.querySelector('[data-tile]')).toBeNull()
    expect([...host.querySelectorAll('[data-chip]')].map(chip => chip.getAttribute('data-chip'))).toEqual(['anilist', 'mal', 'stub'])
    expect(named(host, 'Log in to MyAnimeList').textContent).toBe('Log in')
    expect(store.read().expanded).toBe(true)

    await tick(q(host, 'input[name="compact-target-stub"]'), false)
    expect(store.read(), 'unchecking a chip keeps them expanded').toEqual({ targets: { stub: false }, expanded: true })

    await click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelector('[data-chip]')).toBeNull()
    expect(tiles(host).map(([id]) => id)).toEqual(['anilist', 'mal', 'stub'])
    expect(store.read(), 'folding them is kept, as the row would start expanded').toEqual({ targets: { stub: false }, expanded: false })
  })

  test("a note that sends to a tracker's card opens it from the note, expanded, with focus on its logo", async () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    const { host, store } = render({ tracking: { ...tracking, answers: [{ ...anilist, entry: { ...anilist.entry!, episodeCount: 28 } }, mal, stub] } }, folded())
    const note = q(host, '[data-note="anilist"]')
    expect(note.textContent).toBe('AniList: set progress on its cardOpen')
    await click(button(note, 'Open')!)
    expect(store.read().expanded).toBe(true)
    expect(cardOf(host, 'anilist'), 'the card the note names').toBeTruthy()
    expect(cardOf(host, 'mal')).toBeNull()
    expect(focus.mock.contexts).toContain(q(host, '[data-chip="anilist"] .logo-button'))
    focus.mockRestore()
    expect(q(host, '[data-note="anilist"]').querySelector('button'), 'the chip is there now, so the note is words alone').toBeNull()
  })

  test('a blocked sign-in note carries its Log in while the chips are folded away', async () => {
    let finish: (outcome: WindowSignIn) => void = () => {}
    const signIn = vi.fn(() => new Promise<WindowSignIn>(resolve => { finish = resolve }))
    const { host } = render({ signIns: { mal: signIn } })
    named(host, 'Log in to MyAnimeList').click()
    await act(async () => {
      finish('blocked')
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    const logins = () => [...host.querySelectorAll('[aria-label="Log in to MyAnimeList"]')].map(login => login.closest('[data-note], [data-chip]')!.hasAttribute('data-note') ? 'note' : 'chip')
    expect(logins(), 'expanded, the chip has it').toEqual(['chip'])
    await click(q(host, 'button.expand'))
    expect(q(host, '[data-note="mal"]').textContent).toContain('blocked the sign-in window')
    expect(logins()).toEqual(['note'])
    named(host, 'Log in to MyAnimeList').click()
    expect(signIn, 'called inside the click, from the note').toHaveBeenCalledTimes(2)
  })

  test('keeps the login button disabled with Loading... and a spinner after authed or closed until tracking settles or times out', async () => {
    vi.useFakeTimers()
    try {
      for (const outcome of ['authed', 'closed'] as const) {
        let finish: (outcome: WindowSignIn) => void = () => {}
        const signIn = vi.fn(() => new Promise<WindowSignIn>(resolve => { finish = resolve }))
        const { host, setTracking } = render({ signIns: { mal: signIn } })

        await act(async () => {
          named(host, 'Log in to MyAnimeList').click()
        })
        const duringWindow = named(host, 'Log in to MyAnimeList') as HTMLButtonElement
        expect(duringWindow.disabled).toBe(true)
        expect(duringWindow.getAttribute('aria-busy')).toBe('true')
        expect(duringWindow.textContent).toBe('Logging in')
        expect(duringWindow.querySelector('svg.spin')).toBeTruthy()
        expect(q(host, '[data-chip="mal"]').getAttribute('aria-busy')).toBe('true')

        await act(async () => {
          finish(outcome)
          await Promise.resolve()
        })

        const whileFetching = named(host, 'Log in to MyAnimeList') as HTMLButtonElement
        expect(whileFetching.disabled, `${outcome}: remains disabled`).toBe(true)
        expect(whileFetching.getAttribute('aria-busy'), `${outcome}: aria-busy`).toBe('true')
        expect(whileFetching.textContent, `${outcome}: Loading...`).toBe('Loading...')
        expect(whileFetching.querySelector('svg.spin'), `${outcome}: spinner`).toBeTruthy()
        expect(q(host, '[data-chip="mal"]').classList.contains('loading'), `${outcome}: chip loading`).toBe(true)

        await setTracking({
          ...tracking,
          answers: tracking.answers.map(a => a.tracker.id === 'mal' ? { ...a, state: 'NOT_LISTED' } : a),
        })
        expect(host.querySelector('[aria-label="Log in to MyAnimeList"]')).toBeNull()
        expect(host.querySelector('input[name="compact-target-mal"]')).toBeTruthy()

        // Returning to SIGNED_OUT must show Log in rather than resuming Loading..., proving the effect cleared signInPhase.
        await setTracking(tracking)
        const resetButton = named(host, 'Log in to MyAnimeList') as HTMLButtonElement
        expect(resetButton.textContent).toBe('Log in')
        expect(resetButton.disabled).toBe(false)
        expect(resetButton.hasAttribute('aria-busy')).toBe(false)
      }

      // authed stays in Loading... up to 30_000 ms if tracking remains SIGNED_OUT, then releases to Log in.
      let finishAuthed: (outcome: WindowSignIn) => void = () => {}
      const { host: authedHost } = render({ signIns: { mal: () => new Promise<WindowSignIn>(resolve => { finishAuthed = resolve }) } })
      await act(async () => {
        named(authedHost, 'Log in to MyAnimeList').click()
      })
      await act(async () => {
        finishAuthed('authed')
        await Promise.resolve()
      })
      await act(async () => {
        vi.advanceTimersByTime(29_999)
      })
      const stillLoading = named(authedHost, 'Log in to MyAnimeList') as HTMLButtonElement
      expect(stillLoading.disabled).toBe(true)
      expect(stillLoading.textContent).toBe('Loading...')
      await act(async () => {
        vi.advanceTimersByTime(1)
      })
      const timedOut = named(authedHost, 'Log in to MyAnimeList') as HTMLButtonElement
      expect(timedOut.disabled).toBe(false)
      expect(timedOut.textContent).toBe('Log in')

      // When tracking never settles away from SIGNED_OUT, fallback timeout releases Loading... back to Log in.
      let finishClosed: (outcome: WindowSignIn) => void = () => {}
      const { host: foldedHost } = render(
        { signIns: { mal: () => new Promise<WindowSignIn>(resolve => { finishClosed = resolve }) } },
        folded(),
      )
      await act(async () => {
        q<HTMLButtonElement>(foldedHost, 'button.expand').click()
      })
      await act(async () => {
        named(foldedHost, 'Log in to MyAnimeList').click()
      })
      await act(async () => {
        finishClosed('closed')
        await Promise.resolve()
      })
      await act(async () => {
        q<HTMLButtonElement>(foldedHost, 'button.expand').click()
      })
      expect(tiles(foldedHost)).toContainEqual(['mal', 'tile loading', 'MyAnimeList: loading'])

      await act(async () => {
        vi.advanceTimersByTime(4_000)
      })
      expect(tiles(foldedHost)).toContainEqual(['mal', 'tile login', 'MyAnimeList: signed out'])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('before the trackers have answered at all', () => {
  const draw = (tracking: CompactTracking | undefined, prefs: CompactPrefs = { targets: {} }) => {
    const host = mount(withIntl(<TrackingCompact tracking={tracking} episodeCount={14} onSaveFields={async () => []} onRemove={async () => []} prefs={prefs} onPrefs={() => {}}/>))
    hosts.push(host)
    return host
  }

  test('the row holds its place with one loading chip, or tile once folded, and nothing to act on', () => {
    const host = draw(undefined)
    expect(host.querySelectorAll('.platforms > .chip.loading')).toHaveLength(1)
    expect(host.querySelector('.tile')).toBeNull()
    expect(host.querySelector('select[name="compact-status"]')!.hasAttribute('disabled')).toBe(true)
    const folded = draw(undefined, { targets: {}, expanded: false })
    expect([...folded.querySelectorAll('.expand .tile')].map(tile => tile.getAttribute('aria-label'))).toEqual(['Trackers loading'])
  })

  test('the control: trackers that answered with nothing to track draw no row', () => {
    expect(draw({ summary: null, disagreements: [], answers: [] }).querySelector('.tracking-compact')).toBeNull()
  })
})

// STUB-58 (publish what you watch to your Social profile): Social hears a save of the row once it lands
describe("what a save tells the viewer's Social page", () => {
  const long: CompactTracking = {
    ...tracking,
    summary: { ...tracking.summary!, episodeCount: 28 },
    answers: [{ ...anilist, entry: { ...anilist.entry!, episodeCount: 28 } }, mal, stub],
  }

  test('a burst of + presses is one save, which tells its raise once, when the first tracker saves it', async () => {
    vi.useFakeTimers()
    const onActivity = vi.fn()
    const { host, onSaveFields } = render({ tracking: long, onActivity })
    for (let index = 0; index < 3; index++) {
      await click(named(host, 'One episode more'))
      await settle(300)
    }
    expect(onActivity).not.toHaveBeenCalled()
    await settle(1000)
    expect(onSaveFields, 'two trackers saved it').toHaveBeenCalledTimes(2)
    expect(onActivity.mock.calls).toEqual([[{ kind: 'watched', episode: 16 }]])
  })

  test('Mark completed tells completed, and Watching picked tells started', async () => {
    const completed = vi.fn()
    const atTotal = render({ tracking: { ...tracking, summary: { ...tracking.summary!, progress: 14 } }, onActivity: completed })
    await click(button(atTotal.host, 'Mark completed')!)
    expect(completed.mock.calls).toEqual([[{ kind: 'completed' }]])

    const started = vi.fn()
    const planned = render({ tracking: { ...tracking, summary: { ...tracking.summary!, status: 'PLANNING' } }, onActivity: started })
    await pickStatus(planned.host, 'WATCHING')
    expect(started.mock.calls).toEqual([[{ kind: 'started' }]])
  })

  test('a change made before its save goes is told against the row before both', async () => {
    vi.useFakeTimers()
    const onActivity = vi.fn()
    const { host } = render({ tracking: long, onActivity })
    await click(named(host, 'One episode more'))
    await settle(200)
    await pickStatus(host, 'PAUSED')
    await settle(1500)
    expect(onActivity.mock.calls).toEqual([[{ kind: 'watched', episode: 14 }]])
  })

  test("a slower tracker's earlier save does not tell a raise whose own save has not gone", async () => {
    vi.useFakeTimers()
    const onActivity = vi.fn()
    const { host, onSaveFields } = render({ tracking: long, onActivity })
    onSaveFields.mockImplementation(async ([tracker], { progress }) => {
      if (tracker === 'anilist') await new Promise(resolve => setTimeout(resolve, 1000))
      return [{ tracker: tracker!, outcome: progress === 15 ? 'FAILED' : 'SAVED' }]
    })
    await click(named(host, 'One episode more'))
    await settle(1000)
    expect(onActivity.mock.calls, 'Stub saved 14').toEqual([[{ kind: 'watched', episode: 14 }]])
    await settle(500)
    await click(named(host, 'One episode more'))
    await settle(2500)
    expect(onSaveFields.mock.calls.map(([[tracker], { progress }]) => `${tracker} ${progress}`).sort())
      .toEqual(['anilist 14', 'anilist 15', 'stub 14', 'stub 15'])
    expect(onActivity.mock.calls).toEqual([[{ kind: 'watched', episode: 14 }]])
  })

  test('a change every tracker refused is not told by a card save that does not hold it', async () => {
    vi.useFakeTimers()
    const onActivity = vi.fn()
    const { host, onSaveFields } = render({ tracking: long, episodeCount: 28, onActivity })
    const ok = onSaveFields.getMockImplementation()!
    onSaveFields.mockImplementation(async targets => targets.map(tracker => ({ tracker, outcome: 'REFUSED', error: 'no' })))
    await pickStatus(host, 'COMPLETED')
    await settle(1000)
    onSaveFields.mockImplementation(ok)
    await click(q(await hover(host, 'anilist'), '.more'))
    await settle(1500)
    expect(onSaveFields).toHaveBeenLastCalledWith(['anilist'], { progress: 14 })
    await pickStatus(await hover(host, 'anilist'), 'WATCHING')
    await settle(1500)
    expect(onSaveFields).toHaveBeenLastCalledWith(['anilist'], { status: 'WATCHING' })
    expect(onActivity).not.toHaveBeenCalled()
  })

  test('a save that lands nowhere tells nothing', async () => {
    const onActivity = vi.fn()
    const { host, onSaveFields } = render({ onActivity })
    onSaveFields.mockImplementation(async targets => targets.map(tracker => ({ tracker, outcome: 'FAILED', error: 'down' })))
    await pickStatus(host, 'COMPLETED')
    await act(async () => {})
    expect(onSaveFields).toHaveBeenCalled()
    expect(onActivity).not.toHaveBeenCalled()
  })

  test('an episode watched tells its raise once its save lands', async () => {
    const onActivity = vi.fn()
    const { onSaveFields } = render({ tracking: long, watched: { played: 0.9, episode: 14 }, onActivity })
    await act(async () => {})
    expect(onSaveFields).toHaveBeenCalledWith(['anilist'], { progress: 14, status: 'WATCHING' })
    expect(onActivity.mock.calls).toEqual([[{ kind: 'watched', episode: 14 }]])
  })
})

describe('Trakt progress lowering confirmation', () => {
  const traktListed: CompactAnswer = {
    state: 'LISTED',
    candidates: [],
    tracker: { id: 'trakt', name: 'Trakt', canWrite: true, scoreScale: 'POINT_10' },
    entry: { status: 'WATCHING', progress: 5, score: 80, episodeCount: 14 },
  }
  const anilist5: CompactAnswer = { ...anilist, entry: { ...anilist.entry, progress: 5 } }
  const both: CompactTracking = { summary: { status: 'WATCHING', progress: 5, score: 80, episodeCount: 14 }, disagreements: [], answers: [anilist5, traktListed] }

  const lowerTo = async (host: HTMLElement, value: string) => {
    const input = q<HTMLInputElement>(host, 'input[type="number"]')
    input.value = value
    await fire(input, 'input')
    await fire(input, 'keydown', { key: 'Enter' })
    await settle(1500)
  }

  test('holds Trakt when lowering progress while saving AniList, and Cancel skips Trakt while confirm sends it', async () => {
    vi.useFakeTimers()
    const { host, onSaveFields } = render({ tracking: both })
    await lowerTo(host, '4')
    expect(onSaveFields).toHaveBeenCalledTimes(1)
    expect(onSaveFields).toHaveBeenCalledWith(['anilist'], { progress: 4 })
    const note = host.querySelector<HTMLElement>('[data-confirm="trakt-lower"]')!
    expect(note.textContent).toContain('Lowering progress on Trakt to 4 deletes every recorded play above it, including rewatches.')

    await click(button(note, 'Cancel')!)
    expect(host.querySelector('[data-confirm="trakt-lower"]')).toBeNull()
    expect(onSaveFields).toHaveBeenCalledTimes(1)

    await lowerTo(host, '4')
    const confirmNote = host.querySelector<HTMLElement>('[data-confirm="trakt-lower"]')!
    await click(button(confirmNote, 'Remove Trakt plays')!)
    expect(host.querySelector('[data-confirm="trakt-lower"]')).toBeNull()
    expect(onSaveFields).toHaveBeenLastCalledWith(['trakt'], { progress: 4 })
  })

  test('raising progress and Remove from list do not prompt on Trakt', async () => {
    vi.useFakeTimers()
    const { host, onRemove, onSaveFields } = render({ tracking: { ...both, answers: [traktListed] } })
    await click(named(host, 'One episode more'))
    await settle(1500)
    expect(host.querySelector('[data-confirm="trakt-lower"]')).toBeNull()
    expect(onSaveFields).toHaveBeenCalledWith(['trakt'], { progress: 6 })

    await pickStatus(host, 'REMOVE')
    expect(host.querySelector('[data-confirm="trakt-lower"]')).toBeNull()
    expect(onRemove).toHaveBeenCalledWith(['trakt'])
  })

  test('prompts for Trakt progress lowering from Trakt card even when Trakt is unchecked, and shows movie-specific confirmation when unchecking Watched', async () => {
    vi.useFakeTimers()
    const uncheckedStore = expandedStore()
    uncheckedStore.write({ targets: { trakt: false }, expanded: true })
    const { host, onSaveFields } = render({ tracking: both }, uncheckedStore)
    const card = await hover(host, 'trakt')
    const cardInput = q<HTMLInputElement>(card, 'input[type="number"]')
    cardInput.value = '3'
    await fire(cardInput, 'input')
    await fire(cardInput, 'keydown', { key: 'Enter' })
    await settle(1500)
    const cardConfirm = host.querySelector<HTMLElement>('[data-confirm="trakt-lower"]')!
    expect(cardConfirm).not.toBeNull()
    expect(cardConfirm.textContent).toContain('Lowering progress on Trakt to 3 deletes every recorded play above it, including rewatches.')
    await click(button(cardConfirm, 'Remove Trakt plays')!)
    expect(onSaveFields).toHaveBeenCalledWith(['trakt'], { progress: 3 })

    const movieTrakt: CompactAnswer = {
      state: 'LISTED',
      candidates: [],
      tracker: { id: 'trakt', name: 'Trakt', canWrite: true, scoreScale: 'POINT_10' },
      entry: { status: 'COMPLETED', progress: 1, score: 80, episodeCount: 1 },
    }
    const { host: movieHost, onSaveFields: onSaveMovie } = render({
      movie: true,
      episodeCount: 1,
      tracking: { summary: { status: 'COMPLETED', progress: 1, score: 80, episodeCount: 1 }, disagreements: [], answers: [movieTrakt] },
    })
    await click(q(movieHost, 'button.watched'))
    const movieConfirm = movieHost.querySelector<HTMLElement>('[data-confirm="trakt-lower"]')!
    expect(movieConfirm.textContent).toContain('Marking this movie unwatched on Trakt deletes every recorded play, including rewatches.')
    await click(button(movieConfirm, 'Remove Trakt plays')!)
    expect(onSaveMovie).toHaveBeenCalledWith(['trakt'], { status: 'PLANNING', progress: 0 })
  })
})

describe('Reconnect recovery button when a tracker answers ERROR', () => {
  test('offers Reconnect only on browser-check / 403 session errors, tracks loading until leaving ERROR, and surfaces popup-blocked notes', async () => {
    vi.useFakeTimers()
    const traktError: CompactAnswer = {
      state: 'ERROR',
      candidates: [],
      error: { message: 'app.trakt.tv asked for a browser check' },
      tracker: { id: 'trakt', name: 'Trakt', canWrite: false, scoreScale: 'POINT_10' },
      entry: null,
    }
    const baseTracking: CompactTracking = { summary: null, disagreements: [], answers: [traktError, stub] }
    let finish: (outcome: WindowSignIn) => void = () => {}
    const signIn = vi.fn(() => new Promise<WindowSignIn>(resolve => { finish = resolve }))

    const { host, setTracking } = render({ tracking: baseTracking, signIns: { trakt: signIn } })
    const card = await hover(host, 'trakt')
    expect(card.textContent).toContain('app.trakt.tv asked for a browser check')

    const reconnect = named(host, 'Reconnect Trakt') as HTMLButtonElement
    expect(reconnect.textContent).toBe('Reconnect')
    expect(reconnect.disabled).toBe(false)

    await act(async () => { reconnect.click() })
    expect(signIn).toHaveBeenCalledTimes(1)
    expect((named(host, 'Reconnect Trakt') as HTMLButtonElement).textContent).toBe('Logging in')
    expect((named(host, 'Reconnect Trakt') as HTMLButtonElement).disabled).toBe(true)

    await act(async () => { finish('authed'); await Promise.resolve() })
    expect((named(host, 'Reconnect Trakt') as HTMLButtonElement).textContent).toBe('Loading...')
    expect((named(host, 'Reconnect Trakt') as HTMLButtonElement).disabled).toBe(true)

    await setTracking({
      ...baseTracking,
      answers: [{ ...traktError, state: 'LISTED', error: null, tracker: { ...traktError.tracker, canWrite: true, account: 'banou' }, entry: { status: 'WATCHING', progress: 1, score: null, episodeCount: 14 } }, stub],
    })
    expect(host.querySelector('[aria-label="Reconnect Trakt"]')).toBeNull()

    // Also surfaces notes on reconnectable ERROR state when blocked, and omits Reconnect on generic 500 errors
    let finishBlocked: (outcome: WindowSignIn) => void = () => {}
    const blockedRender = render({ tracking: baseTracking, signIns: { trakt: () => new Promise<WindowSignIn>(resolve => { finishBlocked = resolve }) } })
    await hover(blockedRender.host, 'trakt')
    await act(async () => { named(blockedRender.host, 'Reconnect Trakt').click() })
    await act(async () => { finishBlocked('blocked'); await Promise.resolve() })
    expect(q(blockedRender.host, '[data-note="trakt"]').textContent).toContain('blocked the sign-in window')

    const genericRender = render({
      tracking: {
        ...baseTracking,
        answers: [{ ...traktError, error: { message: 'Trakt answered {status}', values: { status: 500 } } }, stub],
      },
      signIns: { trakt: signIn },
    })
    await hover(genericRender.host, 'trakt')
    expect(genericRender.host.querySelector('[aria-label="Reconnect Trakt"]')).toBeNull()
  })
})
