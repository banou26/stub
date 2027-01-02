import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { Route, Router, useLocation, useRouter } from 'wouter'
import { useLocationProperty } from 'wouter/use-browser-location'

import { getRouterRoutePath, Route as Routes } from '../path'
import Watch from './index'

const address = (url: URL) => url.pathname + url.search + url.hash
const browse = /^\/(?:search|calendar|list|continue|title|person|manga|webtoons)(?:\/|$)/

// Keep Watch in a stable slot. Detaching an iframe, even to append it elsewhere, restarts playback.
export const useWatchViewport = (interfaceOpen = false) => {
  const [, navigate] = useLocation()
  const { hrefs } = useRouter()
  const href = useLocationProperty(() => location.href)
  const current = useMemo(() => new URL(href), [href])
  const [held, hold] = useState<URL>()
  const previous = useRef('/search')
  const watching = !interfaceOpen && /^\/watch\//i.test(current.pathname)
  const docked = !!held && !watching && !interfaceOpen && !/^\/(?:read|party|login)(?:\/|$)/i.test(current.pathname)

  useLayoutEffect(() => {
    // Back to the same episode can be followed by Forward to the browse page.
    if (held && !docked) {
      if (!watching || current.pathname !== held.pathname) hold(undefined)
      else if (held.href !== current.href) hold(current)
    }
    if (interfaceOpen) previous.current = '/search'
    else if (current.pathname === '/' || browse.test(current.pathname)) previous.current = address(current)
  }, [current, held, watching, docked, interfaceOpen])

  const video = watching ? current : docked ? held : undefined
  const player = useMemo(() => {
    if (!video) return null
    const minimize = () => {
      hold(video)
      navigate(previous.current, { state: { native: true } })
    }
    const close = () => hold(undefined)
    const expand = () => navigate(address(video))
    return (
      <Router hook={() => [video.pathname, docked ? () => {} : navigate]} searchHook={() => video.search} hrefs={hrefs}>
        <Route path={getRouterRoutePath(Routes.WATCH)}>
          <Watch viewport={{ docked, path: video.pathname, minimize, expand, close }}/>
        </Route>
      </Router>
    )
  }, [video, docked, navigate, hrefs])
  return { docked, player }
}
