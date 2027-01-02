import type { ComponentChildren } from 'preact'

import { css } from '@emotion/react'
import { BookOpen, LayoutList, List, Lock } from 'lucide-react'
import { useEffect, useRef, useState } from 'preact/hooks'
import { defineMessages, useIntl, type IntlShape } from 'react-intl'
import { useSubscription } from 'urql'

import { gql } from '../../generated'
import { EpisodeUnit, MediaCategory } from '../../generated/graphql'
import OriginIcon from '../../components/origin-icon'
import Paged from '../../components/paged'
import { SourceLink } from '../../components/source-selector'
import { asksReading, siteLinks } from '../../site'
import { languageName } from '../../sources/catalog'
import { useHiddenIcons } from '../../sources/hidden-icons'
import { READING_SITES } from '../../sources/reading/sites'
import { readChapterView, setChapterView, watchChapterView, type ChapterView } from '../../utils/chapter-view'
import { readOpenInNewTab, watchOpenInNewTab } from '../../utils/open-in-new-tab'
import { releaseDateAttribute, releaseDateDisplay } from '../../utils/release-date'
import { useSetting } from '../../utils/use-setting'
import { issueKey, mangaPlusTitle } from '../../sources/reading/manga-plus'
import { READER_POSITIONS_KEY, usePositions } from '../../utils/watch-positions'
import { getRoutePath, Route } from '../path'
import { resolveBook, type Counted } from '../read/resolve'
import { readTarget, type Tracked } from '../title/facts'
import { currentMedia } from './modal-media'
import { JUMP_PAGES, jumpStyle, useSettledOnce } from './media-details'
import { chapterAt, chapterRows, onceEach, type ChapterPlatform, type ChapterRow } from './units'
import { usePluginChapters } from './plugin-chapters'
import { usePublisherChapters } from './publisher-chapters'

const GET_MEDIA_UNITS = gql(`
  subscription GetMediaUnits($input: MediaInput!) {
    media(input: $input) {
      _id
      uri
      categories
      settled
      handles {
        relation
        node {
          origin
          id
          type
          streamingLinks {
            url
            reads
          }
        }
      }
      episodes {
        _id
        uri
        unit
        unitNumber
        unitSequence
        handles {
          relation
          node {
            _id
            uri
            origin
            url
            language
            access
            releaseDate
            titles {
              title
            }
            thumbnails {
              url
            }
          }
        }
      }
    }
  }
`)

const PAGE = 12

const SITES = new Map(READING_SITES.map(site => [site.origin, site]))

const VIEWS = defineMessages({
  compact: { id: 'Compact#chapter layout', defaultMessage: 'Compact', description: 'chapter layout' },
  normal: { id: 'Normal#chapter layout', defaultMessage: 'Normal', description: 'chapter layout' },
})
const VIEW_ICONS = { compact: List, normal: LayoutList }

// what reading a chapter on a platform needs, in the words a source's card on the watch page says it with
const NEEDS = defineMessages({
  ACCOUNT: { id: 'Account#source access', defaultMessage: 'Account', description: 'source access' },
  PAID: { id: 'Premium#source access', defaultMessage: 'Premium', description: 'source access' },
})

/** Whether stub's own reader opens `platform`'s chapter: its site has a form stub reads it in (`reads`). */
export const inReader = (platform: ChapterPlatform) => Boolean(platform.uri && SITES.get(platform.origin)?.reads)

const opening = (book: string | undefined, platform: ChapterPlatform) => ({
  href: book && platform.uri ? getRoutePath(Route.READ, { bookUri: book, chapterUri: platform.uri }) : undefined,
  external: false,
})

/**
 * A chapter's two names, from its row's number and a platform's `title`: its label, its number or Special, and its title,
 * that one or else Chapter and its number.
 */
export const chapterName = (intl: IntlShape, chapter: { number?: number, title?: string }, view: ChapterView = 'compact') => {
  const number = chapter.number === undefined ? undefined : String(chapter.number)
  return {
    label: number === undefined ? intl.formatMessage({ id: 'Special#a chapter with no number', defaultMessage: 'Special', description: 'a chapter with no number' })
      : view === 'compact' ? intl.formatMessage({ id: 'Ch {number}', defaultMessage: 'Ch {number}' }, { number })
      : number,
    title: chapter.title ?? (number === undefined ? undefined : intl.formatMessage({ id: 'Chapter {number}', defaultMessage: 'Chapter {number}' }, { number })),
  }
}

/** `on`, the words for where a chapter opens, then what reading it on `platform` needs, where it needs something. */
const withNeeds = (intl: IntlShape, on: string, platform?: ChapterPlatform) =>
  !platform || platform.access === 'NONE' ? on : `${on}, ${intl.formatMessage(NEEDS[platform.access])}`

// the rows on a phone, and in a narrow box at any width (`narrow`)
const NARROW = `
  .chapters, .chapters.normal {
    grid-template-columns: auto fit-content(8rem) minmax(0, 1fr);
    column-gap: 1rem;
  }

  /*
   * the title has the row's width beside the label, so a long label and a long date never squeeze it; under it the
   * icons wrap, and the date ends their last line, or goes under it at its end when it does not fit there
   */
  .chapter, .normal > .chapter {
    --picture: 4rem;
    padding-inline: 0.8rem 1rem;
    font-size: 1.5rem;

    & > .details {
      display: flex;
      flex-wrap: wrap;
      gap: var(--icon-lines) 0.8rem;
    }
    .title { flex-basis: 100%; }
    .platforms { display: contents; }
    .date {
      margin-inline-start: auto;
      white-space: normal;
    }
  }

  .normal > .chapter {
    --picture: 5.6rem;

    & > .label, .title { font-size: 1.6rem; }
  }
`

const style = css`
  & > .heading {
    display: flex;
    align-items: center;
    gap: 1.5rem;
    margin-bottom: 1.5rem;

    & > h2 {
      flex: 1;
      margin: 0;
      font-size: 2rem;
    }
  }

  .views {
    display: inline-flex;
    gap: 0.4rem;
    padding: 0.4rem;
    border-radius: 0.6rem;
    background: var(--stub-control, rgba(255, 255, 255, 0.05));

    & > button {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 3.4rem;
      height: 3.4rem;
      border: none;
      border-radius: 0.4rem;
      background: transparent;
      color: var(--stub-muted, rgba(255, 255, 255, 0.7));
      cursor: pointer;
    }

    & > button:hover { color: var(--stub-text, #fff); }
    & > button[aria-pressed='true'] {
      background: var(--stub-hover, rgba(255, 255, 255, 0.14));
      color: var(--stub-text, #fff);
    }
    & > button:focus-visible {
      outline: 2px solid var(--stub-text, rgba(255, 255, 255, 0.8));
      outline-offset: 2px;
    }
  }

  /* one grid for the page's rows, so every row's label column has the width of its widest label */
  .chapters {
    display: grid;
    grid-template-columns: auto minmax(9rem, max-content) minmax(0, 1fr);
    column-gap: 1.2rem;
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 0.1rem solid var(--stub-line, rgba(255, 255, 255, 0.1));
  }

  .chapter {
    --picture: 4.4rem;
    /*
     * the room between two lines of icons, and on a phone between the title and the icons: a lock rises 0.6rem over its
     * icon, and the language's mark of the icon over it hangs 0.5rem under its own
     */
    --icon-lines: 1.2rem;
    position: relative;
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: center;
    min-height: 6.4rem;
    padding-block: 1rem;
    padding-inline: 2rem 2.5rem;
    border-bottom: 0.1rem solid var(--stub-line, rgba(255, 255, 255, 0.1));
    color: var(--stub-text, #fff);
    font-size: 1.6rem;

    &:hover { background-color: var(--stub-control, rgba(255, 255, 255, 0.05)); }

    &:has(> .open[aria-current]) {
      background-color: var(--stub-hover, rgba(255, 255, 255, 0.1));
      box-shadow: inset 0 0 0 0.1rem rgba(255, 255, 255, 0.45);
    }

    & > .open {
      position: absolute;
      inset: 0;
      z-index: 0;
    }
    & > .open:focus-visible {
      outline: 2px solid var(--stub-text, rgba(255, 255, 255, 0.8));
      outline-offset: -2px;
    }

    & > .picture {
      height: var(--picture);
      aspect-ratio: 3 / 2;
      overflow: hidden;
      border-radius: 0.4rem;
      background-color: var(--stub-control, rgb(45, 45, 45));

      & > img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
    }

    /* its read bar is positioned, so it would take the click over the row's link */
    & > .label {
      pointer-events: none;
      font-weight: 700;

      & > span {
        position: relative;
        display: inline-block;
      }
      /* the read mark: a bar under the label, as the episode row's picture carries one */
      & > span > .bar {
        position: absolute;
        inset-inline: 0;
        bottom: -0.6rem;
        height: 0.3rem;
        background-color: rgb(229, 9, 20);
      }
    }

    & > .details {
      display: grid;
      grid-template-columns: minmax(0, auto) auto minmax(0, 1fr) auto;
      grid-template-areas: 'title platforms . date';
      align-items: center;
      gap: 0.6rem 1.2rem;
    }

    .title {
      grid-area: title;
      overflow-wrap: break-word;
    }

    .platforms {
      grid-area: platforms;
      position: relative;
      z-index: 1;
      display: flex;
      flex-wrap: wrap;
      gap: var(--icon-lines) 0.8rem;
    }

    .date {
      grid-area: date;
      font-size: 1.4rem;
      font-weight: 600;
      color: var(--stub-text, rgba(255, 255, 255, 0.8));
      white-space: nowrap;
    }
  }

  .platform {
    /*
     * the ring of its two marks, the lock and the language's, on their fill of rgb(17, 17, 17): the fill holds 3 to 1
     * against what is under it from a luminance of 0.117 up, and the ring up to 0.176, so one of the two edges a mark
     * on any icon
     */
    --mark-ring: 0.1rem solid rgba(255, 255, 255, 0.8);
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 2.8rem;
    height: 2.8rem;
    border-radius: 0.6rem;
    background: var(--stub-hover, rgba(255, 255, 255, 0.1));
    color: var(--stub-text, #fff);
    font-size: 1.3rem;
    font-weight: 700;
    text-decoration: none;

    & > img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      border-radius: 0.6rem;
    }

    &:hover { background: var(--stub-hover, rgba(255, 255, 255, 0.2)); }
    &:focus-visible {
      outline: 2px solid var(--stub-text, rgba(255, 255, 255, 0.8));
      outline-offset: 2px;
    }

    /* the two letters of an edition in another language than the viewer's */
    & > .language {
      position: absolute;
      inset-inline-end: -0.6rem;
      bottom: -0.5rem;
      padding: 0.1rem 0.3rem;
      border: var(--mark-ring);
      border-radius: 0.3rem;
      background: rgb(17, 17, 17);
      color: #fff;
      font-size: 1rem;
      font-weight: 700;
      line-height: 1;
    }

    /* the lock of a chapter that needs an account or a payment there */
    & > .lock {
      position: absolute;
      inset-inline-end: -0.6rem;
      top: -0.6rem;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 1.6rem;
      height: 1.6rem;
      border: var(--mark-ring);
      border-radius: 50%;
      background: rgb(17, 17, 17);
      color: #fff;
    }
  }

  .normal {
    grid-template-columns: auto minmax(8.5rem, max-content) minmax(0, 1fr);

    & > .chapter {
      --picture: 7.5rem;
      min-height: 10rem;

      & > .label {
        font-size: 2rem;
        text-align: center;
      }
      .title {
        font-size: 2rem;
        font-weight: 700;
      }
    }
  }

  @media (max-width: 768px) {
    ${NARROW}
  }

  &.narrow {
    ${NARROW}
  }
`

const Chapter = ({ book, row, view, hidden, newTab, current }: { book?: string, row: ChapterRow, view: ChapterView, hidden: ReadonlySet<string>, newTab: boolean, current: boolean }) => {
  const intl = useIntl()
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set())
  const picture = row.pictures.find(url => !failed.has(url))
  const { label, title } = chapterName(intl, row, view)
  const read = intl.formatMessage({ id: 'Read#marked as read', defaultMessage: 'Read', description: 'marked as read' })
  const released = releaseDateDisplay(row.date, { locale: intl.locale })
  return (
    <li className="chapter">
      <SourceLink
        className="open"
        {...opening(book, row.platforms[0]!)}
        openInNewTab={newTab}
        aria-current={current ? 'page' : undefined}
        // a plain list, as Intl's in some languages joins the last two parts with its word for "and"
        aria-label={[label, title, row.read ? read : undefined].filter(part => part !== undefined).join(', ')}
      />
      <span className="picture">
        {picture ? <img referrerPolicy="no-referrer" src={picture} alt="" loading="lazy" onError={() => setFailed(seen => new Set(seen).add(picture))}/> : undefined}
      </span>
      <span className="label"><span>{label}{row.read ? <span className="bar"/> : undefined}</span></span>
      <span className="details">
        <span className="title" dir="auto">{title}</span>
        <span className="platforms">
          {onceEach(row.platforms.filter(platform => !hidden.has(platform.origin))).map(platform => {
            const name = platform.publisher?.name ?? platform.reader?.name ?? SITES.get(platform.origin)?.name ?? platform.origin
            const on = platform.own || !platform.language
              ? intl.formatMessage({ id: 'Read on {name}', defaultMessage: 'Read on {name}' }, { name })
              : intl.formatMessage({ id: 'Read on {name} in {language}', defaultMessage: 'Read on {name} in {language}' }, { name, language: languageName(intl, platform.language) })
            const tip = withNeeds(intl, on, platform)
            return (
              <SourceLink className="platform" {...opening(book, platform)} openInNewTab={newTab} title={tip} aria-label={tip} key={platform.uri ?? platform.url}>
                <OriginIcon icon={platform.reader?.icon ?? SITES.get(platform.origin)?.icon} name={name}/>
                {platform.access === 'NONE' ? undefined : <span className="lock" aria-hidden="true"><Lock size={10} strokeWidth={3}/></span>}
                {platform.own || !platform.language ? undefined : <span className="language" aria-hidden="true">{platform.language.toUpperCase()}</span>}
              </SourceLink>
            )
          })}
        </span>
        {released ? <time className="date" dateTime={releaseDateAttribute(row.date)}>{released}</time> : undefined}
      </span>
    </li>
  )
}

/**
 * A book's chapter rows (`chapterRows`) as the reading platforms its AniList entry links list them, for its list and its
 * big button alike: newest first, each opening its first edition, in the page's or the browser's languages, else
 * English, the rows at or under the viewer's `tracked` progress read. Asked with `units`, which only a book's preview
 * and page send, only once the page knows it is a `book`, and only where the site asks a reading platform
 * (`asksReading`); elsewhere nothing, and empty while no platform has listed a chapter.
 */
export const useChapterRows = (input: { uri?: string, slug?: string }, tracked: Tracked, book: boolean): ChapterRow[] | undefined =>
  useChapterList(input, tracked, book).rows

/** `useChapterRows`' rows, and whether every platform asked for them has answered since they were asked (`useSettledOnce`). */
export const useChapterList = (input: { uri?: string, slug?: string }, tracked: Tracked, book: boolean) => {
  const intl = useIntl()
  const asked = book && asksReading()
  const [result] = useSubscription({ query: GET_MEDIA_UNITS, variables: { input: { ...input, uri: input.uri ?? '', units: true } }, pause: !asked || !input.uri })
  const media = currentMedia(result, input.uri)
  const manga = asked && media?.categories?.includes(MediaCategory.Manga) ? media : undefined
  const publishers = usePublisherChapters(manga)
  const { lists, loading, connecting } = usePluginChapters(manga?.uri)
  const settled = useSettledOnce(input.uri, media?.settled) && !loading && !publishers.loading
  if (!asked) return { settled }
  const episodes = media?.episodes.filter(episode => episode.unit === EpisodeUnit.Chapter) ?? []
  const reader = publishers.lists.find(list => list.chapters.length)?.publisher ?? lists.find(list => list.chapters.length)?.reader
  const rows = chapterRows(episodes, [intl.locale, ...navigator.languages], tracked?.progress ?? 0, [...publishers.lists, ...lists])
  return { rows, settled, reader, connecting }
}

/**
 * The chapter a book's own reader address opens (`resolveBook`), from the book's `rows` and whether they `settled`
 * (`useChapterList`), its `links` and `tracking` as the page has them, and the viewer's kept places and languages:
 * undefined while there are no rows. The one rule that address and the big button both read, the button never `late`,
 * so the chapter the button names is the one the address would open.
 */
export const useBookChapter = ({ rows, ...given }: { rows?: readonly ChapterRow[], settled: boolean, links: readonly { url: string }[] | null | undefined, tracking: Counted | undefined, late: boolean }) => {
  const intl = useIntl()
  const kept = usePositions(READER_POSITIONS_KEY)
  return rows && resolveBook({ ...given, rows, kept, languages: [intl.locale, ...navigator.languages], opens: platform => !!platform.publisher || !!platform.reader || inReader(platform) })
}

/**
 * A book's chapter list, `useChapterRows`' rows a page at a time, each row and each of its platforms' icons opening its
 * chapter in Stub at `uri`, in this tab or a new one per the viewer's preference. The rows are
 * compact or normal as the viewer last picked, on this heading's control, and `children` end the heading. Past seven
 * pages a box takes a chapter's number and shows its page. Inside the reader, `current` is the chapter being read: its
 * row is marked as the page's, the list opens on its page, and the reader's chapters open in this tab. The class
 * `narrow` draws the rows as on a phone, at any width.
 */
export const Chapters = ({ uri, rows, className, current, children }: {
  uri?: string
  rows: readonly ChapterRow[]
  className?: string
  current?: string
  children?: ComponentChildren
}) => {
  const intl = useIntl()
  const view = useSetting(readChapterView, watchChapterView)
  const newTab = useSetting(readOpenInNewTab, watchOpenInNewTab) && !current
  const hidden = useHiddenIcons()
  // the row the box last showed, and how often, so the same number typed again shows it again
  const [jump, setJump] = useState<{ index: number, times: number }>()
  const box = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    if (jump) list.current?.children[jump.index % PAGE]?.querySelector<HTMLElement>('a.open')?.focus()
  }, [jump])
  if (!rows.length) return null
  const reading = current ? rows.find(row => row.platforms.some(platform => platform.uri === current)) : undefined
  const show = (event: Event) => {
    event.preventDefault()
    const number = Number.parseFloat(box.current!.value)
    if (!Number.isNaN(number)) setJump({ index: chapterAt(rows, number), times: (jump?.times ?? 0) + 1 })
  }
  const heading = intl.formatMessage({ id: 'Chapters#list heading', defaultMessage: 'Chapters', description: 'list heading' })
  return (
    <section css={style} className={className} data-chapters>
      <div className="heading">
        <h2>{heading}</h2>
        <div className="views" role="group" aria-label={intl.formatMessage({ id: 'Chapter layout', defaultMessage: 'Chapter layout' })}>
          {(['compact', 'normal'] as const).map(value => {
            const Icon = VIEW_ICONS[value]
            const name = intl.formatMessage(VIEWS[value])
            return (
              <button key={value} type="button" title={name} aria-label={name} aria-pressed={view === value} onClick={() => setChapterView(value)}>
                <Icon size={18} aria-hidden="true"/>
              </button>
            )
          })}
        </div>
        {children}
      </div>
      {
        rows.length > JUMP_PAGES * PAGE
          ? (
            <form css={jumpStyle} onSubmit={show}>
              <label>
                {intl.formatMessage({ id: 'Chapter#jump to', defaultMessage: 'Chapter', description: 'jump to' })}
                <input ref={box} type="number" inputMode="decimal" step="any"/>
              </label>
            </form>
          )
          : undefined
      }
      <Paged key={`${uri} ${jump?.times}`} items={rows} size={PAGE} label={heading} start={jump?.index ?? (reading ? rows.indexOf(reading) : 0)}>
        {page => (
          <ol ref={list} className={view === 'normal' ? 'chapters normal' : 'chapters'}>
            {/* Merging another edition changes the row key. Preserve the focused link to the chapter being read. */}
            {page.map(row => <Chapter key={row === reading ? current : row.key} book={uri} row={row} view={view} hidden={hidden} newTab={newTab} current={row === reading}/>)}
          </ol>
        )}
      </Paged>
    </section>
  )
}

const READ_LABELS = defineMessages({
  Read: { id: 'Read#start reading', defaultMessage: 'Read', description: 'start reading' },
  Continue: { id: 'Continue#resume reading', defaultMessage: 'Continue', description: 'resume reading' },
  Reread: { id: 'Reread', defaultMessage: 'Reread' },
})

/** The book address resolves progress even when the viewer presses Read before the list or trackers settle. */
export const ReadOn = ({ link, links, book, chapters, settled = false, tracking }: {
  link: { site: string, url: string } | { name: string }
  links?: readonly { url: string }[] | null
  book?: string
  chapters?: readonly ChapterRow[]
  settled?: boolean
  tracking?: Counted
}) => {
  const intl = useIntl()
  const newTab = useSetting(readOpenInNewTab, watchOpenInNewTab)
  const { label, chapter } = readTarget(chapters ?? [], tracking?.summary)
  const platform = chapter?.platforms[0]
  const named = useBookChapter({ rows: chapters, settled, links, tracking, late: false })
  const kept = usePositions(READER_POSITIONS_KEY)
  if (!book) return null
  const publisher = platform && !inReader(platform) && settled && tracking && !tracking.answers.some(answer => answer.state === 'LOADING')
  const uri = named && !named.end ? named.uri : publisher ? platform.uri : undefined
  const href = uri ? getRoutePath(Route.READ, { bookUri: book, chapterUri: uri }) : getRoutePath(Route.READ_BOOK, { bookUri: book })
  const name = platform ? platform.publisher?.name ?? platform.reader?.name ?? SITES.get(platform.origin)?.name ?? platform.origin : 'site' in link ? link.site : link.name
  const title = withNeeds(intl, intl.formatMessage({ id: 'Read on {name}', defaultMessage: 'Read on {name}' }, { name }), platform)
  const edition = !uri && 'url' in link && mangaPlusTitle(link.url)
  const resumed = edition && kept.some(([key]) => key.startsWith(issueKey(edition, '')))
  const text = intl.formatMessage(READ_LABELS[resumed && label === 'Read' ? 'Continue' : label])
  const content = <><BookOpen size={20} aria-hidden="true"/>{text}</>
  const home = !asksReading() && siteLinks.find(item => item.site === 'stub')
  return home
    ? <a className="play read" href={new URL(href, home.href).href} target={newTab ? '_blank' : undefined} rel="noreferrer" title={title}>{content}</a>
    : <SourceLink className="play read" href={href} external={false} openInNewTab={newTab} title={title}>{content}</SourceLink>
}
