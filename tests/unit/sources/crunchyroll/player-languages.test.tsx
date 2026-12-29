// FIRST: ../../components/dom installs the document @emotion/react reads at module scope
import { mount, unmount, withIntl } from '../../components/dom'

import type { MediaPlayerRemoteOptions } from '@banou/media-player'
import type { Frame } from '@fkn/lib'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { makeRemoteVideo } from '../../components/remote-video'

// A language the viewer picks in the Crunchyroll player's menus goes to the watch page, which keeps it for the next
// episode. The player reports the pick (@banou/media-player tests that); what is pinned here is that the skin tells
// the page what it reports.

const player = vi.hoisted(() => ({ props: undefined as Partial<MediaPlayerRemoteOptions> | undefined }))
vi.mock('@banou/media-player', () => ({
  MediaPlayer: (props: Partial<MediaPlayerRemoteOptions>) => { player.props = props; return null },
}))
const exposed = vi.hoisted(() => new Set<unknown>())
vi.mock('@banou/media-player/remote', () => ({
  exposePlayer: (media: unknown) => { exposed.add(media); return () => { exposed.delete(media) } },
}))
const told = vi.hoisted(() => [] as [string, string | boolean | null][])
vi.mock('../../../../src/embed-languages', () => ({
  tellTrackLanguage: (kind: string, language: string | null) => { told.push([kind, language]) },
  tellAlwaysSubtitles: (on: boolean) => { told.push(['always-subtitles', on]) },
  tellAutoplay: () => {},
}))

const { default: CrunchyrollVideoJSPlayer } = await import('../../../../src/sources/crunchyroll/cr-videojs-player')

let host: HTMLElement
beforeEach(() => {
  told.length = 0
  exposed.clear()
  host = mount(withIntl(<CrunchyrollVideoJSPlayer remote={null} frame={null} />))
})
afterEach(() => { unmount(host) })

test('tells the page the audio and subtitle languages the viewer picks, subtitles off included, and subtitles always shown', () => {
  player.props!.onPreferredAudioLanguageChange!('Japanese')
  player.props!.onPreferredSubtitleLanguageChange!(null)
  player.props!.onPreferredSubtitleLanguageChange!('English')
  player.props!.onAlwaysShowSubtitlesChange!(true)
  expect(told).toEqual([['audio', 'Japanese'], ['subtitles', null], ['subtitles', 'English'], ['always-subtitles', true]])
})

test('a track selected by the app does not replace the viewer’s subtitle settings', () => {
  player.props!.onPreferredSubtitleLanguageChange!('ja', true)
  player.props!.onAlwaysShowSubtitlesChange!(true, true)
  expect(told).toEqual([])
  player.props!.onPreferredSubtitleLanguageChange!('fr', false)
  player.props!.onAlwaysShowSubtitlesChange!(false, false)
  expect(told).toEqual([['subtitles', 'fr'], ['always-subtitles', false]])
})

// held while the player switches to the languages kept, whose restore would undo the page's seek to where the viewer stopped
test('serves the watch page the player only once it may', () => {
  const { remote } = makeRemoteVideo()
  const frame = {} as Frame
  act(() => { render(withIntl(<CrunchyrollVideoJSPlayer remote={remote} frame={frame} expose={false} />), host) })
  expect(exposed.size).toBe(0)
  act(() => { render(withIntl(<CrunchyrollVideoJSPlayer remote={remote} frame={frame} expose />), host) })
  expect(exposed.size).toBe(1)
})
