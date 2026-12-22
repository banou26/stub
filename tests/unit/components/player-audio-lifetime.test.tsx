import { mount, unmount } from './dom'
import type { Frame, RemoteVideoElement } from '@fkn/lib'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { expect, test, vi } from 'vite-plus/test'

import { playerAudio, usePlayerAudio } from '../../../src/components/player/music-sample'

const iframe = { contentDocument: document } as HTMLIFrameElement
const remote = {} as RemoteVideoElement
const Player = ({ frame }: { frame: Frame }) => {
  usePlayerAudio(frame, remote, { video: 'video', index: 0 })
  return null
}

test('the old player stops offering audio before the page can use the next video', async () => {
  const permission = Promise.withResolvers<{ allow: boolean }[]>()
  const evaluate = vi.fn()
  const frame = { requestPermissions: () => permission.promise, evaluate } as unknown as Frame
  const host = mount(<Player frame={frame}/>)
  try {
    const previous = playerAudio(iframe)!
    expect(previous).toBeTypeOf('function')
    const waiting = previous(new AbortController().signal)
    const rejected = expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
    let after: ReturnType<typeof playerAudio>
    act(() => {
      render(null, host)
      after = playerAudio(iframe)
      permission.resolve([{ allow: true }])
    })
    await rejected
    expect(after).toBeUndefined()
    expect(evaluate).not.toHaveBeenCalled()
  } finally { unmount(host) }
})

test('removing an older surface cannot remove the current player’s audio control', () => {
  const first = mount(<Player frame={{} as Frame}/>)
  const old = playerAudio(iframe)
  const second = mount(<Player frame={{} as Frame}/>)
  const current = playerAudio(iframe)
  expect(current).toBeTypeOf('function')
  expect(old).not.toBe(current)
  unmount(first)
  try { expect(playerAudio(iframe)).toBe(current) } finally { unmount(second) }
  expect(playerAudio(iframe)).toBeUndefined()
})
