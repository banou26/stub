// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from '../components/dom'

import { act } from 'preact/test-utils'
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'

// lucide-react is CommonJS and requires react under node; no behaviour here
vi.mock('lucide-react', () => Object.fromEntries(['Check', 'ChevronDown', 'Search', 'X'].map(name => [name, () => null])))

// STUB-58 (publish what you watch to your Social profile): Settings, Tracking holds the switch that asks
// Social to take stub's posts, and says where the viewer stands there. Social's package is faked behind fkn.app's
// broker: `installed` says whether stub installed it, `state` what it answers, `down` makes each call throw, and a read
// of where the viewer stands answers once `answered` settles.

const social = vi.hoisted(() => ({
  installed: false,
  down: false,
  state: { state: 'off' } as { state: string, kinds?: string[] },
  liveState: { state: 'off' } as { state: string },
  installs: 0,
  read: 0,
  liveRead: 0,
  asks: [] as object[],
  liveAsks: 0,
  stops: 0,
  liveStops: 0,
  answered: Promise.resolve(),
}))
vi.mock('@fkn/lib/packages', () => ({
  install: async (_uri: string, options: { noConfirm?: boolean }) => {
    social.installs++
    social.installed = options.noConfirm === true
    return social.installed ? { uri: 'https:social.fkn.app' } : null
  },
  connect: async () => {
    if (!social.installed) throw Object.assign(new Error('not installed'), { code: 'not-installed' })
    return {
      remote: {
        hello: async () => ({ protocol: 3, min: 1 }),
        publishing: async () => {
          if (social.down) throw new Error('down')
          await social.answered
          social.read++
          return social.state
        },
        // an app already allowed stays allowed with the kinds it has, while Social asks the viewer about the others
        allowPublishing: async (ask: object) => {
          if (social.down) throw new Error('down')
          social.asks.push(ask)
          if (social.state.state !== 'allowed') social.state = { state: 'asked' }
          return social.state
        },
        stopPublishing: async () => {
          social.stops++
          social.state = { state: 'off' }
          return social.state
        },
        liveActivity: async () => {
          if (social.down) throw new Error('down')
          social.liveRead++
          return social.liveState
        },
        allowLiveActivity: async () => {
          if (social.down) throw new Error('down')
          social.liveAsks++
          if (social.liveState.state !== 'allowed') social.liveState = { state: 'asked' }
          return social.liveState
        },
        stopLiveActivity: async () => {
          social.liveStops++
          social.liveState = { state: 'off' }
          return social.liveState
        },
      },
      // a connection open for the whole test, as @fkn/lib's closed is until the package goes
      closed: new Promise<void>(() => {}),
    }
  },
}))

const { TrackingSection } = await import('../../../src/router/settings/tracking')
const { social: publishing } = await import('../../../src/social')
const { SOCIAL_CATEGORIES_KEY, SOCIAL_NEVER_KEY } = await import('../../../src/social/choices')
const { startLanguage } = await import('../../../src/i18n')
const { setSite } = await import('../../../src/site')

// the settings that follow the account, where the switches under Post to Social and the picks are kept
const stored = new Map<string, string>()
beforeEach(() => {
  stored.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
    removeItem: (key: string) => { stored.delete(key) },
  })
})
afterEach(() => { vi.unstubAllGlobals() })

beforeEach(async () => {
  // a call that throws drops the one connection the page keeps, so each test connects afresh
  social.down = true
  await publishing.publishing()
  await publishing.liveActivity()
  Object.assign(social, { installed: false, down: false, state: { state: 'off' }, liveState: { state: 'off' }, installs: 0, read: 0, liveRead: 0, asks: [], liveAsks: 0, stops: 0, liveStops: 0, answered: Promise.resolve() })
})

const hosts: HTMLElement[] = []
afterEach(() => { while (hosts.length) unmount(hosts.pop()!) })

const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
const render = async () => {
  const host = mount(withIntl(<TrackingSection/>))
  hosts.push(host)
  await settle()
  const toggle = host.querySelector<HTMLInputElement>('input[role="switch"]')!
  return {
    host,
    toggle,
    // linkedom implements no `checked` property, so Preact renders the attribute until a flip sets one
    on: () => (toggle.checked as boolean | undefined) ?? toggle.hasAttribute('checked'),
    press: async (on: boolean) => {
      await act(() => {
        Object.assign(toggle, { checked: on })
        toggle.dispatchEvent(new Event('change', { bubbles: true }))
      })
      await settle()
    },
    line: () => [...host.querySelectorAll('.line')].map(line => [line.tagName, line.textContent, line.getAttribute('href')]),
  }
}

test('shown, it reads off and installs nothing; only a press installs Social and asks for the three kinds', async () => {
  const { toggle, on, press, line } = await render()
  expect(toggle.closest('label')!.textContent).toBe('Post to Social')
  expect([on(), line()]).toEqual([false, []])
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  await settle()
  expect([social.installs, social.asks]).toEqual([0, []])

  await press(true)
  expect([social.installs, social.asks]).toEqual([1, [{ kinds: ['started', 'watched', 'completed'] }]])
  expect([on(), line()]).toEqual([true, [['A', 'Allow it on Social.', 'https://social.fkn.app/']]])
})

test('reads where the viewer stands each time it is shown or comes back into view, asking nothing', async () => {
  social.installed = true
  social.state = { state: 'asked' }
  const { on, line } = await render()
  expect([on(), line()]).toEqual([true, [['A', 'Allow it on Social.', 'https://social.fkn.app/']]])
  social.state = { state: 'allowed', kinds: ['started', 'watched', 'completed'] }
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  await settle()
  expect([on(), line(), social.read, social.asks]).toEqual([true, [], 2, []])
})

test('each answer that stops it reads its own line, with the switch off', async () => {
  const lines: [string, (string | null)[]][] = [
    ['no-name', ['A', 'Pick a name on Social first.', 'https://social.fkn.app/']],
    ['locked', ['P', "The FKN account's storage is locked on this device", null]],
    ...['unavailable', 'not-here', 'outdated', 'unsupported'].map((state): [string, (string | null)[]] =>
      [state, ['P', 'Social is not available right now. Try again later.', null]]),
  ]
  social.installed = true
  for (const [state, shown] of lines) {
    social.state = { state }
    const { on, line } = await render()
    expect([on(), line()], state).toEqual([false, [shown]])
  }
  expect(social.asks).toEqual([])
})

test('turning it off stops the posts', async () => {
  social.installed = true
  social.state = { state: 'allowed', kinds: ['started', 'watched', 'completed'] }
  const { on, press } = await render()
  expect(on()).toBe(true)
  await press(false)
  expect([social.stops, social.asks, on()]).toEqual([1, [], false])
})

// under Post to Social, indented, a switch per category and the genres and tags never posted
describe('what is posted, under Post to Social', () => {
  const CATEGORIES = ['Anime', 'Series', 'Movies', 'Manga', 'Webtoons', 'Light Novels']
  const switches = (host: HTMLElement) => [...host.querySelectorAll<HTMLInputElement>('.posts input[role="switch"]')]
    .map(toggle => [toggle.closest('label')!.textContent, (toggle.checked as boolean | undefined) ?? toggle.hasAttribute('checked')])
  const flip = async (host: HTMLElement, name: string, on: boolean) => {
    const toggle = [...host.querySelectorAll<HTMLInputElement>('.posts input[role="switch"]')].find(input => input.closest('label')!.textContent === name)!
    await act(() => {
      Object.assign(toggle, { checked: on })
      toggle.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }
  const picker = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[data-setting="social-never"] .control')!
  const chips = (host: HTMLElement) => [...host.querySelectorAll('[data-setting="social-never"] .chip')].map(chip => [chip.textContent, chip.getAttribute('aria-label')])

  test('are hidden while it is off, refused or unknown, and shown while it is on or asked, the switches in order with their defaults', async () => {
    social.installed = true
    for (const state of ['off', 'unavailable', 'locked']) {
      social.state = { state }
      const { host } = await render()
      expect([host.querySelector('.posts'), host.querySelector('[data-setting="social-never"]')], state).toEqual([null, null])
    }
    for (const state of [{ state: 'allowed', kinds: ['started', 'watched', 'completed'] }, { state: 'asked' }]) {
      social.state = state
      const { host } = await render()
      expect(switches(host), state.state).toEqual(CATEGORIES.map((name, at) => [name, at < 3]))
      expect(picker(host).textContent, 'nothing picked').toBe('None')
      expect(chips(host)).toEqual([])
    }
  })

  test('are hidden, with Post to Social off, while Social has not answered yet, and shown once it says allowed', async () => {
    social.installed = true
    social.state = { state: 'allowed', kinds: ['started', 'watched', 'completed'] }
    let answer = () => {}
    social.answered = new Promise<void>(resolve => { answer = resolve })
    const { host, on } = await render()
    expect([on(), host.querySelector('.posts'), host.querySelector('[data-setting="social-never"]')]).toEqual([false, null, null])
    answer()
    await settle()
    expect([on(), switches(host).length], 'the control').toEqual([true, 6])
  })

  test('shown at once when pressed on, and gone when pressed off', async () => {
    const { host, press } = await render()
    expect(host.querySelector('.posts')).toBeNull()
    await press(true)
    expect(switches(host).map(([name]) => name)).toEqual(CATEGORIES)
    await press(false)
    expect(host.querySelector('.posts')).toBeNull()
  })

  test('each switch is kept in the settings that follow the account, and one set back to its default is kept as nothing', async () => {
    social.installed = true
    social.state = { state: 'allowed', kinds: ['started', 'watched', 'read', 'completed'] }
    const { host } = await render()
    await flip(host, 'Series', false)
    await flip(host, 'Webtoons', true)
    expect(JSON.parse(stored.get(SOCIAL_CATEGORIES_KEY)!)).toEqual({ series: false, webtoons: true })
    expect(switches(host)).toEqual([['Anime', true], ['Series', false], ['Movies', true], ['Manga', false], ['Webtoons', true], ['Light Novels', false]])
    await flip(host, 'Series', true)
    await flip(host, 'Webtoons', false)
    expect(stored.has(SOCIAL_CATEGORIES_KEY)).toBe(false)
    expect(social.asks, 'Social allows every kind these post: a switch under it asks nothing').toEqual([])
    expect(host.querySelector('.posts a.link'), 'and no line asks for anything').toBeNull()
  })

  // Social shows the viewer a card each time an app asks for a kind it lacks, so stub asks on the press that needs it
  // and on no other
  test("a book's switch turned on asks Social for reads once, and a line says to allow them there until Social has", async () => {
    social.installed = true
    social.state = { state: 'allowed', kinds: ['started', 'watched', 'completed'] }
    const { host, on } = await render()
    const line = () => host.querySelector<HTMLAnchorElement>('.posts a.link')
    expect(line(), 'no book posted: nothing to allow').toBeNull()
    await flip(host, 'Series', false)
    await flip(host, 'Series', true)
    expect(social.asks, "a video's switch asks nothing").toEqual([])

    await flip(host, 'Manga', true)
    expect(social.asks).toEqual([{ kinds: ['started', 'watched', 'completed', 'read'] }])
    expect([line()?.textContent, line()?.getAttribute('href'), line()?.getAttribute('target')]).toEqual(['Allow reading posts on Social.', 'https://social.fkn.app/', '_blank'])
    expect(on(), 'stub keeps posting what it may meanwhile').toBe(true)

    // each ask brings Social's card back: no other switch asks while reads wait there, on or off, a book's or not
    await flip(host, 'Webtoons', true)
    await flip(host, 'Webtoons', false)
    await flip(host, 'Anime', false)
    await flip(host, 'Anime', true)
    expect(social.asks, 'the press that added the kind asked, and no other').toHaveLength(1)

    await flip(host, 'Manga', false)
    expect(line(), 'no book posted any more').toBeNull()
    expect(social.asks, 'turning it off asks nothing').toHaveLength(1)

    // the viewer allowed reads on Social: the page reads it when it comes back into view
    await flip(host, 'Webtoons', true)
    expect(social.asks).toHaveLength(2)
    social.state = { state: 'allowed', kinds: ['started', 'watched', 'completed', 'read'] }
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    await settle()
    expect(line()).toBeNull()
    await flip(host, 'Light Novels', true)
    expect(social.asks, 'reads are allowed: another book switch asks nothing').toHaveLength(2)
  })

  // a book's switch turned on before stub posted reads, or while Social had only been asked: stub never asked for
  // them, so the line is where it does
  test("the line's own press asks Social for reads, so its card waits there, and a refusal leaves what Social last said", async () => {
    social.installed = true
    social.state = { state: 'allowed', kinds: ['started', 'watched', 'completed'] }
    stored.set(SOCIAL_CATEGORIES_KEY, JSON.stringify({ manga: true }))
    const { host, on } = await render()
    const line = () => host.querySelector<HTMLAnchorElement>('.posts a.link')!
    expect([line().textContent, social.asks], 'shown, and nothing asked by showing it').toEqual(['Allow reading posts on Social.', []])
    await act(() => { line().dispatchEvent(new Event('click', { bubbles: true, cancelable: true })) })
    await settle()
    expect(social.asks).toEqual([{ kinds: ['started', 'watched', 'completed', 'read'] }])

    social.down = true
    await act(() => { line().dispatchEvent(new Event('click', { bubbles: true, cancelable: true })) })
    await settle()
    expect([on(), switches(host).length, line().textContent], 'still on, its switches and the line still shown').toEqual([true, 6, 'Allow reading posts on Social.'])
    social.down = false
  })

  test("Post to Social turned on with a book's switch already on asks for reads with the rest, in one card", async () => {
    stored.set(SOCIAL_CATEGORIES_KEY, JSON.stringify({ manga: true }))
    const { host, press } = await render()
    await press(true)
    expect(social.asks).toEqual([{ kinds: ['started', 'watched', 'completed', 'read'] }])
    expect(host.querySelector('.posts a.link'), 'asked, not allowed yet: the line above says to allow it').toBeNull()
  })

  test("the picker offers 18+ first, then the search page's genres; a pick and a tag typed are chips, and a chip removes its own", async () => {
    social.installed = true
    social.state = { state: 'allowed', kinds: ['started', 'watched', 'completed'] }
    const { host } = await render()
    expect(host.querySelector('[data-setting="social-never"] .label')?.textContent).toBe('Never post titles tagged')
    await act(() => { picker(host).click() })
    const options = () => [...document.body.querySelectorAll<HTMLButtonElement>('[role="option"]')]
    expect(options().slice(0, 4).map(option => option.textContent)).toEqual(['18+', 'Action', 'Action & Adventure', 'Adventure'])
    await act(() => { options()[0]!.click() })
    const filter = document.body.querySelector<HTMLInputElement>('.filter input')!
    await act(() => {
      filter.value = 'Gore'
      filter.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(() => { options().find(option => option.textContent === 'Gore')!.click() })
    expect(stored.get(SOCIAL_NEVER_KEY)).toBe('["18+","Gore"]')
    expect(picker(host).textContent).toBe('18+, Gore')
    expect(chips(host)).toEqual([['18+', 'Remove 18+'], ['Gore', 'Remove Gore']])

    await act(() => { host.querySelector<HTMLButtonElement>('[aria-label="Remove 18+"]')!.click() })
    expect([chips(host), stored.get(SOCIAL_NEVER_KEY)]).toEqual([[['Gore', 'Remove Gore']], '["Gore"]'])
    await act(() => { host.querySelector<HTMLButtonElement>('[aria-label="Remove Gore"]')!.click() })
    expect([chips(host), stored.has(SOCIAL_NEVER_KEY), picker(host).textContent]).toEqual([[], false, 'None'])
  })

  // a pick kept on another site, or typed in another letter case, reads and acts as the entry offered here
  test('a pick reads as the genre it names, translated, and one in another letter case is the entry offered', async () => {
    social.installed = true
    social.state = { state: 'allowed', kinds: ['started', 'watched', 'completed'] }
    stored.set(SOCIAL_NEVER_KEY, '["sports","An Old Tag","adult","crime"]')
    const english = await render()
    expect(chips(english.host).map(([label]) => label)).toEqual(['Sports', 'An Old Tag', '18+', 'Crime'])
    await act(() => { picker(english.host).click() })
    const options = () => [...document.body.querySelectorAll<HTMLButtonElement>('[role="option"]')]
    const selected = options().filter(option => option.getAttribute('aria-selected') === 'true').map(option => option.textContent)
    expect(selected).toEqual(['18+', 'Crime', 'Sports', 'An Old Tag'])
    expect(options().map(option => option.textContent), 'no entry of its own for a spelling').not.toContain('sports')
    await act(() => { options().find(option => option.textContent === 'Sports')!.click() })
    expect(stored.get(SOCIAL_NEVER_KEY), 'the offered one unpicks it').toBe('["An Old Tag","18+","Crime"]')
    while (hosts.length) unmount(hosts.pop()!)

    // on anime.fkn.app, which offers AniList's genres alone, a pick of JustWatch's Crime reads one way in the list and on its chip
    await startLanguage({ language: 'de', languages: ['de-DE'] })
    setSite('anime')
    const german = await render()
    expect(chips(german.host).map(([label]) => label)).toEqual(['An Old Tag', 'Ab 18', 'Krimi'])
    await act(() => { picker(german.host).click() })
    expect(options().slice(-2).map(option => option.textContent), 'the picks offered nowhere here, in the list').toEqual(['An Old Tag', 'Krimi'])
    setSite('stub')
    await startLanguage({ language: 'en', languages: ['en-US'] })
  })

  // the owner's words were "Adult" or "18+"
  describe('the 18+ entry is found by the word Adult', () => {
    afterAll(() => startLanguage({ language: 'en', languages: ['en-US'] }))
    const search = async (host: HTMLElement, term: string) => {
      const filter = document.body.querySelector<HTMLInputElement>('.filter input')!
      await act(() => {
        filter.value = term
        filter.dispatchEvent(new Event('input', { bubbles: true }))
      })
      return [...document.body.querySelectorAll<HTMLButtonElement>('[role="option"]')].map(option => option.textContent)
    }

    test("in English, in any letter case, and in the language's own word, with no typed pick offered beside it", async () => {
      social.installed = true
      social.state = { state: 'allowed', kinds: ['started', 'watched', 'completed'] }
      const english = await render()
      await act(() => { picker(english.host).click() })
      for (const term of ['adult', 'ADULT', 'Adu']) expect(await search(english.host, term), term).toEqual(term === 'Adu' ? ['Adu', '18+'] : ['18+'])
      while (hosts.length) unmount(hosts.pop()!)

      await startLanguage({ language: 'de', languages: ['de-DE'] })
      const german = await render()
      await act(() => { picker(german.host).click() })
      for (const term of ['erwachsene', 'Adult']) expect(await search(german.host, term), term).toEqual(['Ab 18'])
    })
  })
})

describe('Share live activity on Social', () => {
  const liveElements = (host: HTMLElement) => {
    const group = host.querySelector('[data-setting="social-live"]')!
    const toggle = group.querySelector<HTMLInputElement>('input[role="switch"]')!
    return {
      toggle,
      on: () => (toggle.checked as boolean | undefined) ?? toggle.hasAttribute('checked'),
      press: async (on: boolean) => {
        await act(() => {
          Object.assign(toggle, { checked: on })
          toggle.dispatchEvent(new Event('change', { bubbles: true }))
        })
        await settle()
      },
      line: () => [...group.querySelectorAll('.line')].map(node => [node.tagName, node.textContent, node.getAttribute('href')]),
    }
  }

  test('shown off when not installed, installs Social only when pressed on, and stops cleanly when turned off', async () => {
    const { host } = await render()
    const live = liveElements(host)
    expect(live.toggle.closest('label')!.textContent).toBe('Share live activity on Social')
    expect([live.on(), live.line(), social.installs, social.liveAsks]).toEqual([false, [], 0, 0])

    await live.press(true)
    expect([social.installs, social.liveAsks]).toEqual([1, 1])
    expect([live.on(), live.line()]).toEqual([true, [['A', 'Allow it on Social.', 'https://social.fkn.app/']]])

    social.liveState = { state: 'allowed' }
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    await settle()
    expect([live.on(), live.line()]).toEqual([true, []])

    await live.press(false)
    expect([social.liveStops, live.on()]).toEqual([1, false])
  })

  test('shows refusal lines independently from Post to Social', async () => {
    social.installed = true
    social.state = { state: 'allowed', kinds: ['started', 'watched', 'completed'] }
    for (const [state, shown] of [
      ['no-name', ['A', 'Pick a name on Social first.', 'https://social.fkn.app/']],
      ['locked', ['P', "The FKN account's storage is locked on this device", null]],
      ['unavailable', ['P', 'Social is not available right now. Try again later.', null]],
    ] as const) {
      social.liveState = { state }
      const { host, on } = await render()
      const live = liveElements(host)
      expect([on(), live.on(), live.line()], state).toEqual([true, false, [shown]])
    }
  })

  // Social refuses for the account whatever was asked: no name, a locked key, or Social out of reach
  test('a refusal of both reads once, under Post to Social, and each switch asked keeps its own line', async () => {
    social.installed = true
    for (const state of ['no-name', 'locked', 'unavailable']) {
      social.state = { state }
      social.liveState = { state }
      const { host, line } = await render()
      expect([line().length, liveElements(host).line()], state).toEqual([1, []])
      expect(host.querySelector('[data-setting="social"] .line'), state).not.toBeNull()
    }
    social.state = { state: 'asked' }
    social.liveState = { state: 'asked' }
    const { host, line } = await render()
    expect([line().length, liveElements(host).line()]).toEqual([2, [['A', 'Allow it on Social.', 'https://social.fkn.app/']]])
  })
})
