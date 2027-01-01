import type { HomeItem, HomeLayoutProps } from './layout'

import { useEffect, useId, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { kindLabel } from '../../../components/kind-tag'
import { CARD_BOX } from '../../../components/media-title'
import Placeholder from '../../../components/placeholder'
import { joinFacts } from '../../../i18n'
import { isSameShow, THEATER_WAIT_MS, theaterKey } from '../../../utils/theater'
import { headerImages, useCoverUrl } from '../../../utils/use-cover-url'
import { bookCount, episodesLabel } from '../../title/facts'
import { cinemaStyle } from './cinema-style'

/** A title's length and longest word, from which its size is set: each fills about the same block, no word broken. */
const titleSize = (title = '') => ({
  '--title-fit': 1 / Math.sqrt(title.length || 20),
  '--title-word': Math.max(...title.split(/[\s-]/).map(word => word.length)) || 8,
})

/** The still under the words, and under a trailer until it plays. The last one stays until the next has loaded. */
const Picture = ({ media }: { media: HomeItem | undefined }) => {
  const url = useCoverUrl(headerImages(media), media, { box: { width: globalThis.innerWidth, height: globalThis.innerHeight } })
  const [shown, setShown] = useState<{ id: number, url: string }[]>([])
  useEffect(() => {
    if (!url) return setShown([])
    const image = new Image()
    image.onload = () => setShown(last => [...last, { id: (last.at(-1)?.id ?? 0) + 1, url }].slice(-2))
    image.onerror = () => setShown([])
    image.src = url
    return () => { image.onload = image.onerror = null }
  }, [url])
  return (
    <div className="picture" aria-hidden="true">
      {shown.map(({ id, url }) => <img key={id} src={url} alt=""/>)}
    </div>
  )
}

const Frame = ({ media, selected, focusable, screen, select }: {
  media: HomeItem
  selected: boolean
  focusable: boolean
  screen: string
  select: HomeLayoutProps['select']
}) => {
  // chosen as its shelf's card chooses it, so the two share one download
  const cover = useCoverUrl([...media.covers, ...media.banners], media, { box: CARD_BOX })
  const facts = selected && joinFacts([kindLabel(media), bookCount(media) ?? episodesLabel(media)])
  return (
    <button type="button" role="tab" className="frame" aria-selected={selected} aria-controls={screen}
      tabIndex={focusable ? 0 : -1} onClick={() => select(media)}>
      <span className="shot">{cover && <img src={cover} alt=""/>}</span>
      <span className="frame-title">{media.titles[0]?.title}</span>
      {facts && <span className="facts">{facts}</span>}
    </button>
  )
}

/** The picks as one strip of film. Arrows only move along it: each title shown asks every source for its details. */
const Reel = ({ picks, current, screen, select }: Pick<HomeLayoutProps, 'picks' | 'current' | 'select'> & { screen: string }) => {
  const intl = useIntl()
  const strip = useRef<HTMLDivElement>(null)
  const at = current ? picks.findIndex(media => isSameShow(media, current)) : -1

  // by its own scroll: scrollIntoView would move the page too
  useEffect(() => {
    const box = strip.current
    if (!box || at < 0) return
    const resize = new ResizeObserver(() => {
      const open = box.children[at] as HTMLElement | undefined
      if (open) box.scrollLeft = open.offsetLeft + (open.offsetWidth - box.clientWidth) / 2
    })
    resize.observe(box)
    return () => resize.disconnect()
  }, [at])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const box = strip.current!
    const frames = [...box.children] as HTMLElement[]
    const from = frames.indexOf(document.activeElement as HTMLElement)
    const forward = getComputedStyle(box).direction === 'rtl' ? -1 : 1
    const to = { ArrowRight: from + forward, ArrowLeft: from - forward, Home: 0, End: -1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    frames.at(to % frames.length)?.focus()
  }

  return (
    <div ref={strip} className="reel" role="tablist" onKeyDown={onKeyDown}
      aria-label={intl.formatMessage({ id: 'Preview', defaultMessage: 'Preview' })}>
      {picks.map((media, index) => (
        <Frame key={theaterKey(media)} media={media} selected={index === at} focusable={index === Math.max(at, 0)}
          screen={screen} select={select}/>
      ))}
    </div>
  )
}

const Cinema = ({ hero, tabs, personal, reading, shelves, picks, current, select }: HomeLayoutProps) => {
  const screen = useId()
  const title = current?.titles[0]?.title
  const choice = picks.length > 1
  // the reel holds its place as long as the hero holds its own
  const [waiting, setWaiting] = useState(true)
  useEffect(() => {
    const timer = setTimeout(() => setWaiting(false), THEATER_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])

  return (
    <div css={cinemaStyle} data-home-cinema>
      <div className="screen" id={screen} role={choice ? 'tabpanel' : undefined} aria-label={choice ? title : undefined} style={titleSize(title)}>
        <Picture media={current}/>
        {hero}
      </div>
      {choice && <Reel picks={picks} current={current} screen={screen} select={select}/>}
      {waiting && !picks.length && (
        <div className="reel" inert>
          {Array.from({ length: 10 }, (_, index) => <Placeholder key={index} className="blank"/>)}
        </div>
      )}
      {tabs && <div className="category-bar">{tabs}</div>}
      <div className="programme">
        {personal}
        {reading}
        {shelves.map(({ id, content }) => <div key={id} className="shelf" data-shelf={id}>{content}</div>)}
      </div>
    </div>
  )
}

export default Cinema
