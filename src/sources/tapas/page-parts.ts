// The parts of a Tapas episode's page stub's reader reads, found here for both of its reads: ./pages.ts reads them, and
// the page script that reads an episode on the viewer's own session (./session-page.ts) cuts the page down to them. It
// imports only src/sources/reading/chapter-page.ts, which imports nothing, so that page script carries no app code.

import { attribute } from '../reading/chapter-page'

/** The episode's own element's opening tag, `<div id="episode-<id>" ... data-ep-id="<id>">`; empty where there is none. */
export const unitOf = (page: string) => /<div\b[^>]*\sdata-ep-id="[^"]*"[^>]*>/.exec(page)?.[0] ?? ''

/** Whether Tapas filters the page, as it does an episode the reader has not unlocked or bought (2026-12-12). */
export const isFiltered = (page: string) => /\sclass="(?:[^"]*\s)?viewer--filtered[\s"]/.test(page)

/** Each `<img>` tag whose class names `content__img`, the episode's pictures, in reading order. */
export const pictureTagsOf = (page: string) => [...page.matchAll(/<img\b[^>]*>/g)]
  .map(([tag]) => tag)
  .filter(tag => attribute(tag, 'class')?.split(/\s+/).includes('content__img'))

// what ./pages.ts reads of the episode's element and of each picture
const UNIT = ['data-ep-id', 'data-ep-title', 'data-prev-id', 'data-next-id']
const PICTURE = ['data-src', 'width', 'height']

const kept = (opening: string, tag: string, names: string[]) => `<${opening}${names
  .map(name => [name, attribute(tag, name)] as const)
  .filter(([, value]) => value !== undefined)
  .map(([name, value]) => ` ${name}="${value}"`)
  .join('')}>`

/**
 * The least of `page` that ./pages.ts reads into the same answer as the whole page, one line each: the episode's
 * element with only its id, title and neighbours, a filtered page's mark, and each picture with only its address and
 * size, every value as the page writes it. Nothing else of the page is in it, whoever's session asked for it, and
 * nothing at all where the page's first episode element names another episode than `episode`, or none: ./pages.ts reads
 * such a page as not opened whatever else it holds, and that element may be one of the account's own.
 */
export const cut = (page: string, episode: string) => {
  const unit = unitOf(page)
  return attribute(unit, 'data-ep-id') !== episode ? '' : [
    kept('div', unit, UNIT),
    ...isFiltered(page) ? ['<div class="viewer--filtered">'] : [],
    ...pictureTagsOf(page).map(tag => kept('img class="content__img"', tag, PICTURE)),
  ].join('\n')
}
