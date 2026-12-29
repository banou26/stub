import { PLAYER_ORIGIN, PLUGIN_ORIGIN } from './watch-stage-media'

const widgetOrigin = 'https://widget.test'

// A source can host a player that gives its controls to a widget on another origin.
if (location.origin === PLAYER_ORIGIN) {
  const widget = document.createElement('iframe')
  widget.allow = 'fullscreen; autoplay'
  widget.src = widgetOrigin
  widget.style.cssText = 'width:100%;height:100vh;border:0'
  window.addEventListener('message', ({ source, origin, data }) => {
    if (source === widget.contentWindow && origin === widgetOrigin) parent.postMessage(data, PLUGIN_ORIGIN)
    if (source === parent && origin === PLUGIN_ORIGIN) widget.contentWindow?.postMessage(data, widgetOrigin)
  })
  document.body.append(widget)
} else {
  const send = (type: string, id?: string) => { parent.postMessage({ type, id }, PLAYER_ORIGIN) }
  const button = (label: string, action: () => void) => {
    const element = document.createElement('button')
    element.textContent = label
    element.onclick = action
    document.body.append(element)
    return element
  }
  let track: string | undefined
  const output = document.createElement('output')
  button('Fullscreen', () => send('fullscreen'))
  const subs = button('English', () => send('load', track))
  subs.disabled = true
  button('Play', () => send('play'))
  button('Stop after episode', () => send('sleep'))
  button('End normally', () => send('end'))
  document.body.append(output)
  window.addEventListener('message', ({ source, origin, data }) => {
    if (source !== parent || origin !== PLAYER_ORIGIN) return
    if (data.tracks) {
      track = data.tracks.find((item: { language: string }) => item.language === 'en')?.id
      subs.disabled = !track
    }
    if (track && data.id === track) output.textContent = data.content
    if (data.ended) output.textContent = 'Ended'
  })
  send('ready')
}
