// The scheduled frame cannot show notifications itself. Keep this worker out of page requests.
const titlePath = path => typeof path === 'string' && /^\/title\/[^/?#\\\s]+$/.test(path)
  && new URL(path, self.location.origin).pathname.startsWith('/title/')

self.addEventListener('message', event => {
  const { category, key, title, text, path } = event.data ?? {}
  const reply = event.ports[0]
  if (event.origin !== self.location.origin || !reply || category !== 'new-episodes'
    || typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key) || !titlePath(path)
    || typeof title !== 'string' || typeof text !== 'string') return
  event.waitUntil(self.registration.showNotification(title, {
    body: text, tag: key, data: path, icon: '/apple-touch-icon.png',
  }).then(() => reply.postMessage(true), () => reply.postMessage(false)))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const path = event.notification.data
  if (titlePath(path)) event.waitUntil(self.clients.openWindow(path))
})
