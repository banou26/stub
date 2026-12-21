import type { ExtractorServerContext } from '../../worker/extractor'
import type { EpisodeAccess } from '../../generated/schema/types.generated'

import { READING_SITES } from '../reading/sites'
import { answerSeries, languageOf, makeUnit, numberUnits, readingResolvers, readWindows } from '../reading/units'

const site = READING_SITES.find(row => row.family === 'naver')!

export const { origin, name, icon } = site
export const originUrl = `https://${site.host}`
export const isApiOnly = false
export const supportedUris = [origin]

/**
 * Where a row's picture is drawn from: Naver names it on `image-comic.pstatic.net`, which answered 403 with no referrer
 * and with another site's, where this host answered the same bytes at the same path under `/thumb` to both (measured
 * 2026-12-11).
 */
export const PICTURES = 'https://shared-comic.pstatic.net/thumb'

/**
 * A row of a title's list. `no` is Naver's own count, `subtitle` the title it shows, and `serviceDateDescription` the
 * day it came out, `26.12.01`, or on a paid early row the days until it is free, `4일 후 무료`, which is no date.
 */
type Row = { no: number, subtitle: string, serviceDateDescription: string, thumbnailUrl?: string, charge: boolean }

/**
 * A window of 20 rows. Its paid early rows, newest first, are apart, and only the newest window holds them. A title
 * with a `dailyPass` lets an account read one of its bought rows free a day (24 hours on The Greatest Estate Developer).
 */
type List = { dailyPass: boolean, articleList: Row[], chargeFolderArticleList: Row[] }

const DAY = /^(\d{2})\.(\d{2})\.(\d{2})$/

// A row with no `charge` is read by anyone. A charged one is read free by an account once a day where the title has a
// daily pass, and bought otherwise, as a paid early row is until its wait ends.
const accessOf = (row: Row, dailyPass: boolean): EpisodeAccess => !row.charge ? 'NONE' : dailyPass ? 'ACCOUNT' : 'PAID'

const rowsOf = ({ dailyPass, chargeFolderArticleList, articleList }: List) => [
  ...chargeFolderArticleList.map(row => ({ ...row, access: accessOf(row, false) })),
  ...articleList.map(row => ({ ...row, access: accessOf(row, dailyPass) })),
]

// Two windows of 20 rows, the newest and the first: 2 requests, however long the list
const listOf = (titleId: string, ctx: Pick<ExtractorServerContext, 'fetch'>) => readWindows(
  ctx,
  ['DESC', 'ASC'].map(sort => `${originUrl}/api/article/list?titleId=${titleId}&page=1&sort=${sort}`),
  rowsOf,
  row => row.no,
)

const unitsOf = (id: string, titleId: string, rows: ReturnType<typeof rowsOf>) => {
  const language = languageOf(id)
  const numbers = numberUnits(rows.map(row => ({ title: row.subtitle, sequence: row.no })))
  return rows.map((row, index) => {
    const [, year, month, day] = DAY.exec(row.serviceDateDescription) ?? []
    return makeUnit({
      origin,
      id: `${id}-${row.no}`,
      mediaUri: `${origin}:${id}`,
      unit: 'CHAPTER',
      ...numbers[index],
      access: row.access,
      language,
      url: `${originUrl}/webtoon/detail?titleId=${titleId}&no=${row.no}`,
      titles: [{ language, title: row.subtitle }],
      thumbnails: row.thumbnailUrl ? [{ url: `${PICTURES}${new URL(row.thumbnailUrl).pathname}` }] : [],
      releaseDate: year && `20${year}-${month}-${day}`,
    })
  })
}

/** The public chapter list for one edition, without a reader session. */
export const publicUnits = async (id: string, ctx: Pick<ExtractorServerContext, 'fetch'>, titleId = id.slice(languageOf(id).length + 1)) => {
  return unitsOf(id, titleId, await listOf(titleId, ctx))
}

export const resolvers = readingResolvers(origin, (ids, ctx) => answerSeries(
  origin,
  ids,
  async id => id.slice(languageOf(id).length + 1),
  (id, titleId) => publicUnits(id, ctx, titleId),
))
