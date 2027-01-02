import type { GetReleasingMediaPageSubscription } from '../../generated/graphql'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'

import Draggable from '../../components/draggable'
import KindTag from '../../components/kind-tag'
import { MediaFriends } from '../../components/media-friends'
import { CARD_COVER, posterImages } from '../../components/media-title'
import { PosterLabel, posterStyle } from '../../components/poster'
import { isRightToLeft } from '../../i18n'
import { isSameShow, standsInFor } from '../../utils/theater'
import { useCoverUrl } from '../../utils/use-cover-url'
import { useDisplayTitle } from '../../utils/use-title-preference'
import { getRoutePath, Route } from '../path'
import { rowLeft, showRow } from '../scroll-reset'
import { episodesLabel } from '../title/facts'
import { focusShelfStyle } from './focus-shelf-style'

type Shows = GetReleasingMediaPageSubscription['mediaPage']['nodes']
type Show = Shows[number]
const FIRST_POSTERS = 8

const Backdrop = ({ media }: { media: Show }) => {
  const picture = useCoverUrl(media.banners, media, { standIn: true })
  return picture ? <div className="backdrop" style={{ backgroundImage: `url(${picture})` }}/> : null
}

const ShowCard = ({ media, featured, load, pick, hover, cancel }: {
  media: Show
  featured: boolean
  load: boolean
  pick: () => void
  hover: () => void
  cancel: () => void
}) => {
  const intl = useIntl()
  const title = media.titles?.[0]?.title
  const label = useDisplayTitle(media.titles)?.title || intl.formatMessage({ id: 'Unknown title', defaultMessage: 'Unknown title' })
  const images = featured || load ? posterImages(media.covers ?? [], media.banners) : []
  const poster = useCoverUrl(images, media, { standIn: true, ...CARD_COVER, portraitCount: media.covers.length })
  const synopsis = featured && media.shortDescriptions?.[0]?.shortDescription
  const episodes = featured && episodesLabel(media)
  return (
    <div className="category-item" css={posterStyle} data-layout={featured ? 'landscape' : 'poster'}
      data-featured={featured || undefined} style={{ backgroundImage: poster && `url(${poster})` }}
      onPointerLeave={cancel} onPointerMove={event => { if (event.pointerType === 'mouse' && !event.buttons && !featured) hover() }}>
      {featured && <Backdrop media={media}/>}
      <div className="information">
        <div className="title">
          <Link className="card link" to={getRoutePath(Route.MEDIA, { uri: media.uri, name: title })}
            aria-label={label} aria-current={featured ? 'true' : undefined} draggable={false}
            onFocus={event => { if (!event.currentTarget.matches(':active')) pick() }}>
            <span className="title-text" dir="auto">{label}</span>
          </Link>
        </div>
        {episodes && <span className="count">{episodes}</span>}
        {synopsis && <p className="short-description">{synopsis}</p>}
      </div>
      {featured ? <KindTag media={media}/> : <PosterLabel media={media}/>}
      <MediaFriends uri={media.uri} medium="VIDEO" view="compact"/>
    </div>
  )
}

/** Only the row moves when a show grows beyond its edge. Scrolling the card into view would also move the page. */
const reveal = (list: HTMLElement, card: Element) => {
  const { left, right } = list.getBoundingClientRect()
  const box = card.getBoundingClientRect()
  const inset = parseFloat(getComputedStyle(list).paddingLeft) || 0
  const by = Math.min(0, box.left - left - inset) || Math.max(0, box.right - right + inset)
  if (Math.abs(by) > 0.5) list.scrollLeft += by
}

const FocusShelf = ({ name, mediaNodes }: { name: string, mediaNodes: Shows }) => {
  const intl = useIntl()
  const forward = isRightToLeft(intl.locale) ? -1 : 1
  const list = useRef<HTMLDivElement>(null)
  const hover = useRef<ReturnType<typeof setTimeout>>(undefined)
  const cancel = () => clearTimeout(hover.current)
  const restore = useRef(rowLeft(name))
  const applied = useRef<number>(undefined)
  const [picked, setPicked] = useState<Show | number>(() => {
    const index = rowLeft(`${name} featured`) ?? 0
    return mediaNodes[index] ?? index
  })
  const selected = typeof picked === 'number' ? mediaNodes[picked]
    : mediaNodes.find(show => isSameShow(show, picked)) ?? mediaNodes.find(show => standsInFor(show, picked))
  const current = selected ?? mediaNodes[0]
  const at = current ? mediaNodes.indexOf(current) : 0
  const count = mediaNodes.length
  const [seen, setSeen] = useState(() => new Set<number>())

  // All titles remain links, but offscreen posters only start their probes as the row approaches them.
  useLayoutEffect(() => {
    const row = list.current
    if (!row || count <= FIRST_POSTERS || !globalThis.IntersectionObserver) return
    const cards = [...row.children]
    const observer = new IntersectionObserver(entries => {
      const near = entries.filter(entry => entry.isIntersecting)
      for (const { target } of near) observer.unobserve(target)
      if (near.length) setSeen(previous => new Set([...previous, ...near.map(({ target }) => cards.indexOf(target))]))
    }, { root: row, rootMargin: '0px 500px' })
    for (const card of cards.slice(FIRST_POSTERS)) observer.observe(card)
    return () => observer.disconnect()
  }, [count])

  // Once a season takes a show's place, keep that season even if a sibling is listed ahead of it.
  useLayoutEffect(() => {
    if (selected && (typeof picked === 'number' || selected._id !== picked._id)) setPicked(selected)
  }, [selected, picked])

  const pick = (index: number) => {
    cancel()
    restore.current = undefined
    setPicked(mediaNodes[index]!)
  }
  const step = (by: number) => pick((at + by + count) % count)
  const settle = (row: HTMLElement) => {
    if (restore.current !== undefined || row.closest('[data-dragging]')) return
    const bounds = row.getBoundingClientRect()
    const card = row.children[at]!.getBoundingClientRect()
    const middle = (card.left + card.right) / 2
    if (middle >= bounds.left && middle <= bounds.right) return
    const center = (bounds.left + bounds.right) / 2
    const next = [...row.children].findIndex(item => {
      const box = item.getBoundingClientRect()
      return forward > 0 ? box.right >= center : box.left <= center
    })
    if (next >= 0) pick(next)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const to = { ArrowRight: at + forward, ArrowLeft: at - forward, Home: 0, End: count - 1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    const index = (to + count) % count
    pick(index)
    list.current?.children[index]?.querySelector('a')?.focus({ preventScroll: true })
  }

  useLayoutEffect(() => cancel, [mediaNodes])
  useLayoutEffect(() => {
    const row = list.current
    const card = row?.children[at]
    if (!row || !card) return
    if (restore.current !== undefined) {
      row.scrollLeft = restore.current
      applied.current = row.scrollLeft
    }
    const observer = new ResizeObserver(() => {
      if (restore.current === undefined && !row.matches(':active') && !row.closest('[data-dragging]')) reveal(row, card)
    })
    observer.observe(card)
    observer.observe(row)
    const stop = showRow(name, () => restore.current ?? row.scrollLeft)
    const stopPick = showRow(`${name} featured`, () => typeof picked === 'number' ? picked : at)
    return () => { observer.disconnect(); stop(); stopPick() }
  }, [name, count, at, picked])

  if (!current) return null
  return (
    <div className="list-container" data-focus-shelf css={focusShelfStyle} onKeyDown={onKeyDown}>
      <Draggable>
        <div ref={list} className="virtual-list" onPointerDown={cancel}
          onScroll={({ currentTarget }) => {
            cancel()
            if (currentTarget.scrollLeft !== applied.current) restore.current = undefined
          }}
          onPointerUp={event => { if (event.pointerType === 'mouse' && event.target === event.currentTarget) settle(event.currentTarget) }}
          onScrollEnd={event => settle(event.currentTarget)}>
          {/* Keep a slot mounted across id changes so useCoverUrl can keep the show's art for its season. */}
          {mediaNodes.map((media, index) => <ShowCard key={index} media={media} featured={index === at}
            load={index < FIRST_POSTERS || seen.has(index) || !globalThis.IntersectionObserver}
            cancel={cancel} pick={() => pick(index)} hover={() => { cancel(); hover.current = setTimeout(() => pick(index), 160) }}/>)}
        </div>
      </Draggable>
      {count > 1 && <>
        <button className="scroll-button previous" type="button" onClick={() => step(-1)}
          aria-label={intl.formatMessage({ id: 'Previous', defaultMessage: 'Previous' })}>
          <ChevronLeft size={22} aria-hidden="true"/>
        </button>
        <button className="scroll-button next" type="button" onClick={() => step(1)}
          aria-label={intl.formatMessage({ id: 'Next', defaultMessage: 'Next' })}>
          <ChevronRight size={22} aria-hidden="true"/>
        </button>
      </>}
    </div>
  )
}

export default FocusShelf
