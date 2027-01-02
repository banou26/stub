import type { PersonCredit, PersonProfile } from '../../person'
import type { PersonParams } from '../path'

import { css } from '@emotion/react'
import { ExternalLink, Search as SearchIcon, User } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { defineMessages, useIntl } from 'react-intl'
import { Link, useLocation, useParams, useSearch } from 'wouter'

import { mergePersonCredits } from '../../person'
import { NAME_LIST, joinFacts } from '../../i18n'
import Placeholder, { PlaceholderLines } from '../../components/placeholder'
import { StarScore, starScoreStyle } from '../../components/media-score'
import NotFound from '../not-found'
import { getRoutePath, Route } from '../path'
import { releaseDateAttribute, releaseDateLabel } from '../../utils/release-date'
import { safeHttpUrl } from '../../utils/url'
import { asAggregatedUri } from '../../utils/uri'
import { useDocumentTitle } from '../../utils/use-document-title'
import { fetchPerson, fetchPersonCreditsPage } from '../../worker'

type CreditTab = 'all' | 'movie' | 'series' | 'anime' | 'voice' | 'staff'
type SortKey = 'newest' | 'oldest' | 'rating' | 'title'

const TAB_LABELS = defineMessages({
  all: { id: 'All#filmography filter', defaultMessage: 'All', description: 'filmography filter' },
  movie: { id: 'Movies#category', defaultMessage: 'Movies', description: 'category' },
  series: { id: 'Series#category', defaultMessage: 'Series', description: 'category' },
  anime: { id: 'Anime#category', defaultMessage: 'Anime', description: 'category' },
  voice: { id: 'Voice acting', defaultMessage: 'Voice acting' },
  staff: { id: 'Staff', defaultMessage: 'Staff' },
})

const SORT_LABELS = defineMessages({
  newest: { id: 'Newest', defaultMessage: 'Newest' },
  oldest: { id: 'Oldest', defaultMessage: 'Oldest' },
  rating: { id: 'Highest rated', defaultMessage: 'Highest rated' },
  title: { id: 'Title', defaultMessage: 'Title' },
})

const foldSearch = (text: string): string =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

const foldAllCredits = (credits: readonly PersonCredit[]): PersonCredit[] => {
  const byUri = new Map<string, PersonCredit>()
  for (const credit of credits) {
    const existing = byUri.get(credit.uri)
    if (!existing) {
      byUri.set(credit.uri, { ...credit })
      continue
    }
    const characters = [...new Set([...(existing.characters ?? []), ...(credit.characters ?? [])])]
    const roles = [...new Set([...(existing.roles ?? []), ...(credit.roles ?? [])])]
    byUri.set(credit.uri, {
      ...existing,
      cover: existing.cover ?? credit.cover,
      characterImage: existing.characterImage ?? credit.characterImage,
      averageScore: existing.averageScore ?? credit.averageScore,
      characters: characters.length ? characters : undefined,
      roles: roles.length ? roles : undefined,
    })
  }
  return [...byUri.values()]
}

const sortCredits = (credits: readonly PersonCredit[], sort: SortKey): PersonCredit[] => {
  const copy = [...credits]
  copy.sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title)
    if (sort === 'rating') {
      const diff = (b.averageScore ?? -1) - (a.averageScore ?? -1)
      if (diff !== 0) return diff
    }
    if (sort === 'oldest') {
      const cmp = (a.startDate ?? '9999').localeCompare(b.startDate ?? '9999')
      if (cmp !== 0) return cmp
      return a.title.localeCompare(b.title)
    }
    // newest default: dated items most-recent-first, undated items at the end
    const keyA = a.startDate ?? ''
    const keyB = b.startDate ?? ''
    if (keyA !== keyB) return keyB.localeCompare(keyA)
    return a.title.localeCompare(b.title)
  })
  return copy
}

const style = css`
  min-height: 100vh;
  padding-block: calc(var(--stub-header-height) + 3rem) 6rem;
  padding-inline: 1.6rem;
  color: var(--stub-text, rgba(255, 255, 255, 0.9));

  @media (min-width: 768px) {
    padding-inline: 4rem;
  }

  & > .wrap {
    max-width: 140rem;
    margin-inline: auto;
    display: flex;
    flex-direction: column;
    gap: 3.2rem;
  }

  & .hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 2.4rem;
    align-items: start;

    @media (min-width: 768px) {
      grid-template-columns: 20rem minmax(0, 1fr);
      gap: 3.2rem;
    }
  }

  & .portrait {
    width: 16rem;
    aspect-ratio: 2 / 3;
    border-radius: 0.8rem;
    object-fit: cover;
    background: var(--stub-control, rgb(35, 35, 35));
    display: block;

    @media (min-width: 768px) {
      width: 20rem;
    }
  }

  & .portrait.fallback {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--stub-muted, rgba(255, 255, 255, 0.35));
  }

  & .summary {
    display: flex;
    flex-direction: column;
    gap: 1.4rem;
    min-width: 0;

    h1 {
      margin: 0;
      font-size: clamp(2.4rem, 3.6vw, 3.6rem);
      font-weight: 700;
      line-height: 1.15;
    }

    .native {
      color: var(--stub-muted, rgba(255, 255, 255, 0.6));
      font-size: 1.5rem;
    }

    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 0.6rem;
    }

    .chip {
      display: inline-flex;
      align-items: center;
      height: 2.6rem;
      padding-block: 0;
      padding-inline: 1rem;
      border-radius: 1.3rem;
      background: var(--stub-hover, rgba(255, 255, 255, 0.08));
      font-size: 1.3rem;
      color: var(--stub-text, rgba(255, 255, 255, 0.85));
    }

    .bio {
      margin: 0;
      font-size: 1.45rem;
      line-height: 1.6;
      color: var(--stub-text, rgba(255, 255, 255, 0.8));
      white-space: pre-line;

      &.clamped {
        display: -webkit-box;
        -webkit-line-clamp: 5;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
    }

    .bio-pending {
      width: 100%;
      max-width: 60rem;
    }

    .expand {
      align-self: flex-start;
      padding: 0;
      border: 0;
      background: none;
      color: var(--stub-muted, rgba(255, 255, 255, 0.65));
      font: inherit;
      font-size: 1.3rem;
      cursor: pointer;

      &:hover {
        color: var(--stub-text, #fff);
        text-decoration: underline;
      }
    }

    .facts {
      display: flex;
      flex-wrap: wrap;
      gap: 1rem 2.4rem;
      margin: 0;
      font-size: 1.4rem;

      > div {
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
      }

      dt {
        color: var(--stub-muted, rgba(255, 255, 255, 0.5));
        font-size: 1.25rem;
      }

      dd {
        margin: 0;
      }
    }

    .links {
      display: flex;
      flex-wrap: wrap;
      gap: 0.8rem;
    }

    .ext-link {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding-block: 0.45rem;
      padding-inline: 1rem;
      border-radius: 0.5rem;
      border: 0.1rem solid var(--stub-line, rgba(255, 255, 255, 0.16));
      color: var(--stub-text, rgba(255, 255, 255, 0.85));
      text-decoration: none;
      font-size: 1.3rem;

      &:hover {
        border-color: var(--stub-edge, rgba(255, 255, 255, 0.36));
        background: var(--stub-control, rgba(255, 255, 255, 0.06));
      }
    }
  }

  & .filmography {
    display: flex;
    flex-direction: column;
    gap: 1.6rem;

    > .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 1.2rem;
    }

    .tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 0.6rem;
    }

    .tab {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      height: 3.2rem;
      padding-block: 0;
      padding-inline: 1.2rem;
      border-radius: 0.6rem;
      border: 0.1rem solid var(--stub-line, rgba(255, 255, 255, 0.14));
      background: var(--stub-control, rgba(255, 255, 255, 0.04));
      color: var(--stub-text, rgba(255, 255, 255, 0.8));
      font: inherit;
      font-size: 1.35rem;
      font-weight: 600;
      cursor: pointer;

      &:hover {
        background: var(--stub-hover, rgba(255, 255, 255, 0.09));
      }

      &[aria-pressed='true'] {
        border-color: rgb(61, 180, 242);
        background: rgba(61, 180, 242, 0.16);
        color: var(--stub-text, #fff);
      }

      .count {
        color: var(--stub-muted, rgba(255, 255, 255, 0.55));
        font-weight: 500;
      }
    }

    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.8rem;
    }

    .search-box {
      position: relative;
      display: flex;
      align-items: center;

      > svg {
        position: absolute;
        inset-inline-start: 0.9rem;
        color: var(--stub-muted, rgba(255, 255, 255, 0.45));
        pointer-events: none;
      }

      > input {
        height: 3.2rem;
        width: 22rem;
        max-width: 100%;
        padding-block: 0;
        padding-inline: 2.9rem 1rem;
        border-radius: 0.6rem;
        border: 0.1rem solid var(--stub-line, rgba(255, 255, 255, 0.18));
        background: var(--stub-surface, rgb(30, 30, 30));
        color: var(--stub-text, #fff);
        font: inherit;
        font-size: 1.4rem;

        &::placeholder {
          color: var(--stub-muted, rgba(255, 255, 255, 0.45));
        }
      }
    }

    select {
      height: 3.2rem;
      padding-block: 0;
      padding-inline: 0.8rem;
      border-radius: 0.6rem;
      border: 0.1rem solid var(--stub-line, rgba(255, 255, 255, 0.18));
      background: var(--stub-surface, rgb(30, 30, 30));
      color: var(--stub-text, #fff);
      font: inherit;
      font-size: 1.4rem;
    }
  }

  & .grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.2rem;

    @media (min-width: 768px) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    @media (min-width: 1120px) {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  & .credit-card, & .grid > .pending {
    min-height: 10.5rem;
    border-radius: 0.6rem;
  }

  & .credit-card {
    display: flex;
    align-items: stretch;
    gap: 1.2rem;
    border-radius: 0.6rem;
    background: var(--stub-control, rgba(255, 255, 255, 0.05));
    overflow: hidden;
    color: inherit;
    text-decoration: none;
    transition: background 0.15s ease;

    &:hover {
      background: var(--stub-hover, rgba(255, 255, 255, 0.1));
    }

    > .cover {
      flex: none;
      width: 7rem;
      aspect-ratio: 2 / 3;
      object-fit: cover;
      background: var(--stub-control, rgb(35, 35, 35));
    }

    > .body {
      flex: 1 1 0;
      min-width: 0;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 0.4rem;
      padding-block: 0.9rem;
      padding-inline: 0 1.2rem;
      line-height: 1.25;
    }

    .meta-row {
      display: flex;
      align-items: center;
      gap: 0.8rem;
      font-size: 1.25rem;
      color: var(--stub-muted, rgba(255, 255, 255, 0.6));

      .score {
        ${starScoreStyle}
      }
    }

    .title {
      font-size: 1.5rem;
      font-weight: 600;
      color: var(--stub-text, rgba(255, 255, 255, 0.95));
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .role-row {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      min-width: 0;
      font-size: 1.3rem;
      color: rgb(61, 180, 242);

      .char-thumb {
        flex: none;
        width: 2.2rem;
        height: 2.2rem;
        border-radius: 50%;
        object-fit: cover;
        background: var(--stub-control, rgb(45, 45, 45));
      }

      .role-text {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    }
  }

  & .empty {
    padding: 1.6rem;
    border-radius: 0.6rem;
    background: var(--stub-control, rgba(255, 255, 255, 0.05));
    color: var(--stub-muted, rgba(255, 255, 255, 0.6));
    font-size: 1.4rem;
  }

  & .load-more {
    align-self: center;
    height: 3.8rem;
    padding-block: 0;
    padding-inline: 2rem;
    border-radius: 0.6rem;
    border: 0.1rem solid var(--stub-edge, rgba(255, 255, 255, 0.22));
    background: var(--stub-hover, rgba(255, 255, 255, 0.08));
    color: var(--stub-text, #fff);
    font: inherit;
    font-size: 1.4rem;
    font-weight: 600;
    cursor: pointer;

    &:hover:not(:disabled) {
      background: var(--stub-hover, rgba(255, 255, 255, 0.14));
    }

    &:disabled {
      opacity: 0.6;
      cursor: default;
    }
  }
`

const PersonPage = () => {
  const intl = useIntl()
  const rawParams = useParams<PersonParams>()
  const [, navigate] = useLocation()
  const rawSearch = useSearch()
  const routeUri = rawParams.uri
  const decodedRouteUri = useMemo(() => {
    if (!routeUri) return ''
    try { return decodeURIComponent(routeUri) } catch { return routeUri }
  }, [routeUri])
  const hintTitle = useMemo(() => new URLSearchParams(rawSearch).get('from') ?? undefined, [rawSearch])

  const [profile, setProfile] = useState<PersonProfile | null>()
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [tab, setTab] = useState<CreditTab>('all')
  const [sort, setSort] = useState<SortKey>('newest')
  const [query, setQuery] = useState('')
  const [bioOpen, setBioOpen] = useState(false)
  const [bioClamped, setBioClamped] = useState(false)
  const bioRef = useRef<HTMLDivElement>(null)
  const loadedUriRef = useRef<string | undefined>(undefined)
  const loadGenRef = useRef(0)

  useEffect(() => {
    if (decodedRouteUri && loadedUriRef.current === decodedRouteUri) return
    const gen = ++loadGenRef.current
    let cancelled = false
    loadedUriRef.current = undefined
    setLoading(true)
    setLoadingMore(false)
    setProfile(undefined)
    setTab('all')
    setQuery('')
    setBioOpen(false)
    if (!routeUri) {
      setLoading(false)
      setProfile(null)
      return () => { cancelled = true }
    }
    fetchPerson(routeUri, hintTitle)
      .then(result => {
        if (cancelled || loadGenRef.current !== gen) return
        loadedUriRef.current = result?.uri
        setProfile(result)
        setLoading(false)
      })
      .catch(() => {
        if (cancelled || loadGenRef.current !== gen) return
        loadedUriRef.current = undefined
        setProfile(null)
        setLoading(false)
      })
    return () => { cancelled = true }
  }, [routeUri])

  useDocumentTitle(profile?.name)

  useLayoutEffect(() => {
    if (!profile) return
    const targetPath = getRoutePath(Route.PERSON, { uri: profile.uri, name: profile.name })
    const decodedCurrent = getRoutePath(Route.PERSON, {
      uri: (() => {
        try { return decodeURIComponent(rawParams.uri ?? '') } catch { return rawParams.uri ?? '' }
      })(),
      name: rawParams.slug,
    })
    if (decodedCurrent !== targetPath && (typeof location === 'undefined' || location.pathname !== targetPath)) {
      navigate(targetPath, { replace: true })
    }
  }, [profile?.uri, profile?.name, rawParams.uri, rawParams.slug])

  useLayoutEffect(() => {
    const element = bioRef.current
    if (element && !bioOpen) setBioClamped(element.scrollHeight > element.clientHeight + 1)
  }, [profile?.bio, bioOpen])

  const allCredits = useMemo(() => (profile ? foldAllCredits(profile.credits) : []), [profile])
  const tabCounts = useMemo<Record<CreditTab, number>>(() => {
    const credits = profile?.credits ?? []
    return {
      all: allCredits.length,
      movie: credits.filter(c => c.kind === 'movie').length,
      series: credits.filter(c => c.kind === 'series').length,
      anime: credits.filter(c => c.kind === 'anime').length,
      voice: credits.filter(c => c.department === 'voice').length,
      staff: credits.filter(c => c.department === 'staff').length,
    }
  }, [profile, allCredits])

  const visibleCredits = useMemo(() => {
    if (!profile) return []
    const base =
      tab === 'all' ? allCredits
      : tab === 'movie' ? profile.credits.filter(c => c.kind === 'movie')
      : tab === 'series' ? profile.credits.filter(c => c.kind === 'series')
      : tab === 'anime' ? profile.credits.filter(c => c.kind === 'anime')
      : tab === 'voice' ? profile.credits.filter(c => c.department === 'voice')
      : profile.credits.filter(c => c.department === 'staff')

    const needle = foldSearch(query.trim())
    const filtered = needle
      ? base.filter(credit =>
          foldSearch(credit.title).includes(needle)
          || credit.characters?.some(ch => foldSearch(ch).includes(needle))
          || credit.roles?.some(role => foldSearch(role).includes(needle)))
      : base

    return sortCredits(filtered, sort)
  }, [profile, allCredits, tab, query, sort])

  const onLoadMore = async () => {
    if (!profile?.hasMore || loadingMore) return
    const gen = loadGenRef.current
    const targetUri = profile.uri
    setLoadingMore(true)
    try {
      const page = await fetchPersonCreditsPage(profile.cursors)
      if (loadGenRef.current !== gen) return
      setProfile(prev => prev && prev.uri === targetUri
        ? {
            ...prev,
            credits: mergePersonCredits([prev.credits, page.credits]),
            hasMore: page.hasMore,
            cursors: page.cursors,
          }
        : prev)
    } finally {
      if (loadGenRef.current === gen) setLoadingMore(false)
    }
  }

  if (!loading && profile === null) return <NotFound/>

  const searchLabel = intl.formatMessage({ id: 'Search filmography', defaultMessage: 'Search filmography' })
  const born = releaseDateLabel(profile?.birthDate, { locale: intl.locale })
  const died = releaseDateLabel(profile?.deathDate, { locale: intl.locale })

  return (
    <div css={style}>
      <div className="wrap">
        <div className="hero">
          {
            loading
              ? <Placeholder className="portrait"/>
              : profile?.image
                ? <img className="portrait" src={profile.image} alt=""/>
                : <div className="portrait fallback" aria-hidden="true"><User size={48}/></div>
          }
          <div className="summary">
            <h1>{profile?.name ?? <PlaceholderLines count={1}/>}</h1>
            {
              profile?.nativeName || profile?.alternativeNames.length
                ? (
                  <div className="native" dir="auto">
                    {joinFacts([profile.nativeName, ...(profile.alternativeNames ?? []).slice(0, 3)])}
                  </div>
                )
                : undefined
            }
            {
              profile?.occupations.length
                ? <div className="chips">{profile.occupations.map(occ => <span className="chip" key={occ}>{occ}</span>)}</div>
                : undefined
            }
            {
              loading
                ? <PlaceholderLines count={4} className="bio-pending"/>
                : profile?.bio
                  ? (
                    <>
                      <div ref={bioRef} className={bioOpen ? 'bio' : 'bio clamped'} dir="auto">{profile.bio}</div>
                      {
                        bioClamped || bioOpen
                          ? (
                            <button type="button" className="expand" onClick={() => setBioOpen(!bioOpen)}>
                              {bioOpen ? intl.formatMessage({ id: 'Collapse', defaultMessage: 'Collapse' }) : intl.formatMessage({ id: 'Expand', defaultMessage: 'Expand' })}
                            </button>
                          )
                          : undefined
                      }
                    </>
                  )
                  : undefined
            }
            {
              born || died || profile?.birthPlace
                ? (
                  <dl className="facts">
                    {
                      born
                        ? (
                          <div>
                            <dt>{intl.formatMessage({ id: 'Born', defaultMessage: 'Born' })}</dt>
                            <dd><time dateTime={releaseDateAttribute(profile?.birthDate)}>{born}</time></dd>
                          </div>
                        )
                        : undefined
                    }
                    {
                      died
                        ? (
                          <div>
                            <dt>{intl.formatMessage({ id: 'Died', defaultMessage: 'Died' })}</dt>
                            <dd><time dateTime={releaseDateAttribute(profile?.deathDate)}>{died}</time></dd>
                          </div>
                        )
                        : undefined
                    }
                    {
                      profile?.birthPlace
                        ? (
                          <div>
                            <dt>{intl.formatMessage({ id: 'Birthplace', defaultMessage: 'Birthplace' })}</dt>
                            <dd>{profile.birthPlace}</dd>
                          </div>
                        )
                        : undefined
                    }
                  </dl>
                )
                : undefined
            }
            {
              profile?.externalLinks.length
                ? (
                  <div className="links">
                    {profile.externalLinks.map(link => {
                      const safe = safeHttpUrl(link.url)
                      return safe
                        ? (
                          <a key={safe} className="ext-link" href={safe} target="_blank" rel="noreferrer">
                            <span>{link.label}</span>
                            <ExternalLink size={13} aria-hidden="true"/>
                          </a>
                        )
                        : undefined
                    })}
                  </div>
                )
                : undefined
            }
          </div>
        </div>

        <section className="filmography" data-filmography>
          <div className="toolbar">
            <div className="tabs" role="group" aria-label={intl.formatMessage({ id: 'Filmography', defaultMessage: 'Filmography' })}>
              {(['all', 'movie', 'series', 'anime', 'voice', 'staff'] as CreditTab[])
                .filter(key => key === 'all' || tabCounts[key] > 0)
                .map(key => (
                  <button
                    key={key}
                    type="button"
                    className="tab"
                    aria-pressed={tab === key}
                    onClick={() => setTab(key)}
                  >
                    <span>{intl.formatMessage(TAB_LABELS[key])}</span>
                    <span className="count">{tabCounts[key]}</span>
                  </button>
                ))}
            </div>
            <div className="controls">
              <div className="search-box">
                <SearchIcon size={15} aria-hidden="true"/>
                <input
                  type="search"
                  data-person-search
                  value={query}
                  onInput={event => setQuery(event.currentTarget.value)}
                  placeholder={searchLabel}
                  aria-label={searchLabel}
                />
              </div>
              <select
                aria-label={intl.formatMessage({ id: 'Sort by', defaultMessage: 'Sort by' })}
                value={sort}
                onChange={event => setSort(event.currentTarget.value as SortKey)}
              >
                {(['newest', 'oldest', 'rating', 'title'] as SortKey[]).map(key => (
                  <option key={key} value={key}>{intl.formatMessage(SORT_LABELS[key])}</option>
                ))}
              </select>
            </div>
          </div>

          {
            loading
              ? (
                <div className="grid">
                  {Array.from({ length: 6 }, (_, index) => <Placeholder key={index} className="pending"/>)}
                </div>
              )
              : visibleCredits.length
                ? (
                  <div className="grid">
                    {visibleCredits.map(credit => {
                      const roleLine =
                        credit.characters?.length
                          ? intl.formatList(credit.characters, NAME_LIST)
                          : credit.roles?.length
                            ? intl.formatList(credit.roles, NAME_LIST)
                            : undefined
                      return (
                        <Link
                          key={credit.id}
                          className="credit-card"
                          to={getRoutePath(Route.TITLE, { uri: asAggregatedUri(credit.uri), name: credit.title })}
                        >
                          {credit.cover ? <img className="cover" src={credit.cover} alt="" loading="lazy"/> : <div className="cover"/>}
                          <div className="body">
                            {
                              credit.year || credit.averageScore != null
                                ? (
                                  <div className="meta-row">
                                    {credit.year ? <span>{credit.year}</span> : undefined}
                                    {credit.averageScore != null ? <StarScore percent={credit.averageScore}/> : undefined}
                                  </div>
                                )
                                : undefined
                            }
                            <div className="title" dir="auto">{credit.title}</div>
                            {
                              roleLine
                                ? (
                                  <div className="role-row">
                                    {credit.characterImage ? <img className="char-thumb" src={credit.characterImage} alt="" loading="lazy"/> : undefined}
                                    <span className="role-text" dir="auto">{roleLine}</span>
                                  </div>
                                )
                                : undefined
                            }
                          </div>
                        </Link>
                      )
                    })}
                  </div>
                )
                : <div className="empty">{intl.formatMessage({ id: 'No credits found', defaultMessage: 'No credits found' })}</div>
          }

          {
            profile?.hasMore
              ? (
                <button type="button" className="load-more" disabled={loadingMore} onClick={() => void onLoadMore()}>
                  {loadingMore
                    ? intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })
                    : intl.formatMessage({ id: 'Load more', defaultMessage: 'Load more' })}
                </button>
              )
              : undefined
          }
        </section>
      </div>
    </div>
  )
}

export default PersonPage
