/** A publisher's chapter link, with only the metadata that the series page actually states. */
export type Entry = {
  url: string
  title: string
  number?: number
  access?: 'none' | 'account' | 'paid'
  releaseDate?: string
  language?: string
}

/** Only the series and chapter paths a given publisher supports may be requested or displayed. */
export type ReaderSite = {
  origin: string
  name: string
  host: string
  aliases?: string[]
  language: string
  series: (url: URL) => boolean
  catalogue?: (url: URL) => URL
  parse: (html: string, url: URL) => Entry[]
  chapter: (url: URL) => boolean
}
