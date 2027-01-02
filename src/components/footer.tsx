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
  border-top: 1px solid var(--stub-edge, rgba(255, 255, 255, 0.08));

  .wordmark {
    font-size: 1.8rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    color: var(--stub-text, rgba(255, 255, 255, 0.8));

    &:hover {
      color: var(--stub-text, #fff);
    }
  }

  .end {
    display: flex;
    align-items: center;
    gap: inherit;
    margin-inline-start: auto;
  }

  .version {
    font-size: 1.2rem;
    font-variant-numeric: tabular-nums;
    color: var(--stub-muted, rgba(255, 255, 255, 0.35));
  }

  .commit {
    /* dimmer than the version: it identifies a build for a bug report, it is not a thing to read */
    font-family: ui-monospace, monospace;
    color: var(--stub-muted, rgba(255, 255, 255, 0.25));
  }

  .nav-link {
    font-size: 1.4rem;
    white-space: nowrap;
    color: var(--stub-muted, rgba(255, 255, 255, 0.55));

    &:hover {
      color: var(--stub-text, #fff);
    }
  }

  /* The hit area extends into the padding above and below the line. */
  .end a {
    display: flex;
    flex: none;
    padding: 0.4rem;
    margin: -1.3rem -0.4rem;
    border-radius: 0.6rem;
    color: var(--stub-muted, rgba(255, 255, 255, 0.55));

    &:hover {
      color: var(--stub-text, #fff);
    }

    &:focus-visible {
      outline: 2px solid var(--stub-text, rgba(255, 255, 255, 0.8));
      outline-offset: 2px;
    }
  }

  @media (max-width: 768px) {
    gap: 1.6rem 1.2rem;
    padding: 2rem 1.5rem;

    /* Let the hash wrap under the version before moving the whole group to the next row. */
    .end {
      flex: 1 0 min-content;
      justify-content: flex-end;
      gap: 0;
      margin-inline-end: -1rem;
    }

    .version {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      column-gap: 0.3rem;
      line-height: 1.1rem;
    }

    /* The two 44 px targets meet at their edges. Only the last one uses the footer padding. */
    .end a {
      padding: 1.3rem;
      margin: -2.2rem 0;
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

// Discord mark from Simple Icons (CC0).
const DiscordMark = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
    <path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/>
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

  const feedback = intl.formatMessage({ id: 'Stub feedback on Discord', defaultMessage: 'Stub feedback on Discord' })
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
          className="discord"
          href="https://discord.gg/ng6MtBRjUV"
          target="_blank"
          rel="noreferrer noopener"
          aria-label={feedback}
          title={feedback}
        >
          <DiscordMark/>
        </a>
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
