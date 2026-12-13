import type { MediaParams } from '../path'
import type { SourceCredits } from '../../sources/credits'

import { css } from '@emotion/react'
import { Clapperboard, LucidePlay, Search as SearchIcon, Square } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useSubscription } from 'urql'
import { Link, useLocation, useParams, useSearch } from 'wouter'

import { MediaDescriptionContentType } from '../../generated/graphql'
import MediaFranchise from '../../components/media-franchise'
import MediaRelations, { MediaRecommendations } from '../../components/media-relations'
import MediaCategories, { categoriesStyle } from '../../components/media-categories'
import { StarScore, starScoreStyle } from '../../components/media-score'
import MediaSeasons, { firstSeasonRedirect } from '../../components/media-seasons'
import MediaTracking from '../../components/media-tracking'
import { labelsOf } from '../../social/choices'
import { NAME_LIST } from '../../i18n'
import Paged from '../../components/paged'
import Placeholder, { PlaceholderLines } from '../../components/placeholder'
import ShareButton from '../../components/share-button'
import SourceSelector from '../../components/source-selector'
import { carriedSearch } from '../debug/trace'
import { Chapters, ReadOn, useChapterList } from '../home/chapters'
import { Episodes, EpisodesPlaceholder, GET_MEDIA_DETAILS, MediaPlay, SourceLinks, useAskedAddress, useSettledOnce, useTracking, useWatchSources, watchOriginIds } from '../home/media-details'
import { currentMedia, notKept, pageMedium } from '../home/modal-media'
import { isMovieMedia } from '../home/movie'
import { filmRelease } from '../home/episodes'
import NotFound from '../not-found'
import { getRoutePath, movedAddress, personPath, Route } from '../path'
import { seasonLabel } from '../search/params'
import { ANIME_CATALOGUES, UNLISTED_CATEGORY } from '../../site'
import { fetchImdbTitleCredits } from '../../worker'
import { bookCategoryOf } from '../../worker/graph/plugins/origins'
import { originsOfUri, routeMediaUri } from '../../utils/uri'
import { titleLanguage } from '../../utils/title-language'
import { useCoverUrl } from '../../utils/use-cover-url'
import { useCanonical } from '../../utils/use-canonical'
import { useDocumentTitle } from '../../utils/use-document-title'
import { castIn, characterFacts, creditLanguages, enrichTitleCredits, filterCast, languageLabel, roleLabel } from './credits'
import { bookChips, bookFacts, ratingChips, readOn, secondTitle, titleChips, titleFacts } from './facts'

// even, so a full page fills the credits' two columns
const PAGE = 12

const style = css`
  /* the footer under it stays below the fold while the page fills, rather than being pushed off it */
  min-height: 100vh;
  padding-bottom: 6rem;

  & > .banner {
    position: relative;
    height: min(50vh, 44rem);
    overflow: hidden;

    & > .image {
      position: absolute;
      inset: 0;
      background-size: cover;
      background-position: center 25%;
    }

    /* a portrait cover stretched to a banner: blurred, and pushed past the edges the blur softens */
    & > .image.blurred {
      inset: -4rem;
      filter: blur(2.4rem);
      opacity: 0.6;
    }

    &::after {
      content: '';
      position: absolute;
      inset: 0;
      background: linear-gradient(0deg, #0f0f0f 0%, rgba(15, 15, 15, 0.6) 45%, rgba(15, 15, 15, 0) 100%);
    }
  }

  & > .body {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'cover' 'heading' 'actions' 'facts' 'main';
    gap: 2.4rem;
    max-width: 140rem;
    margin: -12rem auto 0;
    padding: 0 1.6rem;

    @media (min-width: 768px) {
      grid-template-columns: 22rem minmax(0, 1fr);
      grid-template-areas: 'cover heading' 'actions actions' 'facts facts' 'main main';
      gap: 3rem 4rem;
      margin-top: -16rem;
      padding: 0 4rem;
    }

    @media (min-width: 1024px) {
      grid-template-areas: 'cover heading' 'actions actions' 'facts main';
    }
  }

  & > .body > .cover {
    grid-area: cover;
    width: 14rem;
    aspect-ratio: 2 / 3;
    object-fit: cover;
    border-radius: 0.8rem;
    background-color: rgb(35, 35, 35);
    box-shadow: 0 1rem 3rem rgba(0, 0, 0, 0.5);

    @media (min-width: 768px) {
      width: 100%;
    }
  }

  & > .body > .heading {
    grid-area: heading;
    align-self: end;
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
    min-width: 0;

    & > .season {
      font-size: 1.5rem;
      color: rgba(255, 255, 255, 0.6);
    }

    & > h1 {
      margin: 0;
      font-size: clamp(2.6rem, 4vw, 4.2rem);
      line-height: 1.15;
      overflow-wrap: anywhere;
    }

    /* two lines on a phone, where most titles take two, and one on a wider screen */
    & > h1 > .pending {
      gap: 0.3em;

      @media (min-width: 768px) {
        width: 60%;
        & > * { height: 1.15em; }
        & > :last-child { display: none; }
      }
    }

    & > .season > .pending {
      width: 10rem;
      height: 1.2em;
    }

    & > .chips > .pending {
      width: 24rem;
      height: 3rem;
      border-radius: 1.5rem;
    }

    & > .second {
      font-size: 1.6rem;
      /* not normal, which the fallback font of a Japanese title makes 5px taller than a romaji one */
      line-height: 2rem;
      color: rgba(255, 255, 255, 0.6);
      overflow-wrap: anywhere;
    }

    & > .second > .pending {
      width: 20rem;
      height: 2rem;
    }

    /*
     * one line, scrolling past the edge, so the row is one height whatever has arrived, and padded as wide as its
     * fade, so scrolled to its end the last chip shows whole
     */
    & > .chips {
      display: flex;
      gap: 0.8rem;
      margin-top: 0.4rem;
      padding-inline-end: 3rem;
      overflow-x: auto;
      scrollbar-width: none;
      mask-image: linear-gradient(to var(--inline-end, right), #000 calc(100% - 3rem), transparent);

      & > * { flex-shrink: 0; }
    }

    & > .chips > .chip {
      display: inline-flex;
      align-items: center;
      height: 3rem;
      padding: 0 1.2rem;
      border-radius: 1.5rem;
      background: rgba(255, 255, 255, 0.1);
      font-size: 1.4rem;
      font-weight: 600;
    }

    & > .chips > .chip > .score {
      ${starScoreStyle}
    }

    & > .description {
      margin-top: 0.8rem;
      font-size: 1.5rem;
      line-height: 1.5;
      color: rgba(255, 255, 255, 0.85);
      overflow-wrap: anywhere;
    }

    & > .description.clamped {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 4;
      overflow: hidden;
    }

    /* as tall as the description drawn: its four lines, then the heading's gap and Expand */
    & > .description[aria-hidden] {
      height: calc(6em + 0.8rem + 1.8rem);
    }

    & > .watch {
      margin-top: 0.4rem;
    }

    & > .expand {
      align-self: start;
      padding: 0;
      border: none;
      background: none;
      color: rgba(255, 255, 255, 0.7);
      font: inherit;
      font-size: 1.4rem;
      font-weight: 600;
      line-height: 1.8rem;
      cursor: pointer;
    }
  }

  & > .body > .actions {
    grid-area: actions;
    min-width: 0;

    & > .buttons {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 1rem;
    }

    .play {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.8rem;
      flex: 0 1 22rem;
      height: 4.4rem;
      border-radius: 0.6rem;
      background: #fff;
      box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.1);
      color: #000;
      font-size: 1.7rem;
      font-weight: 700;
      text-decoration: none;
    }

    .play:hover { background: rgba(255, 255, 255, 0.85); }
    .play:focus-visible { outline: 2px solid rgba(255, 255, 255, 0.8); outline-offset: 2px; }

    .play-pending {
      flex: 0 1 22rem;
      height: 4.4rem;
      border-radius: 0.6rem;
    }

    .icon, .origins > .origin {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 4.4rem;
      height: 4.4rem;
      padding: 0;
      border-radius: 0.6rem;
      border: 0.1rem solid rgba(255, 255, 255, 0.15);
      background: rgba(255, 255, 255, 0.06);
      color: #fff;
      cursor: pointer;
    }

    .origins {
      display: flex;
      flex-wrap: wrap;
      gap: 1rem;

      & > .origin > img { width: 2.6rem; height: 2.6rem; }
      & > .origin > .letter { font-size: 1.6rem; font-weight: 700; }
    }

    /* in place of the top margin the tracking row keeps for the modal */
    & > .tracking > * { margin-top: 1.2rem; }

    /* one line on a phone, the source icons scrolling past the edge, so the row is one height whatever
       has arrived; they fade there so a row cut between two icons still shows there are more */
    @media (max-width: 767px) {
      & > .buttons {
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
        mask-image: linear-gradient(to var(--inline-end, right), #000 calc(100% - 3rem), transparent);
      }
      & > .buttons > *, .origins > * { flex-shrink: 0; }
      .origins { flex-wrap: nowrap; }
    }
  }

  & > .body > .facts {
    grid-area: facts;
    display: flex;
    flex-direction: column;
    gap: 1.4rem;
    margin: 0;
    font-size: 1.4rem;

    dt {
      color: rgba(255, 255, 255, 0.55);
      font-size: 1.3rem;
    }

    dd {
      margin: 0.2rem 0 0;
      overflow-wrap: anywhere;
    }

    dd > .chips {
      ${categoriesStyle}
    }

    dd > .pending {
      display: inline-block;
      width: 12rem;
      height: 1em;
      vertical-align: middle;
    }

    /* where the facts sit above the lists, a fact is one line whatever its length or whether it has arrived, so
       they never move the lists: a long value scrolls sideways, fading at the edge */
    @media (max-width: 1023px) {
      gap: 1rem;

      & > div {
        display: flex;
        align-items: center;
        gap: 1.2rem;
        /* not normal, which a Japanese title's fallback font makes 2px taller */
        line-height: 1.8rem;
      }

      dt {
        flex: none;
        width: 11rem;
      }

      dd {
        flex: 1;
        margin: 0;
        min-width: 0;
        white-space: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
        mask-image: linear-gradient(to var(--inline-end, right), #000 calc(100% - 3rem), transparent);
      }

      /* one row of pills, as tall held as drawn, padded as wide as the fade so the last shows whole at the end; a
         pill is never cut, since the row scrolls to the rest of a long one */
      & > .pills {
        height: 2.8rem;
      }

      & > .pills > dd > .chips {
        flex-wrap: nowrap;
        width: max-content;
        padding-inline-end: 3rem;
      }
    }
  }

  & > .body > .main {
    grid-area: main;
    display: flex;
    flex-direction: column;
    gap: 4rem;
    min-width: 0;

    h2 {
      display: flex;
      align-items: center;
      gap: 1.5rem;
      margin: 0 0 1.5rem;
      font-size: 2rem;
    }

    [data-characters] > h2 {
      flex-wrap: wrap;
    }

    [data-characters] > h2 > .controls {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.8rem;
      margin-inline-start: auto;
    }

    [data-characters] .search-box {
      position: relative;
      display: flex;
      align-items: center;

      > svg {
        position: absolute;
        inset-inline-start: 0.9rem;
        color: rgba(255, 255, 255, 0.45);
        pointer-events: none;
      }

      > input {
        height: 3.2rem;
        width: 21rem;
        max-width: 100%;
        padding-block: 0;
        padding-inline: 2.9rem 1rem;
        border-radius: 0.6rem;
        border: 0.1rem solid rgba(255, 255, 255, 0.18);
        background: rgb(30, 30, 30);
        color: #fff;
        font: inherit;
        font-size: 1.4rem;

        &::placeholder {
          color: rgba(255, 255, 255, 0.45);
        }
      }
    }

    [data-characters] .empty {
      padding: 1.4rem;
      border-radius: 0.6rem;
      background: rgba(255, 255, 255, 0.05);
      color: rgba(255, 255, 255, 0.6);
      font-size: 1.4rem;
    }
  }

  & > .body > .main select {
    height: 3.2rem;
    padding: 0 0.8rem;
    border-radius: 0.6rem;
    border: 0.1rem solid rgba(255, 255, 255, 0.18);
    background: rgb(30, 30, 30);
    color: #fff;
    font: inherit;
    font-size: 1.4rem;
  }

  & > .body > .main .credits {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
    margin: 0;
    padding: 0;
    list-style: none;

    @media (min-width: 768px) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    & > li {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.8rem;
      border-radius: 0.6rem;
      background: rgba(255, 255, 255, 0.05);

      & > * {
        flex: 1 1 0;
      }
    }

    .person {
      display: flex;
      align-items: center;
      gap: 1rem;
      min-width: 0;
      font-size: 1.4rem;
    }

    .person.actor {
      flex-direction: row-reverse;
      text-align: end;
    }

    .actors {
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 0.6rem;
      min-width: 0;
    }

    .face {
      flex: none;
      width: 4.8rem;
      height: 6.4rem;
      border-radius: 0.4rem;
      object-fit: cover;
      background-color: rgb(45, 45, 45);
    }

    .name {
      overflow-wrap: anywhere;
      color: inherit;
      text-decoration: none;
    }

    a.name:hover { text-decoration: underline; }

    .detail {
      margin-top: 0.2rem;
      color: rgba(255, 255, 255, 0.55);
      font-size: 1.3rem;
      overflow-wrap: anywhere;
    }
  }

  & > .body > .main .themes {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 1.4rem;

    & > li {
      padding: 0.8rem;
      border-radius: 0.6rem;
      background: rgba(255, 255, 255, 0.05);
    }

    .theme {
      display: flex;
      align-items: center;
      gap: 1rem;
    }

    .toggle {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 3.2rem;
      height: 3.2rem;
      padding: 0;
      border-radius: 50%;
      border: 0;
    }

    button.toggle {
      background: rgba(255, 255, 255, 0.12);
      color: #fff;
      cursor: pointer;
    }

    .kind {
      flex: none;
      min-width: 3.6rem;
      color: rgba(255, 255, 255, 0.55);
    }

    .group {
      flex: none;
      padding: 0.2rem 0.7rem;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      color: rgba(255, 255, 255, 0.7);
      font-size: 1.2rem;
    }

    .song {
      flex: 1 1 0;
      min-width: 0;
      overflow-wrap: anywhere;
    }

    .artists {
      flex: 1 1 0;
      min-width: 0;
      text-align: end;
      color: rgba(255, 255, 255, 0.55);
      overflow-wrap: anywhere;
    }

    .player {
      max-width: 48rem;
      aspect-ratio: 16 / 9;
      margin-top: 0.8rem;
      border-radius: 0.4rem;
      overflow: hidden;
      background: #000;

      > video {
        display: block;
        width: 100%;
        height: 100%;
      }
    }
  }
`

type Credit = { uri?: string | null, name: string, image?: string | null, url?: string | null }

/** A face and a name, linking to the person page for cast/staff or external source URL for characters. */
const Person = ({ person, detail, facts, actor, linked, fromTitle, search = '' }: { person: Credit, detail?: string, facts?: string, actor?: boolean, linked?: boolean, fromTitle?: string, search?: string }) => {
  const target = linked ? personPath(person, { from: fromTitle, search }) : undefined
  const face = person.image ? <img className="face" src={person.image} alt="" loading="lazy"/> : undefined

  return (
    <div className={actor ? 'person actor' : 'person'}>
      {face && target ? <Link to={target} tabIndex={-1} aria-hidden="true">{face}</Link> : face}
      <div>
        {
          target
            ? <Link className="name" to={target}>{person.name}</Link>
            : person.url
              ? <a className="name" href={person.url} target="_blank" rel="noreferrer">{person.name}</a>
              : <div className="name">{person.name}</div>
        }
        {detail ? <div className="detail">{detail}</div> : undefined}
        {facts ? <div className="detail facts">{facts}</div> : undefined}
      </div>
    </div>
  )
}

type Character = Credit & { role?: string | null, age?: string | null, gender?: string | null, voiceActors: (Credit & { language?: string | null })[] }

const Characters = ({ characters, fromTitle, search }: { characters: Character[], fromTitle?: string, search: string }) => {
  const intl = useIntl()
  const heading = intl.formatMessage({ id: 'Characters', defaultMessage: 'Characters' })
  const searchLabel = intl.formatMessage({ id: 'Search characters or actors', defaultMessage: 'Search characters or actors' })
  const languages = creditLanguages(characters)
  const [picked, setPicked] = useState<string>()
  const [query, setQuery] = useState('')
  const language = picked ?? languages.selected
  const cast = filterCast(castIn(characters, language), query)
  const pageKey = `${language ?? ''}\u0000${query.trim().toLowerCase()}`
  return (
    <section data-characters>
      <h2>
        <span>{heading}</span>
        <div className="controls">
          <div className="search-box">
            <SearchIcon size={15} aria-hidden="true"/>
            <input
              type="search"
              data-characters-search
              value={query}
              onInput={event => setQuery(event.currentTarget.value)}
              placeholder={searchLabel}
              aria-label={searchLabel}
            />
          </div>
          {
            languages.options.length
              ? (
                <select aria-label={intl.formatMessage({ id: 'Language', defaultMessage: 'Language' })} value={language} onChange={event => setPicked(event.currentTarget.value)}>
                  {languages.options.map(lang => <option key={lang} value={lang}>{languageLabel(lang)}</option>)}
                </select>
              )
              : undefined
          }
        </div>
      </h2>
      {
        cast.length
          ? (
            <Paged key={pageKey} items={cast} size={PAGE} label={heading}>
              {(page, offset) => (
                <ul className="credits">
                  {page.map((character, index) => (
                    <li key={`${character.name}:${offset + index}`}>
                      <Person person={character} detail={roleLabel(character.role)} facts={characterFacts(character)}/>
                      {
                        character.actors.length
                          ? <div className="actors">{character.actors.map(actor => <Person key={actor.uri ?? actor.name} person={actor} actor linked fromTitle={fromTitle} search={search}/>)}</div>
                          : undefined
                      }
                    </li>
                  ))}
                </ul>
              )}
            </Paged>
          )
          : <div className="empty">{intl.formatMessage({ id: 'No matching characters', defaultMessage: 'No matching characters' })}</div>
      }
    </section>
  )
}

const Staff = ({ staff, fromTitle, search }: { staff: (Credit & { roles?: readonly string[] | null })[], fromTitle?: string, search: string }) => {
  const intl = useIntl()
  const heading = intl.formatMessage({ id: 'Staff', defaultMessage: 'Staff' })
  return (
    <section data-staff>
      <h2>{heading}</h2>
      <Paged items={staff} size={PAGE} label={heading}>
        {(page, offset) => (
          <ul className="credits">
            {page.map((person, index) => (
              <li key={`${person.name}:${offset + index}`}><Person person={person} detail={person.roles ? intl.formatList(person.roles, NAME_LIST) : undefined} linked fromTitle={fromTitle} search={search}/></li>
            ))}
          </ul>
        )}
      </Paged>
    </section>
  )
}

type Theme = { kind: string, sequence?: number | null, group?: string | null, title?: string | null, artists: string[], video?: string | null }

// the player and videojs behind it load on the first Play, never with the page
const ThemeVideo = ({ url }: { url: string }) => {
  const [ThemePlayer, setThemePlayer] = useState<typeof import('./theme-player').default>()
  useEffect(() => {
    import('./theme-player')
      .then(module => setThemePlayer(() => module.default))
      // a chunk gone since the page loaded, as after a deploy, still plays the theme in the browser's controls
      .catch(() => setThemePlayer(() => ({ url }: { url: string }) => <video src={url} controls autoPlay playsInline/>))
  }, [])
  return <div className="player">{ThemePlayer ? <ThemePlayer url={url}/> : undefined}</div>
}

// one page of songs, keyed by its offset, so paging away stops what was playing on it
const ThemeRows = ({ themes }: { themes: Theme[] }) => {
  const intl = useIntl()
  const [playing, setPlaying] = useState<number>()
  return (
    <ul className="themes">
      {themes.map((theme, index) => {
        const url = theme.video
        return (
          <li key={index}>
            <div className="theme">
              {
                url
                  ? (
                    <button type="button" className="toggle" aria-label={playing === index ? intl.formatMessage({ id: 'Stop', defaultMessage: 'Stop' }) : intl.formatMessage({ id: 'Play', defaultMessage: 'Play' })} onClick={() => setPlaying(playing === index ? undefined : index)}>
                      {playing === index ? <Square size={14} fill="currentColor"/> : <LucidePlay size={14} fill="currentColor"/>}
                    </button>
                  )
                  : <span className="toggle"/>
              }
              <span className="kind">{theme.kind}{theme.sequence ?? ''}</span>
              {theme.group ? <span className="group" dir="auto">{theme.group}</span> : undefined}
              <span className="song">{theme.title}</span>
              <span className="artists"><bdi>{intl.formatList(theme.artists, NAME_LIST)}</bdi></span>
            </div>
            {playing === index && url ? <ThemeVideo url={url}/> : undefined}
          </li>
        )
      })}
    </ul>
  )
}

/** Each opening, ending and insert song, with one of them playing at a time under its row. */
const Themes = ({ themes }: { themes: Theme[] }) => {
  const heading = useIntl().formatMessage({ id: 'Themes', defaultMessage: 'Themes' })
  return (
    <section data-themes>
      <h2>{heading}</h2>
      <Paged items={themes} size={PAGE} label={heading}>
        {(page, offset) => <ThemeRows key={offset} themes={page}/>}
      </Paged>
    </section>
  )
}

/** The full page for one title, at `/title/<address>`: what the modal shows, laid out as one long page. */
const TitlePage = () => {
  const intl = useIntl()
  const rawParams = useParams<MediaParams>()
  const routeUri = routeMediaUri(rawParams.uri)
  const [, navigate] = useLocation()
  const search = carriedSearch(useSearch())

  const asked = useAskedAddress(routeUri, rawParams.slug)
  const { uri } = asked

  const [{ data, operation }] = useSubscription({
    query: GET_MEDIA_DETAILS,
    variables: { input: { ...asked, details: true }, descriptionInput: { type: MediaDescriptionContentType.Html }, details: true },
    pause: !uri
  })
  const media = data?.media
  const currentUris = media?.handles.map(handle => handle.node.uri) ?? []
  const current = currentMedia({ data, operation }, uri)
  // a book has no episodes or trailer: it lists its chapters, and reads on its official readers
  const book = pageMedium(current?.categories, uri) === 'BOOK'
  // no list draws a novel, this page's recommendations included, but a novel's own page
  const novel = bookCategoryOf(media?.type) === UNLISTED_CATEGORY
  const recommendations = media?.recommendations?.filter(({ node }) => novel || bookCategoryOf(node.type) !== UNLISTED_CATEGORY)
  const counted = useTracking(media?.uri, media?.categories)
  const tracked = counted?.summary
  const { rows: chapters, settled: listed } = useChapterList(asked, tracked, !!media && book)

  // a layout effect, run as the answer is drawn: a plain one waits a frame, and a Back taken in that frame renders this
  // page again before the router moves on, which runs the waiting effect first, and it would grow the address over the
  // entry Back landed on
  const written = useRef<string | undefined>(undefined)
  const title = media?.titles.at(0)
  useLayoutEffect(() => {
    const moved = movedAddress(Route.TITLE, rawParams, media && { uri: media.uri, name: title?.title }, written.current)
    if (!moved || firstSeasonRedirect(media?.seasons, currentUris)) return
    if (moved.grown) written.current = media!.uri
    navigate(`${moved.path}${location.search}`, { replace: true })
  }, [media?.uri, routeUri, title?.title, rawParams.slug])

  const bannerUrl = useCoverUrl(media?.banners, media)
  const coverUrl = useCoverUrl(media?.covers, media)
  useDocumentTitle(title?.title)
  useCanonical(media?.uri, title?.title)
  const second = secondTitle(media?.titles)
  // drawn as HTML as it comes: the worker answers the HTML form sanitized (src/worker/resolvers/utils.ts)
  const description = media?.descriptions.map(({ description }) => description).sort((a, b) => b.length - a.length).at(0)
  const isMovie = Boolean(media && isMovieMedia(media))
  const film = isMovie ? media!.episodes.at(0) : undefined
  const { sources, answered } = useWatchSources(film, media?.uri ?? '', media?.handles)
  const settled = useSettledOnce(uri, current?.settled && answered)
  // the anime catalogues name the second title and the facts every anime has, AniList alone names relations, and
  // AniList joins an anime work's sources whichever catalogue the address names
  const anime = originsOfUri(uri ?? '').some(origin => ANIME_CATALOGUES.includes(origin))
  // the clock at draw time: the label only turns at the release, and Play follows the tick
  const upcoming = isMovie && filmRelease({ startDate: media!.startDate, status: media!.status, episode: media!.episodes.at(0) }).upcoming
  // AniList alone describes a book, so its facts are all in once a source has filed it
  const facts = book
    ? bookFacts(media ?? {}, { locale: intl.locale }, anime && !settled && !current?.categories.length)
    : titleFacts(media ?? {}, { locale: intl.locale }, anime && !settled, upcoming)
  const chips = media ? book ? bookChips(media) : titleChips(media) : []
  const reading = book ? readOn(media?.streamingLinks ?? [], intl.locale) : undefined
  const ratings = ratingChips(media ?? {})
  const season = media ? seasonLabel(media.season, media.seasonYear) : undefined

  const [open, setOpen] = useState(false)
  const [clamped, setClamped] = useState(false)
  const descriptionRef = useRef<HTMLDivElement>(null)
  const [imdbCredits, setImdbCredits] = useState<{ imdbId: string, credits: SourceCredits }>()
  // a layout effect, so Expand is drawn in the frame the description is: a plain one waits a frame, drawing the
  // description alone, a line shorter, and everything under it moves up and back
  useLayoutEffect(() => {
    const element = descriptionRef.current
    if (element && !open) setClamped(element.scrollHeight > element.clientHeight + 1)
  }, [description, open])

  // a relation opens the next title in this same page, so what was opened on the last one closes again, and the
  // lists, keyed on it, open on their first page; the held uri, which a wider spelling of the same work leaves alone
  useEffect(() => {
    setOpen(false)
    setImdbCredits(undefined)
  }, [uri])

  const imdbId = currentUris
    .map(handleUri => handleUri.match(/^(?:omdb|imdb):(tt\d+)$/)?.[1])
    .find((id): id is string => Boolean(id))
  const hasImdbCredits = Boolean(
    (imdbId && currentUris.includes(`omdb:${imdbId}`))
    || media?.characters?.some(c => c.voiceActors.some(a => a.uri?.startsWith('imdb:')))
    || media?.staff?.some(s => s.uri?.startsWith('imdb:')),
  )
  useEffect(() => {
    if (anime || !settled || !imdbId || hasImdbCredits) return
    let cancelled = false
    fetchImdbTitleCredits(imdbId)
      .then(credits => {
        if (!cancelled && credits) setImdbCredits({ imdbId, credits })
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [anime, settled, imdbId, hasImdbCredits])

  const enrichedCredits = enrichTitleCredits(
    media?.characters ?? [],
    media?.staff ?? [],
    imdbId && imdbCredits?.imdbId === imdbId ? imdbCredits.credits : undefined,
  )
  const trailer = book ? undefined : media?.trailers.at(0)?.url
  const trailerLabel = intl.formatMessage({ id: 'Trailer', defaultMessage: 'Trailer' })

  if (notKept({ data, operation }, uri)) return <NotFound/>

  return (
    <div css={style}>
      <div className="banner">
        {
          bannerUrl ?? coverUrl
            ? <div className={bannerUrl ? 'image' : 'image blurred'} style={{ backgroundImage: `url(${bannerUrl ?? coverUrl})` }}/>
            : undefined
        }
      </div>
      <div className="body">
        {coverUrl ? <img className="cover" src={coverUrl} alt=""/> : <div className="cover"/>}
        <div className="heading">
          {season ? <div className="season">{season}</div> : settled || book ? undefined : <div className="season"><Placeholder className="pending"/></div>}
          <h1 lang={title && titleLanguage(title)}>{title?.title ?? (settled ? undefined : <PlaceholderLines count={2} className="pending"/>)}</h1>
          {
            second
              ? <div className="second" lang={titleLanguage(second)}>{second.title}</div>
              : anime && !settled ? <div className="second"><Placeholder className="pending"/></div> : undefined
          }
          {
            chips.length || media?.averageScore != null || ratings.length
              ? (
                <div className="chips">
                  {chips.map(chip => <span className="chip" key={chip}>{chip}</span>)}
                  {media?.averageScore != null ? <span className="chip"><StarScore percent={media.averageScore}/></span> : undefined}
                  {ratings.map(rating => <span className="chip" key={rating}>{rating}</span>)}
                </div>
              )
              : settled ? undefined : <div className="chips"><Placeholder className="pending"/></div>
          }
          {
            description
              ? <div ref={descriptionRef} className={open ? 'description' : 'description clamped'} dir="auto" dangerouslySetInnerHTML={{ __html: description }}/>
              : settled ? undefined : <PlaceholderLines count={5} className="description"/>
          }
          {description && (clamped || open) ? <button type="button" className="expand" onClick={() => setOpen(!open)}>{open ? intl.formatMessage({ id: 'Collapse', defaultMessage: 'Collapse' }) : intl.formatMessage({ id: 'Expand', defaultMessage: 'Expand' })}</button> : undefined}
          {isMovie ? <SourceSelector film sources={sources} pending={!settled}/> : undefined}
        </div>
        <div className="actions">
          {
            media
              ? (
                <div className="buttons">
                  {reading ? reading.reader && <ReadOn link={reading.reader} links={media.streamingLinks} book={novel ? undefined : uri} chapters={novel ? undefined : chapters} settled={listed} tracking={counted}/> : <MediaPlay media={media}/>}
                  <ShareButton className="icon" path={getRoutePath(Route.TITLE, { uri: media.uri, name: title?.title })} title={title?.title}/>
                  {
                    trailer
                      ? <a className="icon" href={trailer} target="_blank" rel="noreferrer" aria-label={trailerLabel} title={trailerLabel}><Clapperboard size={20}/></a>
                      : undefined
                  }
                  <SourceLinks uri={media.uri} handles={media.handles} links={reading?.icons ?? media.streamingLinks} except={watchOriginIds(film, media.handles)} taken={reading?.reader ? [reading.reader.url] : []}/>
                </div>
              )
              : <div className="buttons"><Placeholder className="play-pending"/></div>
          }
          <div className="tracking">
            <MediaTracking work={uri} address={routeUri} uri={current?.uri} categories={current?.categories} labels={labelsOf(current)} title={title?.title} cover={coverUrl} episodeCount={current?.episodeCount} movie={isMovie} chapterCount={current?.chapterCount} volumeCount={current?.volumeCount} type={current?.type} countryOfOrigin={current?.countryOfOrigin}/>
          </div>
        </div>
        {
          facts.length
            ? (
              <dl className="facts">
                {facts.map(({ label, value, pills }) => value
                  ? (
                    <div key={label} className={pills && 'pills'}>
                      <dt>{label}</dt>
                      <dd>{typeof value === 'string' ? value : <MediaCategories {...pills === 'genre' ? { genres: value, linked: true } : { tags: value }}/>}</dd>
                    </div>
                  )
                  : <div key={label} className={pills ? 'fact placeholder pills' : 'fact placeholder'} aria-hidden="true"><dt>{label}</dt><dd><Placeholder className="pending"/></dd></div>)}
              </dl>
            )
            : undefined
        }
        <div key={uri} className="main">
          <MediaRelations
            relations={media?.relations ?? []}
            action={<MediaFranchise franchise={media?.franchise} currentUris={currentUris} route={Route.TITLE}/>}
            route={Route.TITLE}
            pending={anime && !settled}
          />
          <MediaSeasons
            seasons={media?.seasons}
            currentUris={currentUris}
            href={uri => `${getRoutePath(Route.TITLE, { uri, name: title?.title })}${search}`}
          />
          {
            !media || isMovie ? undefined
              : book ? chapters && <Chapters uri={uri} rows={chapters}/>
              : (
                <section data-episodes>
                  <h2>{intl.formatMessage({ id: 'Episodes', defaultMessage: 'Episodes' })}</h2>
                  {current ? <Episodes media={current} tracked={tracked}/> : <EpisodesPlaceholder/>}
                </section>
              )
          }
          <MediaRecommendations recommendations={recommendations ?? []} route={Route.TITLE}/>
          {enrichedCredits.characters.length ? <Characters characters={enrichedCredits.characters} fromTitle={title?.title} search={search}/> : undefined}
          {enrichedCredits.staff.length ? <Staff staff={enrichedCredits.staff} fromTitle={title?.title} search={search}/> : undefined}
          {media?.themes?.length ? <Themes themes={media.themes}/> : undefined}
        </div>
      </div>
    </div>
  )
}

export default TitlePage
