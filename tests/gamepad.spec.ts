import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

type Controller = {
  press: (button: number, elapsed?: number) => void
  step: (ms?: number) => void
  axes: number[]
  connect: (on: boolean) => void
  show: (shown: boolean) => void
  polling: () => number
  stop: () => void
  backs: number
}

const fixture = async (page: Page, body: string) => {
  await page.route('http://localhost:7357/controller', route => route.fulfill({
    contentType: 'text/html',
    body: '<style>body{margin:0}button,a,input,select{display:block;width:96px;height:36px}</style>' + body,
  }))
  await page.goto('http://localhost:7357/controller')
  await page.evaluate(async url => {
    const { startGamepadNavigation } = await import(url) as typeof import('../src/utils/gamepad')
    const pad = {
      mapping: 'standard', connected: false, axes: [0, 0],
      buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
    }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [null, pad.connected ? pad : null] })
    let next = 0
    let time = 0
    const frames = new Map<number, FrameRequestCallback>()
    window.requestAnimationFrame = cb => { frames.set(++next, cb); return next }
    window.cancelAnimationFrame = id => { frames.delete(id) }
    const step = (ms = 16) => {
      time += ms
      const callbacks = [...frames.values()]
      frames.clear()
      for (const run of callbacks) run(time)
    }
    const controller: Controller = {
      axes: pad.axes, backs: 0, step,
      press: (button, elapsed) => {
        pad.buttons[button]!.pressed = true
        step()
        if (elapsed) step(elapsed)
        pad.buttons[button]!.pressed = false
        step()
      },
      connect: on => {
        pad.connected = on
        dispatchEvent(new Event(on ? 'gamepadconnected' : 'gamepaddisconnected'))
        step()
      },
      show: shown => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: !shown })
        document.dispatchEvent(new Event('visibilitychange'))
        step()
      },
      polling: () => frames.size,
      stop: startGamepadNavigation(() => controller.backs++),
    }
    Object.assign(window, { controller })
  }, '/src/utils/gamepad.ts')
  return page.evaluateHandle(() => (window as unknown as { controller: Controller }).controller)
}

test('a standard pad crosses a shelf, skips unavailable controls and activates only once', async ({ page }) => {
  const pad = await fixture(page, `
    <header><button class="sites-toggle" onclick="this.textContent+='!'">Menu</button></header>
    <main>
      <div class="virtual-list" style="display:flex;overflow:auto;width:210px">
        <div class="category-item"><a tabindex="-1" href="#duplicate"></a><a href="#one">One</a></div>
        <button disabled>disabled</button>
        <a hidden href="#hidden">hidden</a>
        <div inert><button>inert</button></div>
        <button aria-hidden="true">hidden</button>
        <div style="opacity:0"><button>transparent</button></div>
        <div class="category-item"><a href="#two" onclick="this.textContent+='!'">Two</a></div>
      </div>
      <button id="below">Below</button>
    </main>`)
  await pad.evaluate(p => { p.step(); p.connect(true); p.press(13) })
  await expect(page.locator('[href="#one"]')).toBeFocused()
  await expect(page.locator('[data-gamepad-focus]')).toHaveClass('category-item')
  await pad.evaluate(p => { p.press(15); p.press(0, 1500) })
  const second = page.locator('[href="#two"]')
  await expect(second).toBeFocused()
  await expect(second).toHaveText('Two!')
  expect(await page.locator('.virtual-list').evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
  await pad.evaluate(p => p.press(13))
  await expect(page.locator('#below')).toBeFocused()
  await pad.evaluate(p => p.press(9, 1200))
  await expect(page.locator('header button')).toHaveText('Menu!')
  await pad.evaluate(p => p.press(1, 1300))
  expect(await pad.evaluate(p => p.backs)).toBe(1)
  await page.keyboard.press('Tab')
  await expect(page.locator('[data-gamepad-focus]')).toHaveCount(0)
})

test('the left stick follows screen geometry, has a dead zone and repeats only after a hold', async ({ page }) => {
  const pad = await fixture(page, `<main dir="rtl" style="display:flex">
    <button id="one">1</button><button id="two">2</button><button id="three">3</button>
  </main>`)
  await pad.evaluate(p => { p.connect(true); p.axes[0] = -.32; p.step() })
  await expect(page.locator('[data-gamepad-focus]')).toHaveCount(0)
  await pad.evaluate(p => { p.press(0); p.axes[0] = -.95; p.step(); p.step(380) })
  await expect(page.locator('#two')).toBeFocused()
  await pad.evaluate(p => p.step(35))
  await expect(page.locator('#three')).toBeFocused()
  await pad.evaluate(p => { p.axes[0] = 1; p.step() })
  await expect(page.locator('#two')).toBeFocused()
})

test('Start reaches Settings on a wide header with source parameters and a hidden menu', async ({ page }) => {
  const pad = await fixture(page, `<header>
    <button hidden class="sites-toggle" onclick="this.remove()">Sites</button>
    <a href="/settings?plugins=example" onclick="event.preventDefault();this.textContent='Opened'">Settings</a>
  </header>`)
  await pad.evaluate(p => { p.connect(true); p.press(9) })
  await expect(page.locator('header a')).toHaveText('Opened')
  await expect(page.locator('.sites-toggle')).toHaveCount(1)
})

test('Start still works when the player takes focus and leaves other frames alone', async ({ page }) => {
  const pad = await fixture(page, `<header><button class="sites-toggle" onclick="this.textContent+='!'">Menu</button></header>
    <main class="stage"><iframe srcdoc="<button>Play</button>"></iframe></main>
    <iframe class="account" srcdoc="<input>"></iframe>`)
  await pad.evaluate(p => p.connect(true))
  await page.frameLocator('.stage iframe').getByRole('button').focus()
  await pad.evaluate(p => p.press(9))
  await expect(page.locator('header button')).toHaveText('Menu!')
  await page.frameLocator('.account').getByRole('textbox').focus()
  await pad.evaluate(p => p.press(9))
  await expect(page.locator('header button')).toHaveText('Menu!')
  expect(await pad.evaluate(p => p.polling())).toBe(0)
})

test('the active modal keeps focus, Back dismisses it and Start cannot click through', async ({ page }) => {
  const pad = await fixture(page, `<header><button class="sites-toggle" onclick="this.remove()">Menu</button></header>
    <button id="outside">outside</button>
    <div role="dialog" aria-modal="true" tabindex="-1" onkeydown="if (event.key==='Escape') this.remove()">
      <button id="cancel">Cancel</button><button id="ok">OK</button>
    </div>
    <button class="toggle" onclick="this.remove()">Outside toggle</button>
    <dialog><button>native</button></dialog>`)
  await page.locator('[role=dialog]').focus()
  await pad.evaluate(p => { p.connect(true); p.press(13); p.press(12); p.press(9) })
  await expect(page.locator('#cancel')).toBeFocused()
  await expect(page.locator('header button')).toHaveCount(1)
  await pad.evaluate(p => p.press(1))
  await expect(page.locator('.toggle')).toHaveCount(1)
  await expect(page.locator('[role=dialog]')).toHaveCount(0)
  await page.locator('dialog').evaluate(el => (el as HTMLDialogElement).showModal())
  await pad.evaluate(p => p.press(1))
  await expect(page.locator('dialog')).not.toBeVisible()
  expect(await pad.evaluate(p => p.backs)).toBe(0)
})

test('quick jump keeps focus in its combobox while the pad selects, opens and dismisses results', async ({ page }) => {
  const pad = await fixture(page, `<dialog>
    <input role="combobox" aria-expanded="true" aria-controls="results" aria-activedescendant="home" value="keep">
    <ul role="listbox" id="results"><li role="option" id="home">Home</li><li role="option" id="list">List</li></ul>
  </dialog>`)
  await page.evaluate(() => {
    const dialog = document.querySelector('dialog')!
    const input = document.querySelector('input')!
    input.onkeydown = event => {
      if (event.key === 'ArrowDown') input.setAttribute('aria-activedescendant', 'list')
      if (event.key === 'ArrowUp') input.setAttribute('aria-activedescendant', 'home')
      if (event.key === 'Enter') dialog.dataset.picked = input.getAttribute('aria-activedescendant')!
    }
    dialog.onkeydown = event => { if (event.key === 'Escape') dialog.close() }
    dialog.showModal()
  })
  const input = page.getByRole('combobox')
  await pad.evaluate(p => { p.connect(true); p.press(13); p.press(0) })
  await expect(page.locator('dialog')).toHaveAttribute('data-picked', 'list')
  await pad.evaluate(p => p.press(12))
  await expect(input).toHaveAttribute('aria-activedescendant', 'home')
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('keep')
  await pad.evaluate(p => p.press(1))
  await expect(page.locator('dialog')).not.toBeVisible()
  expect(await pad.evaluate(p => p.backs)).toBe(0)
})

test('text editing is left alone and only an explicit selection changes a dropdown', async ({ page }) => {
  const pad = await fixture(page, `<main><input value="keep typing" onkeydown="if(event.key==='Escape')this.dataset.reset='yes'">
    <select onchange="this.dataset.saved=this.value"><option>A</option><option disabled>B</option><option>C</option></select>
    <button>Other</button></main>`)
  const field = page.locator('input')
  const select = page.locator('select')
  await field.focus()
  await pad.evaluate(p => { p.connect(true); p.press(13); p.press(0) })
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('keep typing')
  await pad.evaluate(p => p.press(1))
  await expect(field).toHaveAttribute('data-reset', 'yes')
  await expect(field).not.toBeFocused()
  await pad.evaluate(p => { p.press(13); p.press(13); p.press(0); p.press(13) })
  await expect(select).toHaveValue('C')
  await expect(select).not.toHaveAttribute('data-saved')
  await pad.evaluate(p => p.press(1))
  await expect(select).toHaveValue('A')
  await pad.evaluate(p => { p.press(0); p.press(13); p.press(0) })
  await expect(select).toHaveAttribute('data-saved', 'C')
  expect(await pad.evaluate(p => p.backs)).toBe(0)
})

test('a single Tab stop does not hide the other episode tabs and calendar days from a controller', async ({ page }) => {
  const pad = await fixture(page, `<main>
    <div role="tablist" style="display:flex">
      <button role="tab">Episodes</button><button role="tab" tabindex="-1" onclick="this.textContent='Selected'">Comments</button>
    </div>
    <div style="display:flex"><button data-day="a">1</button><button data-day="b" tabindex="-1">2</button></div>
  </main>`)
  await pad.evaluate(p => { p.connect(true); p.press(13); p.press(15); p.press(0) })
  await expect(page.getByRole('tab').last()).toHaveText('Selected')
  await pad.evaluate(p => p.press(13))
  await expect(page.locator('[data-day=b]')).toBeFocused()
})

test('no frame keeps polling without a connected pad, on a hidden tab or after cleanup', async ({ page }) => {
  const pad = await fixture(page, '<main><button>Play</button></main>')
  expect(await pad.evaluate(p => { p.step(); return p.polling() })).toBe(0)
  expect(await pad.evaluate(p => { p.connect(true); p.press(13); return p.polling() })).toBe(1)
  expect(await pad.evaluate(p => { p.show(false); p.press(1); return p.polling() })).toBe(0)
  expect(await pad.evaluate(p => { p.show(true); return p.polling() })).toBe(1)
  expect(await pad.evaluate(p => { p.connect(false); return p.polling() })).toBe(0)
  expect(await pad.evaluate(p => { p.connect(true); p.stop(); p.connect(true); p.press(1); return p.polling() })).toBe(0)
  await expect(page.locator('[data-gamepad-focus]')).toHaveCount(0)
  expect(await pad.evaluate(p => p.backs)).toBe(0)
})
