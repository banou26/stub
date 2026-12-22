// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from './dom'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

vi.mock('../../../src/worker', () => ({ selectRemoteRelease: vi.fn(() => new Promise(() => {})) }))
vi.mock('@fkn/lib', async original => ({ ...await original<object>(), packages: { show: vi.fn(async () => ({ hide: () => {} })), hide: vi.fn(async () => {}) } }))

const { default: SourceSelector, SourceLink, AccessTag } = await import('../../../src/components/source-selector')
const { selectRemoteRelease } = await import('../../../src/worker')
const { HIDDEN_ICONS_KEY, setIconShown } = await import('../../../src/sources/hidden-icons')
const { startLanguage } = await import('../../../src/i18n')

const hosts: HTMLElement[] = []
afterEach(() => { while (hosts.length) unmount(hosts.pop()!) })

test('only the paid source with a confirmed missing subscription says No plan, and the badge follows sign-in', async () => {
  const { siteStatuses } = await import('../../../src/tracking/site-status')
  const host = mount(withIntl(<>
    <AccessTag origin="cr" access="paid"/>
    <AccessTag origin="amazon" access="paid"/>
    <AccessTag origin="cr" access="account"/>
  </>))
  hosts.push(host)
  const labels = () => [...host.querySelectorAll('.access')].map(el => el.textContent)
  expect(labels()).toEqual(['Premium', 'Premium', 'Account'])
  act(() => siteStatuses.record('crunchyroll', 'no-plan'))
  expect(labels()).toEqual(['No plan', 'Premium', 'Account'])
  act(() => siteStatuses.record('crunchyroll', 'signed-in'))
  expect(labels()).toEqual(['Premium', 'Premium', 'Account'])
})

const release = (uri: string) => ({ uri, label: uri, href: `/watch/m/e/${uri}`, external: false, active: false })
const sources = [
  { id: 'nf', name: 'Netflix', href: '/watch/m/e/nf:81', external: false, active: false },
  { id: 'hulu', name: 'Hulu', href: 'https://www.hulu.com/watch/1', external: true, active: false },
  { id: 'extsrc', name: 'ExtSource', href: '/watch/m/e/extsrc:a', external: false, active: false, releases: [release('extsrc:a'), release('extsrc:b')] },
]

const selector = (props: Partial<Parameters<typeof SourceSelector>[0]> = {}) => {
  const location = memoryLocation({ path: '/watch/m/e/cr:1', record: true })
  const host = mount(withIntl(<Router hook={location.hook}><SourceSelector sources={sources} {...props}/></Router>))
  hosts.push(host)
  const click = (selector: string) => {
    const event = Object.assign(new Event('click', { bubbles: true, cancelable: true }), { button: 0 })
    act(() => { host.querySelector(selector)!.dispatchEvent(event) })
    return event.defaultPrevented
  }
  return { host, location, click }
}

test('only Stub watch and read destinations are links, including in new-tab mode', () => {
  const { hook } = memoryLocation({ path: '/' })
  for (const openInNewTab of [true, false]) {
    const local = ['/watch/m/e/cr:81', '/read/ag:(anilist:2)', '/read/ag:(anilist:2)/webtoon:en.1-5']
    const offers = [undefined, 'https://tubitv.com/movies/123', '//other.example/watch', 'https://bad.example/read/2', '/settings', ...local]
    const host = mount(withIntl(
      <Router hook={hook}>
        {offers.map((href, i) => <SourceLink key={i} className="test" external={false} href={href} openInNewTab={openInNewTab}>A</SourceLink>)}
        <SourceLink className="test" href="/watch/m/e/hulu:1" external openInNewTab={openInNewTab}>B</SourceLink>
      </Router>,
    ))
    hosts.push(host)
    expect([...host.querySelectorAll('a')].map(a => [a.getAttribute('href'), a.getAttribute('target')]))
      .toEqual(local.map(href => [href, openInNewTab ? '_blank' : null]))
    expect(host.querySelectorAll('span.test:not([href]):not([target])')).toHaveLength(6)
  }
})

// a full load restarts the worker, and with it the Netflix match the click came from (Frieren, 2026-10-12)
test('picking a source in stub is a client side navigation', () => {
  const { host, location, click } = selector()
  expect(click('a[title="Netflix"]')).toBe(true)
  expect(location.history.at(-1)).toBe('/watch/m/e/nf:81')
  expect(host.querySelector('[title="Hulu"]')?.hasAttribute('href')).toBe(false)
})

test('picking one of a source\'s releases is a client side navigation', () => {
  const { location, click } = selector()
  click('button[title="2 releases on ExtSource"]')
  expect(click('a[title="extsrc:b"]')).toBe(true)
  expect(location.history.at(-1)).toBe('/watch/m/e/extsrc:b')
})

test('picking a compact source icon is a client side navigation', () => {
  const { location, click } = selector({ compact: true })
  expect(click('a[title="Watch on Netflix"]')).toBe(true)
  expect(location.history.at(-1)).toBe('/watch/m/e/nf:81')
})

const names = (host: HTMLElement) => [...host.querySelectorAll('.list > .source')].map(source => source.querySelector('.name')?.textContent)

test('a film\'s buttons are the watch page\'s, with no label', () => {
  const watch = selector().host
  const film = selector({ film: true }).host
  expect([...film.firstElementChild!.classList].filter(name => name !== 'film'), 'the same styles').toEqual([...watch.firstElementChild!.classList])
  for (const name of ['Netflix', 'Hulu']) expect(film.querySelector(`[title="${name}"]`)?.outerHTML).toBe(watch.querySelector(`[title="${name}"]`)?.outerHTML)
  expect(film.querySelector('a[title="Netflix"] .play')?.textContent, 'the control: plays in stub').toBe('▶')
  expect(film.querySelector('[title="Hulu"] .ext, [title="Hulu"] .play'), 'no playback or external link arrow').toBeNull()
  expect(watch.querySelector('.label')?.textContent, 'the control: the watch page names them').toBe('Watch on')
  expect(film.querySelector('.label')).toBeNull()
})

test('a film names every source, and a compact row can reveal and fold its remaining sources', () => {
  const six = ['Netflix', 'Hulu', 'Tubi', 'Plex', 'Hoopla', 'HIDIVE'].map((name, index) =>
    ({ id: name.toLowerCase(), name, href: `https://${name.toLowerCase()}.example/${index}`, external: true, active: false }))
  const { host, click, location } = selector({ sources: six, compact: true })
  expect(host.querySelectorAll('.src')).toHaveLength(5)
  const toggle = host.querySelector('button')!
  expect(toggle?.textContent).toBe('+1 source')
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  click('button')
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect([...host.querySelectorAll('.src')].map(node => node.getAttribute('title'))).toEqual(six.map(source => source.name))
  expect(host.querySelectorAll('a')).toHaveLength(0)
  click('button')
  expect(host.querySelectorAll('.src')).toHaveLength(5)
  expect(location.history).toEqual(['/watch/m/e/cr:1'])
  expect(names(selector({ sources: six, film: true }).host)).toEqual(six.map(source => source.name))
})

test('a film\'s source with several releases shows how many and opens the watch page, where the watch page offers the pick', () => {
  const { host, location, click } = selector({ film: true })
  const extSrc = host.querySelector('a.source[href="/watch/m/e/extsrc:a"]')
  expect(extSrc?.querySelector('.count')?.textContent).toBe('2')
  expect(extSrc?.getAttribute('target')).toBeNull()
  expect(host.querySelector('button'), 'no pick here').toBeNull()
  expect(selector().host.querySelector('button[title="2 releases on ExtSource"] .count')?.textContent, 'the control: the watch page\'s pick').toBe('2')
  expect(click('a.source[href="/watch/m/e/extsrc:a"]')).toBe(true)
  expect(location.history.at(-1)).toBe('/watch/m/e/extsrc:a')
})

test('a film\'s button for a source in stub is a client side navigation, and an unplayable service has no action', () => {
  const { host, location, click } = selector({ film: true })
  expect(click('a.source[href="/watch/m/e/nf:81"]')).toBe(true)
  expect(location.history.at(-1)).toBe('/watch/m/e/nf:81')
  expect(host.querySelector('span.source[title="Hulu"]')).not.toBeNull()
  expect(host.querySelector('a[href^="https:"], [target="_blank"]')).toBeNull()
})

test('a film\'s buttons hold one placeholder while sources may still land, and draw nothing once none came', () => {
  const held = selector({ sources: [], film: true, pending: true }).host
  expect(held.querySelectorAll('.list > .pending')).toHaveLength(1)
  expect(selector({ sources: [], film: true }).host.innerHTML).toBe('')
  expect(selector({ film: true, pending: true }).host.querySelector('.pending'), 'sources replace it').toBeNull()
})

// HOR-1011: the watch page's card shows the source's picture and what its stream offers
const detailedNetflix = {
  ...sources[0]!,
  thumbnails: [{ url: 'https://img.example/nf.jpg' }, { url: 'https://img.example/episode.jpg' }],
  videoQualities: ['4K', 'Dolby Vision'],
  audioQualities: ['5.1'],
  audioLanguages: ['ja-JP', 'en-US', 'es-419', 'es-ES', 'pt-BR'],
  subtitleLanguages: ['en'],
}
const card = (host: HTMLElement, name: string) => host.querySelector(`[title="${name}"]`)!
const lines = (element: Element) => [...element.querySelectorAll('.languages')].map(line => [line.textContent, line.getAttribute('title')])

test('a source\'s card on the watch page shows its picture, its quality and its languages by name', () => {
  const { host } = selector({ sources: [detailedNetflix, sources[1]!] })
  const netflix = card(host, 'Netflix')
  expect(netflix.classList.contains('detailed')).toBe(true)
  expect(netflix.querySelector('img.thumbnail')?.getAttribute('src')).toBe('https://img.example/nf.jpg')
  expect([...netflix.querySelectorAll('.qualities > *')].map(chip => chip.textContent)).toEqual(['4K', 'Dolby Vision', '5.1'])
  expect(lines(netflix), 'every name, then how many past three; the region is not a language of its own').toEqual([
    ['AudioJapanese, English, Spanish, Portuguese+1', 'Audio: Japanese, English, Spanish, Portuguese'],
    ['SubtitlesEnglish', 'Subtitles: English'],
  ])
  expect(netflix.querySelector('.languages .rest')?.textContent, 'past three apart, for a card that shows three').toBe(', Portuguese')
  const more = netflix.querySelector('.languages .more')
  expect(more?.textContent, 'the count apart from the names a narrow card cuts').toBe('+1')
  expect(more?.getAttribute('aria-hidden'), 'and not read out over the names it stands for').toBe('true')
  expect(netflix.querySelectorAll('.rest, .more'), 'none for a line of three or fewer').toHaveLength(2)
  expect(netflix.querySelector('.head .name')?.textContent, 'its usual row, under the picture').toBe('Netflix')

  const hulu = card(host, 'Hulu')
  expect(hulu.classList.contains('detailed'), 'the control: a source that says nothing keeps its row alone').toBe(false)
  expect(hulu.querySelector('img, .qualities, .languages')).toBeNull()
})

test('a card names each language in English by its language subtag, a code Intl cannot read as the source wrote it, and how many past three', () => {
  const tags = ['ja-JP', 'en-US', 'fr-FR', 'de', 'it', 'ru-RU', 'ko', 'zh-Hans', 'zh-TW', 'pt-BR', 'es-419', 'tr', 'pl', 'ar', 'he', 'iw', 'xx', 'x!-1', 'JA']
  const names = ['Japanese', 'English', 'French', 'German', 'Italian', 'Russian', 'Korean', 'Chinese', 'Portuguese', 'Spanish', 'Turkish', 'Polish', 'Arabic', 'Hebrew', 'xx', 'x!-1']
  const { host } = selector({ sources: [{ ...sources[0]!, audioLanguages: tags, subtitleLanguages: ['ja', 'en', 'fr'] }] })
  const [audio, subtitles] = card(host, 'Netflix').querySelectorAll('.languages')
  expect(audio?.getAttribute('title')).toBe(`Audio: ${names.join(', ')}`)
  expect(audio?.querySelector('.names')?.textContent).toBe(`Japanese, English, French, ${names.slice(3).join(', ')}`)
  expect(audio?.querySelector('.rest')?.textContent).toBe(`, ${names.slice(3).join(', ')}`)
  expect(audio?.querySelector('.more')?.textContent).toBe('+13')
  expect([subtitles?.textContent, subtitles?.getAttribute('title')]).toEqual(['SubtitlesJapanese, English, French', 'Subtitles: Japanese, English, French'])
})

// a release saying Multi-Subs or MULTi carries `mul`, which Chrome 156 names 'mul' where Node names it
test('a card names several unlisted languages in the viewer\'s language where the browser has no name for them', async () => {
  const of: (this: Intl.DisplayNames, code: string) => string | undefined = Reflect.get(Intl.DisplayNames.prototype, 'of')
  const chrome = vi.spyOn(Intl.DisplayNames.prototype, 'of').mockImplementation(function (this: Intl.DisplayNames, code: string) {
    return code === 'mul' ? code : of.call(this, code)
  })
  const titles = () => [...card(selector({ sources: [{ ...sources[0]!, audioLanguages: ['ja', 'en'], subtitleLanguages: ['mul'] }] }).host, 'Netflix')
    .querySelectorAll('.languages')].map(line => line.getAttribute('title'))
  try {
    expect(titles()).toEqual(['Audio: Japanese, English', 'Subtitles: Multiple languages'])
    await startLanguage({ language: 'de', languages: ['de-DE'] })
    expect(titles()).toEqual(['Audio: Japanisch und Englisch', 'Untertitel: Mehrere Sprachen'])
  } finally {
    chrome.mockRestore()
    await startLanguage({ language: 'en', languages: ['en-US'] })
  }
})

test('in German, a card names its languages in German, joined as German joins them, its rest after the third, and its releases', async () => {
  try {
    await startLanguage({ language: 'de', languages: ['de-DE'] })
    const { host } = selector({ sources: [{ ...sources[0]!, audioLanguages: ['ja', 'en', 'fr', 'de', 'it'], subtitleLanguages: ['ja', 'en'] }, sources[2]!] })
    const [audio, subtitles] = card(host, 'Netflix').querySelectorAll('.languages')
    expect(audio?.getAttribute('title')).toBe('Audio: Japanisch, Englisch, Französisch, Deutsch und Italienisch')
    expect([audio?.querySelector('.names')?.textContent, audio?.querySelector('.rest')?.textContent, audio?.querySelector('.more')?.textContent])
      .toEqual(['Japanisch, Englisch, Französisch, Deutsch und Italienisch', ', Deutsch und Italienisch', '+2'])
    expect([subtitles?.textContent, subtitles?.querySelector('.rest')]).toEqual(['UntertitelJapanisch und Englisch', null])
    expect(host.querySelector('.label')?.textContent).toBe('Ansehen auf')
    expect(host.querySelector('button.source')?.getAttribute('title')).toBe('2 Releases auf ExtSource')
  } finally {
    await startLanguage({ language: 'en', languages: ['en-US'] })
  }
})

test('a card draws nothing for a fact its source did not give', () => {
  const { host } = selector({ sources: [{ ...sources[0]!, thumbnails: [{ url: 'https://img.example/episode.jpg' }] }] })
  const netflix = card(host, 'Netflix')
  expect(netflix.querySelector('img.thumbnail'), 'the control: a card').not.toBeNull()
  expect(netflix.querySelector('.qualities, .languages')).toBeNull()
  expect(netflix.textContent).toBe('NNetflix▶')
})

test('a card\'s picture that fails to load gives way to the next, and to none once every one has', () => {
  const { host } = selector({ sources: [detailedNetflix] })
  const picture = () => card(host, 'Netflix').querySelector('img.thumbnail')
  act(() => { picture()!.dispatchEvent(new Event('error')) })
  expect(picture()?.getAttribute('src')).toBe('https://img.example/episode.jpg')
  act(() => { picture()!.dispatchEvent(new Event('error')) })
  expect(picture()).toBeNull()
  expect(card(host, 'Netflix').querySelector('.qualities'), 'what it says stays').not.toBeNull()
})

test('a source with several releases shows the facts it was given beside its count', () => {
  const extSrc = { ...sources[2]!, videoQualities: ['1080p', 'HEVC'], thumbnails: [{ url: 'https://img.example/episode.jpg' }] }
  const button = card(selector({ sources: [extSrc] }).host, '2 releases on ExtSource')
  expect(button.classList.contains('detailed')).toBe(true)
  expect([...button.querySelectorAll('.head .count, .qualities > *')].map(chip => chip.textContent)).toEqual(['2', '1080p', 'HEVC'])
})

test('a film\'s buttons and the compact icons leave a source\'s details out', () => {
  const detailedSources = [detailedNetflix, sources[1]!]
  const film = selector({ sources: detailedSources, film: true }).host
  expect(film.querySelector('.detailed, img, .qualities, .languages')).toBeNull()
  expect(card(film, 'Netflix').outerHTML, 'as a source that says nothing').toBe(card(selector({ sources, film: true }).host, 'Netflix').outerHTML)
  const compact = selector({ sources: detailedSources, compact: true }).host
  expect(compact.innerHTML).toBe(selector({ sources: [sources[0]!, sources[1]!], compact: true }).host.innerHTML)
})

describe('a hidden source icon', () => {
  const stored = new Map<string, string>()
  beforeEach(() => {
    stored.clear()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => { stored.set(key, value) },
      removeItem: (key: string) => { stored.delete(key) },
    })
    // another tab's change arrives as a storage event on this page's window, and node's globalThis has no listeners
    vi.stubGlobal('addEventListener', window.addEventListener.bind(window))
    vi.stubGlobal('removeEventListener', window.removeEventListener.bind(window))
  })
  afterEach(() => { vi.unstubAllGlobals() })

  test('hidden icons are excluded from the overflow count, and expanded links retain new-tab behavior', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      id: 'src' + i, name: 'Source ' + i, href: '/watch/m/e/src' + i, active: false, external: false,
    }))
    setIconShown('src0', false)
    const { host, click } = selector({ sources: many, compact: true, openInNewTab: true })
    expect(host.querySelector('button')?.textContent).toBe('+6 sources')
    click('button')
    expect(host.querySelectorAll('a')).toHaveLength(11)
    expect(host.querySelector('a[href$="src0"]')).toBeNull()
    expect(host.querySelector('a[href$="src11"]')?.getAttribute('target')).toBe('_blank')
    act(() => { for (let i = 1; i <= 6; i++) setIconShown('src' + i, false) })
    expect(host.querySelectorAll('.src')).toHaveLength(5)
    expect(host.querySelector('button')).toBeNull()
  })

  test('leaves the compact row on screen, from this tab or another, and stays in the full list', () => {
    const compact = selector({ compact: true }).host
    const full = selector().host
    const netflix = () => compact.querySelector('a[title="Watch on Netflix"]')
    expect(netflix(), 'the control: shown before it is hidden').not.toBeNull()
    act(() => setIconShown('nf', false))
    expect(netflix()).toBeNull()
    expect(compact.querySelector('span[title="Hulu"]')).not.toBeNull()
    expect(full.querySelector('a[title="Netflix"]'), 'still offered where a source is picked').not.toBeNull()
    stored.delete(HIDDEN_ICONS_KEY)
    act(() => { window.dispatchEvent(Object.assign(new Event('storage'), { key: HIDDEN_ICONS_KEY })) })
    expect(netflix(), 'shown again by another tab').not.toBeNull()
  })

  test('draws no button for a film', () => {
    const { host } = selector({ film: true })
    expect(names(host), 'the control: drawn while shown').toEqual(['Netflix', 'Hulu', 'ExtSource'])
    act(() => setIconShown('nf', false))
    expect(names(host)).toEqual(['Hulu', 'ExtSource'])
  })
})

// STUB-351: a source's own picker marks the release the watch page plays
describe('a source\'s own picker', () => {
  // the picker listens for Escape on the window, which node does not have
  beforeEach(() => {
    vi.stubGlobal('addEventListener', () => {})
    vi.stubGlobal('removeEventListener', () => {})
  })
  afterEach(() => {
    while (hosts.length) unmount(hosts.pop()!)
    vi.unstubAllGlobals()
  })

  const open = async (playing?: string) => {
    const uris = ['extsrc:a', 'extsrc:b', 'extsrc:c']
    const extSrc = { ...sources[2]!, picker: { pluginUri: 'https:plugin.spec.test' }, releases: uris.map(uri => ({ ...release(uri), active: uri === playing })) }
    selector({ sources: [extSrc] }).click('button[title="3 releases on ExtSource"]')
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(selectRemoteRelease).toHaveBeenCalledTimes(1)
    return vi.mocked(selectRemoteRelease).mock.calls[0]
  }
  beforeEach(() => { vi.mocked(selectRemoteRelease).mockClear() })

  test('is handed the release playing', async () => {
    expect(await open('extsrc:b')).toEqual(['extsrc', ['extsrc:a', 'extsrc:b', 'extsrc:c'], 'extsrc:b'])
  })

  test('is handed none with none of the source\'s releases playing', async () => {
    expect(await open()).toEqual(['extsrc', ['extsrc:a', 'extsrc:b', 'extsrc:c'], undefined])
  })
})

test('stub\'s own list of a source\'s releases marks the one playing as current, and none when none plays', () => {
  const current = (host: HTMLElement) => [...host.querySelectorAll('[aria-current]')].map(node => [node.getAttribute('title'), node.getAttribute('aria-current')])
  const playing = [{ ...sources[0]!, active: true }, { ...sources[2]!, active: true, releases: [release('extsrc:a'), { ...release('extsrc:b'), active: true }] }]
  expect(current(selector({ sources: playing }).host)).toEqual([['Netflix', 'true'], ['2 releases on ExtSource', 'true'], ['extsrc:b', 'true']])

  const { host, click } = selector()
  click('button[title="2 releases on ExtSource"]')
  expect(host.querySelectorAll('.release')).toHaveLength(2)
  expect(current(host)).toEqual([])
})
