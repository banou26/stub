// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from '../components/dom'

import { act } from 'preact/test-utils'
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import { NO_SOCIAL_ACCESS as NOTHING } from '../../social-access'

// lucide-react is CommonJS and requires react under node; no behaviour here
vi.mock('lucide-react', () => Object.fromEntries(['Check', 'ChevronDown', 'Search', 'X'].map(name => [name, () => null])))

// STUB-58 (publish what you watch to your Social profile): Settings, Tracking holds the switch that asks
// Social to take stub's posts, and says where the viewer stands there. Social's package is faked behind fkn.app's
// broker: `installed` says whether stub installed it, `access` what it answers, `down` makes each call throw, and a read
// of where the viewer stands answers once `answered` settles. An ask is recorded as Social records it: posts asked
// until the viewer allows them, and for an app allowed to post, the kinds it lacks asked beside the ones it keeps.
// As Social's package, each watch the page opens reads at once, then is told each change: an ask or a stop at once, and
// one made on Social (`social.tell()`, after a write of `access`), which a write alone is until Social tells it, as
// one made on another device is for up to a minute. `reads` counts the page's own reads, never a watch's.
// Social's popup is `window.open`, which `opened` records and which opens nothing, as a browser blocking it.

type Access = import('@banou/social').Access
type Ready = Extract<Access, { ready: true }>

const social = vi.hoisted(() => {
  const state = {
    installed: false,
    down: false,
    access: { ready: false, reason: 'unavailable' } as Access,
    installs: 0,
    reads: 0,
    asks: [] as object[],
    stops: [] as string[][],
    answered: Promise.resolve(),
    watches: new Set<(access: Access) => void>(),
    close: () => {},
    tell: () => { for (const watch of state.watches) watch(state.access) },
  }
  return state
})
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
        access: async () => {
          if (social.down) throw new Error('down')
          await social.answered
          social.reads++
          return social.access
        },
        // told what it was not told last, a turn later, as over the connection
        watch: async (told: (access: Access) => void) => {
          if (social.down) throw new Error('down')
          let last = ''
          const watch = (now: Access) => {
            const said = JSON.stringify(now)
            if (said === last) return
            last = said
            queueMicrotask(() => told(now))
          }
          social.watches.add(watch)
          void social.answered.then(() => { if (social.watches.has(watch)) watch(social.access) })
          return async () => { social.watches.delete(watch) }
        },
        ask: async (want: { posts?: Ready['posts'], activity?: true }) => {
          if (social.down) throw new Error('down')
          social.asks.push(want)
          const now = social.access as Ready
          const asked = new Set(now.asked)
          if (want.posts?.some(kind => !now.posts.includes(kind))) asked.add('posts')
          if (want.activity && !now.activity) asked.add('activity')
          social.access = { ...now, asked: [...asked] }
          social.tell()
          return social.access
        },
        stop: async (what: string[]) => {
          social.stops.push(what)
          const now = social.access as Ready
          social.access = {
            ...now,
            ...what.includes('posts') ? { posts: [] } : {},
            ...what.includes('activity') ? { activity: false } : {},
            ...what.includes('friendLinks') ? { friendLinks: [] } : {},
            asked: now.asked.filter(one => !what.includes(one)),
          }
          social.tell()
          return social.access
        },
      },
      // open until the test ends it, as @fkn/lib's closed is until the package goes
      closed: new Promise<void>(resolve => { social.close = resolve }),
    }
  },
}))

const { TrackingSection } = await import('../../../src/router/settings/tracking')
const { SOCIAL_CATEGORIES_KEY, SOCIAL_NEVER_KEY } = await import('../../../src/social/choices')
const { startLanguage } = await import('../../../src/i18n')
const { setSite } = await import('../../../src/site')

const VIDEOS: Ready = { ...NOTHING, posts: ['started', 'watched', 'completed'] }

// the settings that follow the account, where the switches under Post to FKN Social and the picks are kept
const stored = new Map<string, string>()
const opened = vi.fn((_url: string) => null)
beforeEach(() => {
  stored.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
    removeItem: (key: string) => { stored.delete(key) },
  })
  opened.mockClear()
  Object.assign(window, { open: opened })
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
})
afterEach(() => { vi.unstubAllGlobals() })

beforeEach(() => {
  // the one connection the page keeps ends, so each test connects afresh
  social.close()
  Object.assign(social, { installed: false, down: false, access: NOTHING, installs: 0, reads: 0, asks: [], stops: [], answered: Promise.resolve(), watches: new Set() })
})

const hosts: HTMLElement[] = []
afterEach(() => { while (hosts.length) unmount(hosts.pop()!) })

const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
const shown = () => act(async () => {
  document.dispatchEvent(new Event('visibilitychange'))
  await new Promise(resolve => setTimeout(resolve, 0))
})
/** Where each press opened Social's popup, by path. */
const popups = () => opened.mock.calls.map(([url]) => new URL(url).pathname)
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
    line: () => [...host.querySelectorAll('.line')].map(line => [line.tagName, line.textContent]),
  }
}

// Mutation: wait for anything before asking, and the browser opens no popup outside the click.
test('shown, it reads off and installs nothing; only a press installs Social and opens it on the ask for the three kinds, in the click', async () => {
  const { toggle, on, line } = await render()
  expect(toggle.closest('label')!.textContent).toBe('Post to FKN Social')
  expect([on(), line()]).toEqual([false, []])
  await shown()
  expect([social.installs, social.asks, popups()]).toEqual([0, [], []])

  act(() => {
    Object.assign(toggle, { checked: true })
    toggle.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(popups(), 'opened in the click').toEqual(['/embed/apps'])
  await settle()
  expect([social.installs, social.asks]).toEqual([1, [{ posts: ['started', 'watched', 'completed'] }]])
  expect([on(), line()]).toEqual([true, [['BUTTON', 'Allow it on Social.']]])
})

test('reads where the viewer stands each time it is shown or comes back into view, asking nothing', async () => {
  social.installed = true
  social.access = { ...NOTHING, asked: ['posts'] }
  const { on, line } = await render()
  expect([on(), line()]).toEqual([true, [['BUTTON', 'Allow it on Social.']]])
  // a change Social has not told yet, as one made on another device for up to a minute
  social.access = VIDEOS
  await shown()
  expect([on(), line(), social.reads, social.asks]).toEqual([true, [], 2, []])
})

test("the line under an ask opens Social on stub's asks, in the click", async () => {
  social.installed = true
  social.access = { ...NOTHING, asked: ['posts'] }
  const { host } = await render()
  act(() => { host.querySelector<HTMLButtonElement>('.line')!.click() })
  expect(popups()).toEqual(['/embed/apps'])
  await settle()
  expect(social.asks).toEqual([])
})

test('Social not ready reads the one thing that fixes it, with the switch off, and Social set up first opens it', async () => {
  const lines: [Exclude<Access, Ready>['reason'], string[]][] = [
    ['setup', ['BUTTON', 'Pick a name on Social first.']],
    ['locked', ['P', "The FKN account's storage is locked on this device"]],
    ['signed-out', ['P', 'Sign in to an FKN account first']],
    ['unavailable', ['P', 'Social is not available right now. Try again later.']],
  ]
  social.installed = true
  for (const [reason, line] of lines) {
    social.access = { ready: false, reason }
    const rendered = await render()
    expect([rendered.on(), rendered.line()], reason).toEqual([false, [line]])
  }
  expect(social.asks).toEqual([])

  social.access = { ready: false, reason: 'setup' }
  const { host } = await render()
  act(() => { host.querySelector<HTMLButtonElement>('button.line')!.click() })
  expect(popups(), "Social's own pick of what to set up").toEqual(['/embed'])
})

test('turning it off stops the posts', async () => {
  social.installed = true
  social.access = VIDEOS
  const { on, press } = await render()
  expect(on()).toBe(true)
  await press(false)
  expect([social.stops, social.asks, popups(), on()]).toEqual([[['posts']], [], [], false])
})

describe('post categories and shared exclusions', () => {
  const CATEGORIES = ['Anime', 'Series', 'Movies', 'Manga', 'Webtoons']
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

  test('categories show under Post to FKN Social only when on or asked, in order with their defaults', async () => {
    social.installed = true
    for (const access of [NOTHING, { ready: false, reason: 'unavailable' }, { ready: false, reason: 'locked' }] as Access[]) {
      social.access = access
      const { host } = await render()
      expect([host.querySelector('.posts'), host.querySelector('[data-setting="social-never"]')], JSON.stringify(access)).toEqual([null, null])
    }
    for (const access of [VIDEOS, { ...NOTHING, asked: ['posts'] }] as Access[]) {
      social.access = access
      const { host } = await render()
      expect(switches(host), JSON.stringify(access)).toEqual(CATEGORIES.map((name, at) => [name, at < 3]))
      expect(picker(host).textContent, 'nothing picked').toBe('None')
      expect(chips(host)).toEqual([])
    }
  })

  test('neither switch reads as off while Social is loading, then both reflect the first answer', async () => {
    social.installed = true
    social.access = { ...VIDEOS, activity: true }
    let answer = () => {}
    social.answered = new Promise<void>(resolve => { answer = resolve })
    const { host } = await render()
    expect(host.querySelector('[role="switch"], .posts, [data-setting="social-never"]')).toBeNull()
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Loading...')
    answer()
    await settle()
    expect(host.querySelector('[role="status"]')).toBeNull()
    const toggles = [...host.querySelectorAll<HTMLInputElement>('[data-setting="social"] > label input, [data-setting="social-live"] > label input')]
    expect(toggles.map(input => (input.checked as boolean | undefined) ?? input.hasAttribute('checked'))).toEqual([true, true])
    expect(switches(host)).toHaveLength(5)
    expect([social.installs, social.asks, social.stops]).toEqual([0, [], []])
  })

  test('one tag picker serves both switches, including when only live activity is asked or allowed', async () => {
    social.installed = true
    social.access = { ...NOTHING, asked: ['activity'] }
    stored.set(SOCIAL_NEVER_KEY, '["Gore"]')
    const { host } = await render()
    expect(host.querySelector('.posts')).toBeNull()
    expect(chips(host)).toEqual([['Gore', 'Remove Gore']])
    social.access = { ...NOTHING, activity: true }
    social.tell()
    await settle()
    await act(() => { host.querySelector<HTMLButtonElement>('[aria-label="Remove Gore"]')!.click() })
    expect(stored.has(SOCIAL_NEVER_KEY)).toBe(false)
    expect(picker(host).textContent).toBe('None')
    for (const access of [{ ...VIDEOS, activity: true }, VIDEOS]) {
      social.access = access
      social.tell()
      await settle()
      expect(host.querySelectorAll('[data-setting="social-never"]')).toHaveLength(1)
      expect(picker(host).closest('.group')).toBeNull()
    }
    social.access = NOTHING
    social.tell()
    await settle()
    expect(picker(host)).toBeNull()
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
    social.access = { ...NOTHING, posts: ['started', 'watched', 'read', 'completed'] }
    const { host } = await render()
    await flip(host, 'Series', false)
    await flip(host, 'Webtoons', true)
    expect(JSON.parse(stored.get(SOCIAL_CATEGORIES_KEY)!)).toEqual({ series: false, webtoons: true })
    expect(switches(host)).toEqual([['Anime', true], ['Series', false], ['Movies', true], ['Manga', false], ['Webtoons', true]])
    await flip(host, 'Series', true)
    await flip(host, 'Webtoons', false)
    expect(stored.has(SOCIAL_CATEGORIES_KEY)).toBe(false)
    expect(social.asks, 'Social allows every kind these post: a switch under it asks nothing').toEqual([])
    expect([host.querySelector('.posts .link'), popups()], 'and no line asks for anything').toEqual([null, []])
  })

  // Social shows the viewer a card each time an app asks for a kind it lacks, so stub asks on the press that needs it
  // and on no other
  test("a book's switch turned on asks Social for reads once, and a line says to allow them there until Social has", async () => {
    social.installed = true
    social.access = VIDEOS
    const { host, on } = await render()
    const line = () => host.querySelector<HTMLButtonElement>('.posts button.link')
    expect(line(), 'no book posted: nothing to allow').toBeNull()
    await flip(host, 'Series', false)
    await flip(host, 'Series', true)
    expect(social.asks, "a video's switch asks nothing").toEqual([])

    await flip(host, 'Manga', true)
    expect(popups(), "Social opened on stub's asks, in the click").toEqual(['/embed/apps'])
    await settle()
    expect(social.asks).toEqual([{ posts: ['started', 'watched', 'completed', 'read'] }])
    expect(line()?.textContent).toBe('Allow reading posts on Social.')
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

    // the viewer allowed reads on Social, which tells the open page itself (@banou/social 0.1.2): no return to it needed
    await flip(host, 'Webtoons', true)
    await settle()
    expect(social.asks).toHaveLength(2)
    social.access = { ...NOTHING, posts: ['started', 'watched', 'completed', 'read'] }
    social.tell()
    await settle()
    expect(line()).toBeNull()
    await flip(host, 'Manga', true)
    expect(social.asks, 'reads are allowed: another book switch asks nothing').toHaveLength(2)
  })

  // a book's switch turned on before stub posted reads, or while Social had only been asked: stub never asked for
  // them, so the line is where it does
  test("the line's own press asks Social for reads and opens it where its card waits, and Social out of reach then reads as such", async () => {
    social.installed = true
    social.access = VIDEOS
    stored.set(SOCIAL_CATEGORIES_KEY, JSON.stringify({ manga: true }))
    const { host, on, line: lines } = await render()
    const line = () => host.querySelector<HTMLButtonElement>('.posts button.link')!
    expect([line().textContent, social.asks], 'shown, and nothing asked by showing it').toEqual(['Allow reading posts on Social.', []])
    act(() => { line().click() })
    expect(popups(), 'in the click').toEqual(['/embed/apps'])
    await settle()
    expect(social.asks).toEqual([{ posts: ['started', 'watched', 'completed', 'read'] }])

    // what Social answers once its popup closed is what every listener is told
    social.down = true
    await act(() => { line().click() })
    await settle()
    expect([on(), lines()]).toEqual([false, [['P', 'Social is not available right now. Try again later.']]])
  })

  test("Post to FKN Social turned on with a book's switch already on asks for reads with the rest, in one card", async () => {
    stored.set(SOCIAL_CATEGORIES_KEY, JSON.stringify({ manga: true }))
    const { host, press } = await render()
    await press(true)
    expect([social.asks, popups()]).toEqual([[{ posts: ['started', 'watched', 'completed', 'read'] }], ['/embed/apps']])
    expect(host.querySelector('.posts .link'), 'asked, not allowed yet: the line above says to allow it').toBeNull()
  })

  test("the picker offers 18+ first, then the search page's genres; a pick and a tag typed are chips, and a chip removes its own", async () => {
    social.installed = true
    social.access = VIDEOS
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
    social.access = VIDEOS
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
      social.access = VIDEOS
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

describe('Share live activity', () => {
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
      line: () => [...group.querySelectorAll('.line')].map(node => [node.tagName, node.textContent]),
    }
  }

  test('Friends on Social follows the answer in Social, including a closed popup and a change on another device', async () => {
    social.installed = true
    const access = { ...VIDEOS, activity: true, shownToFriends: false }
    social.access = access
    const { host, on } = await render()
    const row = () => host.querySelector('[data-setting="social-live"] [role="group"][aria-label="Friends on Social"]')!
    const action = () => row().querySelector('button')!
    const status = () => row().querySelector('[role="status"]')!.textContent
    expect(row()?.textContent).toContain('Friends on Social')
    expect([status(), action().textContent, popups()]).toEqual(['Off', 'Turn on', []])
    act(() => { action().click() })
    expect(popups(), 'opened in the click').toEqual(['/embed/apps'])
    await settle()
    expect(status(), 'closed without changing Social').toBe('Off')
    expect(action().disabled).toBe(false)

    social.access = { ...access, shownToFriends: true } as Ready
    social.tell()
    await settle()
    expect([status(), action().textContent]).toEqual(['On', 'Change'])
    act(() => { action().click() })
    expect(popups()).toEqual(['/embed/apps', '/embed/apps'])
    await settle()
    expect([on(), liveElements(host).on(), social.asks, social.stops]).toEqual([true, true, [], []])
    await liveElements(host).press(false)
    expect(row()).toBeNull()
    expect(on()).toBe(true)
  })

  test('posts, pending access and older versions of Social never imply a friends setting', async () => {
    social.installed = true
    const allowed = { ...VIDEOS, activity: true, shownToFriends: true }
    social.access = allowed
    const { host } = await render()
    const row = () => host.querySelector('[aria-label="Friends on Social"]')
    for (const next of [
      { ...VIDEOS, activity: true },
      { ...allowed, shownToFriends: 'false' },
      { ...allowed, activity: false, asked: ['activity'] },
      { ready: false, reason: 'signed-out' },
    ] as Access[]) {
      social.access = allowed
      social.tell()
      await settle()
      expect(row()).not.toBeNull()
      social.access = next
      social.tell()
      await settle()
      expect(row()).toBeNull()
    }
    expect([popups(), social.asks, social.stops]).toEqual([[], [], []])
  })

  test('reading shared lists and showing friends the current episode are independent choices', async () => {
    social.installed = true
    const access = { ...VIDEOS, activity: true, shownToFriends: true }
    social.access = access
    const { host, on } = await render()
    const lists = host.querySelector<HTMLInputElement>('[data-setting="friend-lists"] input')
    const status = () => host.querySelector('[aria-label="Friends on Social"] [role="status"]')?.textContent
    expect(status()).toBe('On')
    const { social: client } = await import('@banou/social')
    if (!('friendLinks' in client)) {
      expect(lists).toBeNull()
      return
    }
    expect(lists).not.toBeNull()
    const checked = () => (lists!.checked as boolean | undefined) ?? lists!.hasAttribute('checked')
    const press = (enabled: boolean) => act(() => {
      Object.assign(lists!, { checked: enabled })
      lists!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(checked()).toBe(false)
    press(true)
    expect(popups()).toEqual(['/embed/apps'])
    await settle()
    const trackers = ['anilist.co', 'myanimelist.net', 'trakt.tv', 'app.trakt.tv']
    expect(social.asks).toEqual([{ friendLinks: trackers }])
    expect(checked(), 'closing the popup grants no profile access').toBe(false)
    const granted = { ...access, friendLinks: trackers }
    social.access = granted
    social.tell()
    await settle()
    expect([checked(), status(), on()]).toEqual([true, 'On', true])
    press(false)
    await settle()
    expect(social.stops).toEqual([['friendLinks']])
    expect([checked(), status(), on()]).toEqual([false, 'On', true])
    social.access = granted
    social.tell()
    await settle()
    await liveElements(host).press(false)
    expect([checked(), status(), on()]).toEqual([true, undefined, true])
  })

  test('party invites are a separate opt-in after Social permits live activity', async () => {
    social.installed = true
    const { host } = await render()
    const toggle = () => host.querySelector<HTMLInputElement>('[data-setting="discord-party"] input[role="switch"]')
    expect(toggle()).toBeNull()
    social.access = { ...NOTHING, activity: true }
    social.tell()
    await settle()
    expect(toggle()?.hasAttribute('checked')).toBe(false)
    expect(toggle()?.closest('label')?.textContent).toBe('Start watch parties and share invites in your live activity')
    await act(() => {
      Object.assign(toggle()!, { checked: true })
      toggle()!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(stored.get('stub.social.discord-party')).toBe('on')
    expect(social.asks).toEqual([])
    await liveElements(host).press(false)
    expect(toggle()).toBeNull()
    expect(stored.has('stub.social.discord-party')).toBe(false)
  })

  test('shown off when not installed, installs Social and opens it on the ask only when pressed on, and stops when turned off', async () => {
    const { host } = await render()
    const live = liveElements(host)
    expect(live.toggle.closest('label')!.textContent).toBe('Share live activity')
    expect([live.on(), live.line(), social.installs, social.asks]).toEqual([false, [], 0, []])

    act(() => {
      Object.assign(live.toggle, { checked: true })
      live.toggle.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(popups(), 'opened in the click').toEqual(['/embed/apps'])
    await settle()
    expect([social.installs, social.asks]).toEqual([1, [{ activity: true }]])
    expect([live.on(), live.line()]).toEqual([true, [['BUTTON', 'Allow it on Social.']]])

    act(() => { host.querySelector<HTMLButtonElement>('[data-setting="social-live"] .line')!.click() })
    expect(popups(), "its line opens Social on stub's asks").toEqual(['/embed/apps', '/embed/apps'])
    await settle()

    // allowed on Social, which tells the open page itself (@banou/social 0.1.2): no return to it needed
    social.access = { ...NOTHING, activity: true }
    social.tell()
    await settle()
    expect([live.on(), live.line()]).toEqual([true, []])

    await live.press(false)
    expect([social.stops, live.on()]).toEqual([[['activity']], false])
  })

  // Mutation: read Social's access once as the page shows, and an answer given on Social shows only once it is shown again.
  test('an Allow given on Social turns both switches on in the open page by itself, reading nothing, and a Stop there turns them off', async () => {
    social.installed = true
    const { host, on } = await render()
    const live = liveElements(host)
    expect([on(), live.on(), social.reads]).toEqual([false, false, 1])
    social.access = { ...VIDEOS, activity: true } as Access
    social.tell()
    await settle()
    expect([on(), live.on(), live.line(), social.reads], 'told, not read').toEqual([true, true, [], 1])
    social.access = NOTHING
    social.tell()
    await settle()
    expect([on(), live.on(), social.reads]).toEqual([false, false, 1])
  })

  test("its own ask reads its own line, apart from Post to FKN Social's", async () => {
    social.installed = true
    social.access = { ...VIDEOS, asked: ['activity'] } as Access
    const { host, on, line } = await render()
    const live = liveElements(host)
    expect([on(), live.on(), live.line(), line().length]).toEqual([true, true, [['BUTTON', 'Allow it on Social.']], 1])
  })

  // Social not ready is the account's, whatever was asked: it reads once, under Post to FKN Social
  test('Social not ready reads once, under Post to FKN Social, and each switch asked keeps its own line', async () => {
    social.installed = true
    for (const reason of ['setup', 'locked', 'signed-out', 'unavailable'] as const) {
      social.access = { ready: false, reason }
      const { host, line } = await render()
      expect([line().length, liveElements(host).line()], reason).toEqual([1, []])
      expect(host.querySelector('[data-setting="social"] .line'), reason).not.toBeNull()
    }
    social.access = { ...NOTHING, asked: ['posts', 'activity'] }
    const { host, line } = await render()
    expect([line().length, liveElements(host).line()]).toEqual([2, [['BUTTON', 'Allow it on Social.']]])
  })
})

describe('Discord connection in Tracking', () => {
  const share = (discord: string, activity = true): Access => ({
    ...VIDEOS, activity, integrations: { discord },
  } as Ready)

  test('an expired connection opens the repair screen in the click and a fresh grant clears the warning', async () => {
    social.installed = true
    social.access = share('expired')
    const { host, on } = await render()
    const row = () => host.querySelector<HTMLElement>('[data-discord-state]')
    expect(on()).toBe(true)
    expect(row()?.querySelector('[role="status"]')?.textContent).toBe('Sign-in expired')
    const repair = row()!.querySelector('button')!
    expect(repair.textContent).toBe('Reconnect')
    expect(popups()).toEqual([])
    act(() => { repair.click() })
    expect(popups()).toEqual(['/embed/integrations/discord'])
    await settle()
    expect(row()?.dataset.discordState).toBe('expired')
    social.access = share('connected')
    social.tell()
    await settle()
    expect(row()?.dataset.discordState).toBe('connected')
    expect(row()?.textContent).not.toContain('expired')
    expect(row()?.querySelector('button')?.textContent).toBe('Discord settings')
    expect([social.asks, social.stops]).toEqual([[], []])
  })

  test('paused and disconnected have distinct controls and do not change posting permissions', async () => {
    social.installed = true
    social.access = share('paused')
    const { host, on } = await render()
    const row = () => host.querySelector<HTMLElement>('[data-discord-state]')!
    expect(row()?.querySelector('[role="status"]')?.textContent).toBe('Paused')
    act(() => row().querySelector('button')!.click())
    expect(popups()).toEqual(['/embed/integrations'])
    await settle()
    social.access = share('disconnected')
    social.tell()
    await settle()
    expect(row().querySelector('button')?.textContent).toBe('Connect')
    act(() => row().querySelector('button')!.click())
    expect(popups()).toEqual(['/embed/integrations', '/embed/integrations/discord'])
    await settle()
    expect(on()).toBe(true)
    expect([social.asks, social.stops]).toEqual([[], []])
  })

  test('never assumes an expired connection before Social grants live activity or knows the state', async () => {
    social.installed = true
    social.access = share('expired', false)
    const { host } = await render()
    const row = () => host.querySelector('[data-discord-state]')
    expect(row()).toBeNull()
    for (const access of [{ ...VIDEOS, activity: true }, share('new-state'), { ready: false, reason: 'locked' }] as Access[]) {
      social.access = access
      social.tell()
      await settle()
      expect(row()).toBeNull()
    }
    expect(popups()).toEqual([])
  })

  test('uses the dedicated Discord shortcut when the Social client has it', async () => {
    const { openDiscord } = await import('../../../src/social/discord')
    const reconnect = vi.fn(async () => NOTHING)
    const setup = vi.fn(async () => NOTHING)
    const closed = openDiscord({ reconnect, setup }, 'expired')
    expect(reconnect).toHaveBeenCalledWith('discord')
    expect(setup).not.toHaveBeenCalled()
    await closed
  })
})
