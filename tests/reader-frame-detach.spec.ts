import { expect, test } from '@playwright/test'
import { join } from 'node:path'

// Back removes the publisher iframe before @fkn/lib's observer aborts its OSRA connection.
// Use real, separate origins so a detached WindowProxy has the browser's access restrictions.
test('closing the reader can unregister its cross-origin frame after removal', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('http://*.localhost/osra.js', route => route.fulfill({
    path: join(import.meta.dirname, '../node_modules/osra/build/index.js'),
    contentType: 'text/javascript',
  }))
  await page.route('http://stub.localhost/', route => route.fulfill({
    contentType: 'text/html',
    body: '<iframe src="http://reader.localhost/"></iframe>',
  }))
  await page.route('http://reader.localhost/', route => route.fulfill({
    contentType: 'text/html',
    body: `<script type="module">
      import { expose } from '/osra.js'
      expose({ title: () => 'Chapter 1' }, { transport: { emit: parent, receive: window }, origin: 'http://stub.localhost' })
    </script>`,
  }))
  await page.goto('http://stub.localhost/')
  const chapter = await page.evaluate(async url => {
    const { expose } = await import(url) as typeof import('osra')
    const controller = new AbortController()
    const iframe = document.querySelector('iframe')!
    const reader = await expose<{ title: () => string }>({}, {
      transport: { receive: window, emit: iframe.contentWindow! },
      origin: 'http://reader.localhost',
      unregisterSignal: controller.signal,
    })
    const title = await reader.title()
    iframe.remove()
    controller.abort()
    return title
  }, '/osra.js')
  expect(chapter).toBe('Chapter 1')
  expect(errors).toEqual([])
})
