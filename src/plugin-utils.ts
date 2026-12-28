const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

const LEADING_TAG = /^\s*(?:\[[^\]]*\]|【[^】]*】|\{[^}]*\})/
const EXTENSION = /\.(?:mkv|mp4|m4v|avi|webm|ts)$/i
const EPISODE = /\s-\s*\d{1,4}(?:v\d+)?\b|[ ._](?:s\d{1,3}e\d{1,4}(?:v\d+)?|(?:ep?|episode) ?\d{1,4}(?:v\d+)?|\d{2,4}(?=\s+-\s+[^\d\s]))(?![a-z0-9])/i
const FIELD = /[[\]{}()【】|]|\s[+/]\s/
const SEASON = / (?:s\d{1,3}|\d{1,2}(?:st|nd|rd|th) season|(?:season|saison|part|cour|chapter|movie) (?:\d+|[ivx]+)|ii|iii|iv|vi{0,3}|ix)(?: |$)|第[一二三四五六七八九十百零\d]+[季期]/u
const EDITION = / (?:v\d+|\d{3,4}[pi]|(?:19|20)\d\d|\d{1,4}v\d+|vol \d+)(?: |$)| (?:movie|ova|oad)$/
const ONE_WORD = /^[\p{Script=Latin}\p{N}]+$/u

// Both sides use the same spelling for width variants, separators and season labels.
const titleOf = (text: string) => text.toLowerCase()
  .replace(/×/g, 'x').replace(/&|\bund\b/g, ' and ').replace(/['’`]/g, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  .split(SEASON, 1)[0]!.split(EDITION, 1)[0]!.trim()

const compact = (text: string) => text.replaceAll(' ', '')

/**
 * Compile alternate spellings of one title into a reusable name filter.
 * Supply translated names explicitly. A match can span seasons of the same series,
 * so check the season and episode separately before choosing an item.
 */
export const titleMatcher = (aliases: readonly string[]) => {
  const titles = new Set(aliases.map(alias => titleOf(alias.normalize('NFKC').replace(/\([^()]*\)$/, ''))).filter(Boolean))
  const exact = new Set([...titles].map(compact))
  const phrases = [...titles].filter(title => !ONE_WORD.test(title))
  // Two-character aliases need word boundaries, so 银魂 does not match 银魂乱舞.
  const unspaced = phrases.filter(title => CJK.test(title) && title.length >= 3).map(compact)

  const matches = (field: string) => {
    const title = titleOf(field)
    if (!title) return false
    const key = compact(title)
    if (exact.has(key) || unspaced.some(alias => key.includes(alias))) return true

    // An episode or subtitle can follow a single word, but the word alone inside another title is too weak.
    const head = field.split(/\s[-+]/, 1)[0]!
    if (head !== field && exact.has(compact(titleOf(head)))) return true
    if (/ \d{2,4}$/.test(title) && titles.has(title.slice(0, title.lastIndexOf(' ')))) return true

    // Either side can give the franchise alone. An abbreviated prefix needs two words and six characters.
    const padded = ` ${title} `
    return phrases.some(alias => padded.includes(` ${alias} `)
      || (title.includes(' ') && key.length >= 6 && alias.startsWith(`${title} `)))
  }

  return (name: string): boolean => name.normalize('NFKC').replace(LEADING_TAG, '').trim().replace(EXTENSION, '')
    .split(EPISODE, 1)[0]!.split(FIELD).some(matches)
}
