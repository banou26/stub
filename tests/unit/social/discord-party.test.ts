import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { createPartyStore, PARTY_SESSION_KEY, type Room } from '../../../src/party/store'
import { inviteFromHash } from '../../../src/party/invite'
import { decodePartyMessage } from '../../../src/party/protocol'
import { createLiveActivitySession, PAUSED_FOR_MS, watchingActivityOf, type WatchingKind } from '../../../src/social/live-activity'
import { api, fakeRoom, INVITE, memoryStorage } from '../party/fake-room'
import { ALLOWED, fakeLive } from './fake-live'

const origin = 'https://anime.fkn.app'
const path = '/watch/ag:(anilist:1)/ag:(anilist:1-2)/cr:episode'
const watchPath = path + '?plugins=https:source.example,npm:@spec/films'
const meta = {
  watchPath, title: 'A show', episodeName: 'Episode 2', cover: 'https://image.example/show.jpg',
  buttonLabel: 'Watch on Stub', joinLabel: 'Join watch together', pausedLabel: 'Paused', discordParty: true,
}
const playing = { time: 32, paused: false, rate: 1 }
const denied = { ready: true as const, activity: false, posts: [], asked: [] }
const flush = () => vi.advanceTimersByTimeAsync(0)
const setup = (kind: WatchingKind = 'watching') => {
  const source = fakeRoom({ owner: 'me', self: 'me' })
  const rooms = api(source.room)
  const storage = memoryStorage()
  const party = createPartyStore(rooms, storage)
  const fake = fakeLive()
  const session = createLiveActivitySession(fake.calls, { kind, origin: () => origin, party })
  const activity = () => fake.sets.at(-1)
  const button = () => activity()?.buttons?.[0]?.url
  return { source, rooms, storage, party, fake, session, activity, button }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })

test('an eligible play hosts once and every Discord destination joins the same room', async () => {
  const { rooms, storage, session, button, party, activity, source } = setup()
  session.updateMeta(meta)
  session.report({ ...playing, paused: true })
  await flush()
  expect(rooms.create).not.toHaveBeenCalled()
  session.report(playing)
  session.report(playing)
  await flush()
  expect(rooms.create).toHaveBeenCalledOnce()
  expect(party.getState()).toMatchObject({ status: 'active', role: 'host' })
  expect(storage.getItem(PARTY_SESSION_KEY)).toBeNull()
  const url = new URL(button()!)
  expect(url.origin + url.pathname + url.search).toBe(origin + '/party?plugins=https:source.example,npm:@spec/films')
  expect(inviteFromHash(url.hash, url.origin)).toBe(INVITE)
  const card = activity()!
  expect([card.link, card.titleLink, card.detailLink, card.imageLink]).toEqual(Array(4).fill(url.href))
  expect(card.buttons?.[0]?.label).toBe('Join watch together')
  expect(card.image).toBe(meta.cover)
  for (const [name, field] of Object.entries(card)) {
    if (!['buttons', 'link', 'titleLink', 'detailLink', 'imageLink'].includes(name)) expect(JSON.stringify(field)).not.toContain(source.room.key)
  }
  source.emit({ type: 'joined', member: { id: 'friend' } } as never)
  expect(decodePartyMessage(source.sent.at(-1)!)).toMatchObject({ t: 'state', path })
  session.report({ ...playing, ended: true })
  expect(activity()).toBeNull()
  expect(source.room.leave).toHaveBeenCalledOnce()
  expect(party.getState()).toEqual({ status: 'idle' })
  session.dispose()
})

test('the preference, title and Social permission must all be present, and withdrawing any closes the room', async () => {
  for (const lost of ['permission', 'setting', 'title', 'player'] as const) {
    const { rooms, party, fake, session, button, source } = setup()
    fake.answer(denied)
    session.report(playing)
    session.updateMeta(meta)
    await flush()
    expect(rooms.create).not.toHaveBeenCalled()
    session.updateMeta({ ...meta, discordParty: false })
    fake.tell(ALLOWED)
    expect(button()).toBe(origin + watchPath)
    expect(rooms.create).not.toHaveBeenCalled()
    session.updateMeta(meta)
    await flush()
    expect(button()).toContain('/party?')
    if (lost === 'permission') fake.tell(denied)
    if (lost === 'setting') session.updateMeta({ ...meta, discordParty: false })
    if (lost === 'title') session.updateMeta(undefined)
    if (lost === 'player') session.dispose()
    expect(source.room.leave, lost).toHaveBeenCalledOnce()
    expect(party.getState()).toEqual({ status: 'idle' })
    expect(button()).toBe(lost === 'setting' ? origin + watchPath : undefined)
    session.dispose()
  }
})

test('reading, incomplete watch details and a failed room never publish an invite or retry on each tick', async () => {
  for (const mode of ['reading', 'unavailable', 'missing title', 'missing path']) {
    const { rooms, session, button, party } = setup(mode === 'reading' ? 'reading' : 'watching')
    rooms.create.mockRejectedValue(new Error('unavailable'))
    session.updateMeta({ ...meta, title: mode === 'missing title' ? '' : meta.title, watchPath: mode === 'missing path' ? undefined : watchPath })
    session.report(playing)
    await flush()
    session.report(playing)
    await flush()
    expect(rooms.create).toHaveBeenCalledTimes(mode === 'unavailable' ? 1 : 0)
    expect(button() ?? '').not.toContain('/party')
    if (mode === 'unavailable') expect(button()).toBe(origin + watchPath)
    expect(party.getState()).toEqual({ status: 'idle' })
    session.dispose()
  }
})

test('a private host or guest stays in their own party with no invitation in the activity', async () => {
  for (const hosting of [false, true]) {
    const { rooms, party, session, button, source } = setup()
    const guest = fakeRoom({ owner: 'other', self: 'me' })
    if (hosting) await party.create()
    else {
      rooms.join.mockResolvedValue(guest.room)
      await party.join(INVITE)
    }
    session.updateMeta(meta)
    session.report(playing)
    await flush()
    expect(button()).toBe(origin + watchPath)
    expect(rooms.create).toHaveBeenCalledTimes(hosting ? 1 : 0)
    session.dispose()
    expect(party.getState()).toMatchObject({ status: 'active', role: hosting ? 'host' : 'guest' })
    expect(source.room.leave).not.toHaveBeenCalled()
    expect(guest.room.leave).not.toHaveBeenCalled()
    await party.leave()
  }
})

test('End party restores the watch action even when paused, with no automatic restart on resume', async () => {
  const { rooms, party, session, button, activity } = setup()
  session.updateMeta(meta)
  session.report(playing)
  await flush()
  expect(button()).toContain('/party?')
  session.report({ ...playing, paused: true })
  await party.leave()
  expect(button()).toBe(origin + watchPath)
  expect(activity()).toMatchObject({
    link: origin + watchPath, titleLink: origin + watchPath, detailLink: origin + watchPath, imageLink: origin + watchPath,
    buttons: [{ label: meta.buttonLabel, url: origin + watchPath }],
  })
  party.dismiss()
  await vi.advanceTimersByTimeAsync(PAUSED_FOR_MS)
  expect(button()).toBeUndefined()
  session.report(playing)
  await flush()
  expect(rooms.create).toHaveBeenCalledOnce()
  expect(button()).toBe(origin + watchPath)
  session.dispose()
})

test('a late host cannot replace a manual join or outlive its player', async () => {
  for (const join of [false, true]) {
    const { rooms, party, session, button, source } = setup()
    const pending = Promise.withResolvers<Room>()
    rooms.create.mockReturnValue(pending.promise)
    session.updateMeta(meta)
    session.report(playing)
    await flush()
    const manual = fakeRoom({ owner: 'other', self: 'me' })
    rooms.join.mockResolvedValue(manual.room)
    if (join) await party.join(INVITE)
    else session.dispose()
    pending.resolve(source.room)
    await flush()
    expect(source.room.leave).toHaveBeenCalledOnce()
    expect(button()).toBe(join ? origin + watchPath : undefined)
    session.dispose()
    expect(manual.room.leave).not.toHaveBeenCalled()
    await party.leave()
  }
})

test('an oversized source list drops from the invite instead of truncating the room key', async () => {
  const { session, button } = setup()
  session.updateMeta({ ...meta, watchPath: path + '?plugins=npm:' + 'a'.repeat(520) })
  session.report(playing)
  await flush()
  const url = new URL(button()!)
  expect(url.search).toBe('')
  expect(inviteFromHash(url.hash, origin)).toBe(INVITE)
  session.report({ ...playing, paused: true })
  await vi.advanceTimersByTimeAsync(PAUSED_FOR_MS)
  expect(button()).toBeUndefined()
  session.dispose()
})

test('a long pause hides the activity but keeps the guest in the room until playback ends', async () => {
  const { rooms, party, session, button } = setup()
  session.updateMeta(meta)
  session.report(playing)
  await flush()
  const link = button()
  session.report({ ...playing, paused: true })
  await vi.advanceTimersByTimeAsync(PAUSED_FOR_MS)
  expect(button()).toBeUndefined()
  expect(party.getState()).toMatchObject({ status: 'active', role: 'host' })
  session.report(playing)
  expect(rooms.create).toHaveBeenCalledOnce()
  expect(button()).toBe(link)
  session.dispose()
})

test('losing the room removes its action without waiting for a new report', async () => {
  const { session, source, button } = setup()
  session.updateMeta(meta)
  session.report(playing)
  await flush()
  expect(button()).toContain('/party?')
  source.end('unavailable')
  await flush()
  expect(button()).toBe(origin + watchPath)
  session.dispose()
})

test('long invites use the complete fragment within each field budget without shortening the key', () => {
  const watchPath = path + '?plugins=npm:' + 'a'.repeat(200) + '&private=hidden#other'
  const card = watchingActivityOf({ ...meta, ...playing, watchPath }, origin, 'watching', INVITE)!
  expect(card.link).toBe(card.buttons?.[0]?.url)
  expect(card.link!.length).toBeGreaterThan(256)
  expect(card.link).toContain('?plugins=')
  for (const href of [card.titleLink, card.detailLink, card.imageLink]) {
    expect(href!.length).toBeLessThanOrEqual(256)
    const url = new URL(href!)
    expect(url.pathname).toBe('/party')
    expect(url.search).toBe('')
    expect(inviteFromHash(url.hash, origin)).toBe(INVITE)
  }
  expect(JSON.stringify(card)).not.toContain('hidden')
  const long = INVITE.replace(origin, 'https://' + 'a'.repeat(170) + '.example')
  const wide = watchingActivityOf({ ...meta, ...playing }, origin, 'watching', long)!
  expect(inviteFromHash(new URL(wide.link!).hash, origin)).toBe(long)
  expect([wide.titleLink, wide.detailLink, wide.imageLink]).toEqual([undefined, undefined, undefined])
})

test('disabled sharing, reading and missing invitations keep ordinary links and labels', () => {
  const input = { ...meta, ...playing, uri: 'ag:(anilist:1)' }
  for (const card of [
    watchingActivityOf({ ...input, discordParty: false }, origin, 'watching', INVITE),
    watchingActivityOf(input, origin, 'watching'),
    watchingActivityOf(input, origin, 'reading', INVITE),
  ]) {
    expect(card?.buttons?.[0]?.label).toBe(meta.buttonLabel)
    expect(JSON.stringify(card)).not.toContain('/party')
  }
})
