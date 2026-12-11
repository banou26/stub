// The parts of a Tapas episode's page stub's reader reads, found here for both of its reads: ./pages.ts reads them, and
// the page script that reads an episode on the viewer's own session cuts the page down to them. It imports only
// src/sources/reading/chapter-page.ts, which imports nothing, so a page script built from it carries no app code.

import { attribute } from '../reading/chapter-page'

/** The episode's own element's opening tag, `<div id="episode-<id>" ... data-ep-id="<id>">`; empty where there is none. */
export const unitOf = (page: string) => /<div\b[^>]*\sdata-ep-id="[^"]*"[^>]*>/.exec(page)?.[0] ?? ''

/** Whether Tapas filters the page, as it does an episode the reader has not unlocked or bought (2026-12-12). */
export const isFiltered = (page: string) => /\sclass="(?:[^"]*\s)?viewer--filtered[\s"]/.test(page)

/** Each `<img>` tag whose class names `content__img`, the episode's pictures, in reading order. */
export const pictureTagsOf = (page: string) => [...page.matchAll(/<img\b[^>]*>/g)]
  .map(([tag]) => tag)
  .filter(tag => attribute(tag, 'class')?.split(/\s+/).includes('content__img'))
