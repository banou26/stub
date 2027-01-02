import { css } from '@emotion/react'
import { ChevronRight } from 'lucide-react'
import { Link } from 'wouter'

const titleStyle = css`
  margin: 0;
  /* positioned, so the theater's picture, which hangs below its own box, paints under it rather than over it */
  position: relative;
  /* A row is a flex COLUMN, which blockifies this heading and stretches it across the viewport, so the heading's box
     (and its hover and focus ring) ran the full width of the screen for a few words of text. Cross-axis start keeps
     the box the size of the words in it. */
  align-self: flex-start;
  margin-inline-start: 10rem;
  font-size: 4rem;
  font-weight: bold;
  color: var(--stub-text, rgb(255, 255, 255));
  text-shadow: var(--stub-heading-shadow, rgba(0, 0, 0, 0.8) -1px -1px 0px, rgba(0, 0, 0, 0.8) -1px 1px 0px, rgba(0, 0, 0, 0.8) 1px -1px 0px, rgba(0, 0, 0, 0.8) 1px 1px 0px);
  padding-bottom: 0.5rem;
  user-select: none;

  &:has(> a) {
    padding-bottom: 0;
  }

  a {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding-bottom: 0.5rem;
    color: inherit;
    text-decoration: none;
  }

  a:focus-visible {
    outline: 2px solid var(--stub-text, rgba(255, 255, 255, 0.85));
    outline-offset: 0.4rem;
    border-radius: 0.4rem;
  }

  a .more {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 3.2rem;
    height: 3.2rem;
    border-radius: 50%;
    border: 1px solid var(--stub-edge, rgba(255, 255, 255, 0.22));
    background: var(--stub-hover, rgba(255, 255, 255, 0.12));
    color: var(--stub-text, rgba(255, 255, 255, 0.9));
    transition: background 150ms ease, border-color 150ms ease, transform 150ms ease;
  }

  a .more svg {
    width: 2rem;
    height: 2rem;
  }

  /* centred halfway between the capitals' middle and the small letters', where the script has small letters: the
     capitals' middle sits 0.09em above the small letters' in Montserrat */
  a .more:not(:lang(ar)):not(:lang(he)):not(:lang(hi)):not(:lang(ja)):not(:lang(ko)):not(:lang(th)):not(:lang(zh)) {
    translate: 0 0.045em;
  }

  a:hover .more,
  a:focus-visible .more {
    background: var(--stub-hover, rgba(255, 255, 255, 0.24));
    border-color: var(--stub-edge, rgba(255, 255, 255, 0.45));
    color: var(--stub-text, #fff);
    transform: translateX(0.3rem);
  }

  a:hover .more:dir(rtl),
  a:focus-visible .more:dir(rtl) {
    transform: translateX(-0.3rem);
  }

  @media (prefers-reduced-motion: reduce) {
    a .more {
      transition: none;
    }

    a:hover .more,
    a:focus-visible .more,
    a:hover .more:dir(rtl),
    a:focus-visible .more:dir(rtl) {
      transform: none;
    }
  }

  @media (max-width: 768px) {
    margin-inline-start: 1.5rem;
    font-size: 2.4rem;

    a {
      gap: 0.6rem;
    }

    a .more {
      width: 2.2rem;
      height: 2.2rem;
    }

    a .more svg {
      width: 1.4rem;
      height: 1.4rem;
    }
  }
`

/** A home row's heading, first in the row's flex column: a link to the row's own page with a chevron cue when it has one. */
const RowTitle = ({ title, to }: { title: string, to?: string }) => (
  <h2 css={titleStyle} className='title'>
    {
      to
        ? (
          <Link to={to}>
            {title}
            <span className='more' aria-hidden='true'>
              <ChevronRight strokeWidth={2.5} aria-hidden='true'/>
            </span>
          </Link>
        )
        : title
    }
  </h2>
)

export default RowTitle
