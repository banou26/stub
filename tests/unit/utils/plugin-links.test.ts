import { describe, expect, test } from 'vite-plus/test'

import { comparablePluginUri, readPluginUris, withoutPluginUris, writePluginUris } from '../../../src/utils/plugin-links'

// These run on every navigation, so a throw or a non-idempotent write breaks routing, not just the query.

const BASE = 'https://stub.moe/media/anilist:108465'
const SRC_PLUGIN = 'npm:@banou/stub-plugin'
const DEV = 'localhost:4599'

describe('writePluginUris', () => {
  test('writes one readable list, even when the link used both earlier spellings', () => {
    const sources = ['https:stub.plugins.banou.dev', 'npm:@banou/stub-jellyfin']
    const expected = 'https://stub.moe/watch/a/b?t=42&plugins=https:stub.plugins.banou.dev,npm:@banou/stub-jellyfin#frag'
    const written = writePluginUris('/watch/a/b?plugin=old&t=42&plugins=another#frag', [...sources].reverse(), BASE)
    expect(written).toBe(expected)
    expect(readPluginUris(written)).toEqual(sources)
    expect(writePluginUris(written, [...sources, ...sources], BASE)).toBe(expected)
    expect(withoutPluginUris(written)).toBe('https://stub.moe/watch/a/b?t=42#frag')
  })

  test('reads the same sources once a page has written the address again, as FKN\'s app page does', () => {
    const sources = ['https:stub.plugins.banou.dev', 'npm:@banou/stub-jellyfin']
    const again = new URL(writePluginUris('/settings?t=42#sources', sources, BASE))
    again.search = new URLSearchParams(again.search).toString()
    expect(again.search).toContain('plugins=https%3Astub.plugins.banou.dev%2Cnpm%3A')
    expect(readPluginUris(again.href)).toEqual(sources)
  })

  test('a bare path picks up the registered plugins, which is what every <Link> hands over', () => {
    expect(writePluginUris('/search/mushoku', [SRC_PLUGIN], BASE))
      .toBe('https://stub.moe/search/mushoku?plugins=npm:@banou/stub-plugin')
  })

  test('the address is left readable rather than form-encoded', () => {
    const written = writePluginUris('/', [SRC_PLUGIN], BASE)
    expect(written).toContain('plugins=npm:@banou/stub-plugin')
    expect(written).not.toContain('%3A')
  })

  test('and still round-trips, which is the only thing the encoding has to guarantee', () => {
    for (const uri of [SRC_PLUGIN, DEV, 'https://stub.plugins.banou.dev', 'npm:a+b', 'npm:a&b=c', 'npm:a b']) {
      expect(readPluginUris(writePluginUris('/', [uri], BASE))).toEqual([uri])
    }
  })

  test('existing params and the hash survive, so this composes with any other route state', () => {
    expect(writePluginUris('/watch/a/b?t=42#frag', [SRC_PLUGIN], BASE))
      .toBe('https://stub.moe/watch/a/b?t=42&plugins=npm:@banou/stub-plugin#frag')
  })

  test('plugins already on the url are replaced, never appended', () => {
    const once = writePluginUris('/', [SRC_PLUGIN, DEV], BASE)
    expect(writePluginUris(once, [SRC_PLUGIN, DEV], BASE)).toBe(once)
    expect(readPluginUris(writePluginUris(once, [DEV], BASE))).toEqual([DEV])
  })

  test('an empty list strips the param instead of leaving a dangling one', () => {
    expect(writePluginUris('/search/x?plugins=npm:gone', [], BASE)).toBe('https://stub.moe/search/x')
    expect(writePluginUris('/search/x?q=1&plugins=npm:gone', [], BASE)).toBe('https://stub.moe/search/x?q=1')
  })

  test('the query is sorted, so a reordered enabled list does not rewrite the address bar', () => {
    expect(writePluginUris('/', [DEV, SRC_PLUGIN], BASE)).toBe(writePluginUris('/', [SRC_PLUGIN, DEV], BASE))
  })

  test('the same url in gives the same url out, which is what stops the sync looping', () => {
    const settled = writePluginUris(BASE, [SRC_PLUGIN], BASE)
    expect(writePluginUris(settled, [SRC_PLUGIN], settled)).toBe(settled)
  })

  test('a cross-origin url is untouched: an outbound link carries no source list', () => {
    expect(writePluginUris('https://anilist.co/anime/108465', [SRC_PLUGIN], BASE))
      .toBe('https://anilist.co/anime/108465')
  })

  test('an unparseable target is passed through rather than throwing mid-navigation', () => {
    expect(writePluginUris('http://[', [SRC_PLUGIN], BASE)).toBe('http://[')
    expect(writePluginUris('/media/x', [SRC_PLUGIN], 'not-a-url')).toBe('/media/x')
  })

  test('a duplicate is written once', () => {
    expect(readPluginUris(writePluginUris('/', [SRC_PLUGIN, SRC_PLUGIN], BASE))).toEqual([SRC_PLUGIN])
  })
})

describe('readPluginUris', () => {
  test('reads mixed lists and repeated keys in order, ignoring empty items and duplicate versions', () => {
    const query = '?plugin=npm:first&plugins=,%20npm%3Asecond%401.0.0%20,,localhost:4599,&plugins=npm:second,npm:first,npm:last'
    expect(readPluginUris(query, BASE)).toEqual(['npm:first', 'npm:second@1.0.0', DEV, 'npm:last'])
  })

  test('every plugin param is read, in order', () => {
    expect(readPluginUris(`https://stub.moe/?plugins=${DEV}&plugins=${SRC_PLUGIN}`)).toEqual([DEV, SRC_PLUGIN])
  })

  test('no param is no invite, not an empty-string one', () => {
    expect(readPluginUris('https://stub.moe/media/x')).toEqual([])
    expect(readPluginUris('https://stub.moe/?plugins=&plugins=%20')).toEqual([])
  })

  test('a relative url reads against the base it was given', () => {
    expect(readPluginUris(`/search/x?plugins=${SRC_PLUGIN}`, BASE)).toEqual([SRC_PLUGIN])
  })

  test('a malformed url reads as no invites rather than throwing on load', () => {
    expect(readPluginUris('::nonsense')).toEqual([])
  })

  test('a repeated address is offered once', () => {
    expect(readPluginUris(`https://stub.moe/?plugins=${SRC_PLUGIN}&plugins=${SRC_PLUGIN}`)).toEqual([SRC_PLUGIN])
  })
})

// HOR-1106: a party compares the host's page with each follower's, and each address carries its own viewer's sources
describe('withoutPluginUris', () => {
  test('both names go, every other parameter and the fragment stay as written', () => {
    expect(withoutPluginUris(`/search?season=FALL&plugins=${SRC_PLUGIN}&year=2026&plugin=${DEV}#top`)).toBe('/search?season=FALL&year=2026#top')
    expect(withoutPluginUris('/search?q=a%20b+c&plugins_x=1')).toBe('/search?q=a%20b+c&plugins_x=1')
  })

  test('a query of sources only leaves no question mark', () => {
    expect(withoutPluginUris(`/watch/a/b?plugins=${SRC_PLUGIN}&plugins=${DEV}`)).toBe('/watch/a/b')
    expect(withoutPluginUris(`/watch/a/b?plugins=${SRC_PLUGIN}#t`)).toBe('/watch/a/b#t')
  })

  test('a source parameter with an escaped name is read and removed just like its plain spelling', () => {
    const path = '/search?q=a,b&pl%75gins=npm:one,npm:two#next'
    expect(readPluginUris(path, BASE)).toEqual(['npm:one', 'npm:two'])
    expect(withoutPluginUris(path)).toBe('/search?q=a,b#next')
  })

  test('a path with no query, or a question mark only in the fragment, is untouched', () => {
    expect(withoutPluginUris('/watch/a/b')).toBe('/watch/a/b')
    expect(withoutPluginUris('/party#key.room?plugins=x')).toBe('/party#key.room?plugins=x')
  })
})

describe('comparablePluginUri', () => {
  test('a pinned version compares equal to the address it installs as', () => {
    expect(comparablePluginUri('npm:@banou/stub-plugin@0.1.0')).toBe('npm:@banou/stub-plugin')
    expect(comparablePluginUri('npm:express@4')).toBe('npm:express')
  })

  test('a scope is not mistaken for a version', () => {
    expect(comparablePluginUri('npm:@banou/stub-plugin')).toBe('npm:@banou/stub-plugin')
  })

  test('a port is not mistaken for a version', () => {
    expect(comparablePluginUri('localhost:4599')).toBe('localhost:4599')
  })

  test('surrounding space and a trailing slash do not make a second entry', () => {
    expect(comparablePluginUri('  https://stub.plugins.banou.dev/  ')).toBe('https://stub.plugins.banou.dev')
  })
})

/**
 * The parameter was `plugin` until 2026-09-09 and is `plugins` now, which is what it always meant:
 * `readPluginUris` has always returned a LIST, and an invite routinely carries several.
 *
 * An invite is a url someone pasted into a chat, so the old name outlives the rename by however long
 * that chat does. It is still read, and never written, so a link that arrives under the old name
 * leaves under the new one instead of carrying both.
 */
describe('the parameter rename', () => {
  const BASE = 'https://stub.moe/'
  const SRC_PLUGIN = 'https:stub.plugins.banou.dev'
  const DEV = 'localhost:4599'

  test('a link shared under the old name still offers its sources', () => {
    expect(readPluginUris(`https://stub.moe/?plugin=${SRC_PLUGIN}`)).toEqual([SRC_PLUGIN])
    expect(readPluginUris(`https://stub.moe/?plugin=${DEV}&plugin=${SRC_PLUGIN}`)).toEqual([DEV, SRC_PLUGIN])
  })

  test('and one under either name is the same offer, counted once', () => {
    expect(readPluginUris(`https://stub.moe/?plugins=${SRC_PLUGIN}&plugin=${SRC_PLUGIN}`)).toEqual([SRC_PLUGIN])
    expect(readPluginUris(`https://stub.moe/?plugin=${DEV}&plugins=${SRC_PLUGIN}`)).toEqual([DEV, SRC_PLUGIN])
  })

  test('what is written is the new name, and only the new name', () => {
    const written = writePluginUris('https://stub.moe/', [SRC_PLUGIN], BASE)
    expect(written).toContain(`plugins=${SRC_PLUGIN}`)
    expect(written).not.toMatch(/[?&]plugin=/)
  })

  test('an old name on the way in is replaced rather than kept alongside', () => {
    const written = writePluginUris(`https://stub.moe/?plugin=${DEV}`, [SRC_PLUGIN], BASE)
    expect(written).toBe(`https://stub.moe/?plugins=${SRC_PLUGIN}`)
    expect(written).not.toContain(DEV)
  })

  test('and a url carrying only the old name is cleaned when nothing is enabled', () => {
    expect(writePluginUris(`https://stub.moe/search/x?q=1&plugin=${DEV}`, [], BASE))
      .toBe('https://stub.moe/search/x?q=1')
  })
})
