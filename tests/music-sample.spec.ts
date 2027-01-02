import { expect, test, type Page } from '@playwright/test'

import { recordAudio } from '../src/components/player/music-sample'

// Run the serialized recorder in a real document, using only a generated tone
// and a canvas. No microphone, system audio, tracker account or plugin is used.
const origin = 'https://sound.test'
const sample = (page: Page, cancel: string) => page.evaluate(recordAudio, { video: 'video', cancel, appOrigin: origin })
type Fixture = {
  live: MediaStream, captured: MediaStream, canvas: HTMLCanvasElement, context: AudioContext, url: string
}

test.beforeEach(async ({ page }) => {
  await page.route(origin + '/', route => route.fulfill({ contentType: 'text/html', body: '<video loop></video>' }))
  await page.goto(origin)
  await page.evaluate(async () => {
    const context = new AudioContext()
    await context.resume()
    const tone = context.createOscillator()
    const output = context.createMediaStreamDestination()
    tone.connect(output)
    tone.start()
    const file = new MediaRecorder(output.stream, { mimeType: 'audio/webm;codecs=opus' })
    const result = new Promise<Blob>(resolve => { file.ondataavailable = e => resolve(e.data) })
    file.start()
    await new Promise(done => setTimeout(done, 550))
    file.stop()
    const video = document.querySelector('video')! as HTMLVideoElement & { captureStream(): MediaStream }
    const url = URL.createObjectURL(await result)
    video.src = url
    await video.play()
    const original = video.captureStream.bind(video)
    video.captureStream = () => {
      const captured = original()
      Object.assign(window, { captured })
      return captured
    }
    const canvas = document.createElement('canvas')
    const live = canvas.captureStream()
    canvas.getContext('2d')!.fillRect(0, 0, 1, 1)
    live.addTrack(output.stream.getAudioTracks()[0]!)
    Object.assign(window, { live, canvas, context, url })
    addEventListener('message', e => {
      if (e.source === window && e.origin === location.origin) document.documentElement.dataset.listening = e.data
    })
  })
  const file = sample(page, 'file')
  await expect(page.locator('html')).toHaveAttribute('data-listening', 'file')
  await page.evaluate(() => document.querySelector('video')!.pause())
  await file
})

test.afterEach(async ({ page }) => {
  await page.evaluate(async () => {
    const { live, context, url } = window as unknown as Fixture
    URL.revokeObjectURL(url)
    for (const track of live.getTracks()) track.stop()
    await context.close()
  })
})

for (const action of ['remove track', 'clear source']) {
  test('a retired capture leaves live audio running after a rapid switch: ' + action, async ({ page }) => {
    const state = await page.evaluate(async action => {
      const { live, captured, canvas } = window as unknown as Fixture
      const video = document.querySelector('video')!
      const original = live.getAudioTracks()[0]!
      const attached = new Promise<void>(resolve => {
        captured.addEventListener('addtrack', ({ track }) => { if (track.kind === 'audio') resolve() })
      })
      const changed = new Promise<void>(resolve => {
        video.addEventListener('loadedmetadata', () => {
          if (action === 'remove track') live.removeTrack(original)
          else video.srcObject = null
          resolve()
        }, { once: true })
      })
      video.srcObject = live
      canvas.getContext('2d')!.fillRect(0, 0, 2, 2)
      await Promise.all([attached, changed])
      const result = { source: original.readyState, captured: captured.getAudioTracks().length }
      original.stop()
      return result
    }, action)
    expect(state).toEqual({ source: 'live', captured: 0 })
  })
}

test('a player can switch from a file to a live stream and still play after a cancelled scan', async ({ page }) => {
  const html = page.locator('html')
  await page.evaluate(async () => {
    const { live, canvas } = window as unknown as Fixture
    const video = document.querySelector('video')!
    video.srcObject = live
    canvas.getContext('2d')!.fillRect(0, 0, 2, 2)
    await video.play()
  })
  const tracks = () => page.evaluate(() => {
    const { live, captured } = window as unknown as Fixture
    return {
      source: live.getTracks().map(track => track.readyState),
      captured: captured.getTracks().filter(track => track.readyState === 'live').length,
    }
  })
  await expect.poll(tracks).toEqual({ source: ['live', 'live'], captured: 0 })
  const cancelled = expect(sample(page, 'second')).rejects.toThrow('Cancelled')
  await expect(html).toHaveAttribute('data-listening', 'second')
  await page.evaluate(() => window.dispatchEvent(new Event('second')))
  await cancelled
  const repeat = sample(page, 'third')
  await expect(html).toHaveAttribute('data-listening', 'third')
  await page.evaluate(() => document.querySelector('video')!.pause())
  await repeat
  expect(await tracks()).toEqual({ source: ['live', 'live'], captured: 0 })
})
