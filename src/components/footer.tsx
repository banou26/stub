import { css } from '@emotion/react'
import { useIntl } from 'react-intl'
import { Link, useRoute } from 'wouter'

import { getRouterRoutePath, getRoutePath, Route } from '../router/path'
import { askForTop } from '../router/scroll-reset'

const style = css`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2rem;
  margin-top: 4rem;
  padding: 2.5rem 3rem;
  border-top: 1px solid rgba(255, 255, 255, 0.08);

  .wordmark {
    font-size: 1.8rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    color: rgba(255, 255, 255, 0.8);

    &:hover {
      color: #fff;
    }
  }

  /* the version and the mark, which never wraps away from it */
  .end {
    display: flex;
    align-items: center;
    gap: inherit;
    margin-inline-start: auto;
  }

  .version {
    font-size: 1.2rem;
    font-variant-numeric: tabular-nums;
    color: rgba(255, 255, 255, 0.35);
  }

  .commit {
    /* dimmer than the version: it identifies a build for a bug report, it is not a thing to read */
    font-family: ui-monospace, monospace;
    color: rgba(255, 255, 255, 0.25);
  }

  .nav-link {
    font-size: 1.4rem;
    white-space: nowrap;
    color: rgba(255, 255, 255, 0.55);

    &:hover {
      color: #fff;
    }
  }

  /* the link's box drawn over the gap and the footer's padding: on the row it takes the mark's width and no height, so
     the row is as tall as without it and wraps where it did */
  .source {
    display: flex;
    padding: 0.4rem;
    margin: -1.3rem -0.4rem;
    border-radius: 0.6rem;
    color: rgba(255, 255, 255, 0.55);

    &:hover {
      color: #fff;
    }

    &:focus-visible {
      outline: 2px solid rgba(255, 255, 255, 0.8);
      outline-offset: 2px;
    }
  }

  @media (max-width: 768px) {
    gap: 1.2rem;
    padding: 2rem 1.5rem;

    /* a finger's 44 px */
    .source {
      padding: 1.3rem;
      margin: -2.2rem -1.3rem;
    }
  }
`

// the brand, never translated
const WORDMARK = 'stub'

// the repository the privacy page links
const REPOSITORY = 'https://github.com/banou26/stub'

// GitHub's mark as lucide draws it, its two strokes one path so they never overlap: lucide drops its brand icons in 1.0
const GitHubMark = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4M9 18c-4.51 2-5-2-7-2"/>
  </svg>
)

export const Footer = () => {
  const intl = useIntl()
  // a version reads alike in every language
  const version = `v${__STUB_VERSION__}`
  const [onWatch] = useRoute(getRouterRoutePath(Route.WATCH))
  const [onChapter] = useRoute(getRouterRoutePath(Route.READ))
  const [onBook] = useRoute(getRouterRoutePath(Route.READ_BOOK))
  const [onLoginCallback] = useRoute(getRouterRoutePath(Route.LOGIN_CALLBACK))

  if (onWatch || onChapter || onBook || onLoginCallback) return null

  return (
    <footer css={style}>
      <Link to={getRoutePath(Route.HOME)} className="wordmark" onClick={askForTop}>{WORDMARK}</Link>
      <Link to={getRoutePath(Route.LEGAL)} className="nav-link">{intl.formatMessage({ id: 'Legal', defaultMessage: 'Legal' })}</Link>
      <Link to={getRoutePath(Route.PRIVACY)} className="nav-link">{intl.formatMessage({ id: 'Privacy', defaultMessage: 'Privacy' })}</Link>
      <span className="end">
        {/* a page with no commit meta reads `commit undefined` as before, where a missing value would fail the message */}
        <span
          className="version"
          title={intl.formatMessage({ id: 'stub v{version}, commit {commit}', defaultMessage: 'stub v{version}, commit {commit}' }, { version: __STUB_VERSION__, commit: String(__STUB_COMMIT__) })}
        >
          {version} <span className="commit">{__STUB_COMMIT__}</span>
        </span>
        <a
          className="source"
          href={REPOSITORY}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={intl.formatMessage({ id: 'Source code', defaultMessage: 'Source code' })}
          title={intl.formatMessage({ id: 'Source code', defaultMessage: 'Source code' })}
        >
          <GitHubMark/>
        </a>
      </span>
    </footer>
  )
}

export default Footer
