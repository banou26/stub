import { expect, test } from 'vite-plus/test'
import './dom'

test('a parent hears a child click on its own element until the listener is removed', () => {
  const parent = document.createElement('div')
  const child = parent.appendChild(document.createElement('button'))
  const calls: EventTarget[] = []
  function click(this: HTMLElement, event: Event) {
    expect(event.target).toBe(child)
    expect(event.currentTarget).toBe(parent)
    calls.push(this)
  }
  parent.addEventListener('click', click, true)
  child.click()
  parent.removeEventListener('click', click, true)
  child.click()
  expect(calls).toHaveLength(1)
  expect(calls[0]).toBe(parent)
})
