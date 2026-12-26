import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect, test, vi } from 'vite-plus/test'

const script = readFileSync(new URL('../../public/episode-alerts-sw.js', import.meta.url), 'utf8')
const origin = 'https://stub.fkn.app'
const sample = { category: 'new-episodes', key: 'a'.repeat(64), title: 'Spec Sequel', text: 'Episode 9', path: '/title/ag:(anilist:1,mal:2)' }

const start = () => {
  const handlers = new Map<string, (event: object) => void>()
  const showNotification = vi.fn(async () => {})
  const openWindow = vi.fn(async () => {})
  const postMessage = vi.fn()
  const close = vi.fn()
  runInNewContext(script, { URL, self: {
    location: { origin }, registration: { showNotification }, clients: { openWindow },
    addEventListener: (type: string, callback: (event: object) => void) => handlers.set(type, callback),
  } })
  const dispatch = async (type: string, event: object) => {
    const tasks: Promise<void>[] = []
    handlers.get(type)!({ ...event, waitUntil: (task: Promise<void>) => tasks.push(task) })
    await Promise.all(tasks)
  }
  return {
    showNotification, openWindow, postMessage, close, handlers,
    message: (data: object, from = origin) => dispatch('message', { data, origin: from, ports: [{ postMessage }] }),
    click: (data: string) => dispatch('notificationclick', { notification: { data, close } }),
  }
}

test('the worker confirms delivery, uses one tag per episode, and opens the title without intercepting requests', async () => {
  const worker = start()
  expect(worker.handlers.has('fetch')).toBe(false)
  await worker.message(sample)
  expect(worker.showNotification).toHaveBeenCalledExactlyOnceWith(sample.title, {
    body: sample.text, data: sample.path, tag: sample.key, icon: '/apple-touch-icon.png',
  })
  expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith(true)
  expect(worker.openWindow).not.toHaveBeenCalled()
  await worker.click(sample.path)
  expect(worker.close).toHaveBeenCalledOnce()
  expect(worker.openWindow).toHaveBeenCalledExactlyOnceWith(sample.path)
})

test('a refused display is reported for retry', async () => {
  const worker = start()
  worker.showNotification.mockRejectedValueOnce(Error('offline'))
  await worker.message(sample)
  expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith(false)
})

test('only same-site episode messages with a title destination can show or open', async () => {
  const worker = start()
  await worker.message(sample, 'https://other.test')
  await worker.message({ ...sample, key: 'broken' })
  await worker.message({ ...sample, category: 'other' })
  for (const path of ['https://other.test/', '//other.test/title/abc', '/title/a?plugins=abc', '/watch/1/2', '/title/../settings', '/title/x#test']) {
    await worker.message({ ...sample, path })
    await worker.click(path)
  }
  expect(worker.showNotification).not.toHaveBeenCalled()
  expect(worker.openWindow).not.toHaveBeenCalled()
})
