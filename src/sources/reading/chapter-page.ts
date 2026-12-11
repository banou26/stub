// What every platform's chapter page reader shares, with no imports: src/sources/reading/pages.ts imports each reader,
// so a reader importing a value back from there would make an import cycle.

/** A chapter's page answer for a chapter the platform says is not there. */
export const GONE = { kind: 'gone' } as const

/** A chapter's page answer for a page that shows no chapter, or shows another than the one asked. */
export const NOT_OPENED = { kind: 'not-opened' } as const

/** Whether an answer is a redirect, which no reader follows unless it says so. */
export const isRedirect = ({ status }: Pick<Response, 'status'>) => status >= 300 && status < 400

/** An attribute of an HTML tag, as the page writes it, entities included; nothing for a tag without it. */
export const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]

/**
 * A fetch of addresses through `fetch` with no header of stub's own, so every viewer's requests are the same and share
 * the relay's cached answers. When `fresh`, every address it asks carries one throwaway `_` parameter, the same on each
 * of them and new at each call of this function, so no cache answers them; two calls a millisecond apart or more never
 * share it.
 */
export const asking = (fetch: (url: string) => Promise<Response>, fresh: boolean) => {
  const token = fresh ? Date.now().toString(36) : undefined
  return (url: string | URL) => {
    const asked = new URL(url)
    if (token) asked.searchParams.set('_', token)
    return fetch(asked.href)
  }
}

/**
 * A page's answer: its pictures, with `more` beside them, when the page names the asked chapter and lists at least one
 * picture and every one it lists was read; else not opened.
 */
export const opened = <P, M extends object>(named: boolean, pictures: readonly (P | undefined)[], more?: M) =>
  named && pictures.length && pictures.every(picture => picture !== undefined)
    ? { kind: 'pictures' as const, pictures: pictures as P[], ...more }
    : NOT_OPENED
