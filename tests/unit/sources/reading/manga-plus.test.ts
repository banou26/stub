import { parseHTML } from 'linkedom'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { chooseIssue, issueKey, listedIssues, mangaPlusTitle, viewerPlace } from '../../../../src/sources/reading/manga-plus'

const title = '100196'
const url = 'https://mangaplus.shueisha.co.jp'
const list = [{ id: '1030107', number: 51 }, { id: '1013625', number: 2 }, { id: '1013627', number: 1 }]
const key = issueKey(title, '1013627')
afterEach(() => vi.unstubAllGlobals())

test('only a complete official title address selects an edition', () => {
  expect(mangaPlusTitle(url + '/titles/100196')).toBe(title)
  for (const path of ['/titles/0', '/viewer/1013627', '/titles/100196?other=2', '.example.org/titles/100196', '@example.org/titles/100196']) {
    expect(mangaPlusTitle(url + path)).toBeFalsy()
  }
})

test('take only numbered chapters that the current publisher edition actually lists', () => {
  const row = (label: string, id: string, edition = title, host = 'jumpg-assets.tokyo-cdn.com') => `
    <div class="ChapterListItem-module_chapterListItem_ykICp">
      <img alt="thumbnail" data-src="https://${host}/secure/title/${edition}/chapter/${id}/chapter_thumbnail/222822.webp?expires=10">
      <p class="ChapterListItem-module_name_3h9dj">${label}</p>
    </div>`
  const html = row('#001', '1013627') + row('#002', '1013625') + row('#003', '43', '200097')
    + row('#004', '44', title, 'example.org') + row('Extra', '45') + row('#051', '1030107')
  vi.stubGlobal('document', parseHTML('<html><body>' + html + '</body></html>').document)
  vi.stubGlobal('location', new URL(url + '/titles/' + title))
  expect(listedIssues(title)).toEqual([list[2], list[1], list[0]])
  expect(listedIssues('200097')).toEqual([])
  vi.stubGlobal('location', new URL('https://example.org/titles/' + title))
  expect(listedIssues(title)).toEqual([])
})

test('the first chapter, the exact next chapter, saved page and Reread take precedence over a gap', () => {
  expect(chooseIssue(title, list, null, [])).toEqual({ ...list[2], page: 1 })
  expect(chooseIssue(title, list, null, [[key, 300, 0, 4]])).toEqual({ ...list[2], page: 3 })
  expect(chooseIssue(title, list, { progress: 1 }, [[key, 300, 0, 4]])).toEqual({ ...list[1], page: 1 })
  expect(chooseIssue(title, list, null, [[key, 4]])).toEqual({ ...list[1], page: 1 })
  expect(chooseIssue(title, list, null, [[issueKey(title, '1013625'), 5]])).toBeUndefined()
  expect(chooseIssue(title, list, { progress: 2 }, [])).toBeUndefined()
  expect(chooseIssue(title, [list[0]!], null, [])).toBeUndefined()
  expect(chooseIssue(title, list, { status: 'COMPLETED', progress: 54 }, [[key, 300, 0, 4]])).toEqual({ ...list[2], page: 1 })
})

test('a chapter leaving the catalogue cannot send Continue back to an older save', () => {
  const missing = issueKey(title, '9999')
  expect(chooseIssue(title, list, null, [[key, 300, 0, 4], [missing, 800, 0, 6]])).toBeUndefined()
  expect(chooseIssue(title, list, null, [[missing, 6]])).toBeUndefined()
  expect(chooseIssue(title, list, null, [[issueKey('1001967', '9999'), 6]])).toEqual({ ...list[2], page: 1 })
  expect(chooseIssue(title, list, { progress: 1 }, [[missing, 6]])).toEqual({ ...list[1], page: 1 })
})

test('a page number belongs only to its chapter, and tracking never moves another chapter', () => {
  vi.stubGlobal('document', parseHTML('<p class="Viewer-module_pageNumber_2Ma3Q">3 <span>/ 59</span></p>').document)
  vi.stubGlobal('location', new URL(url + '/viewer/1013627'))
  expect(viewerPlace({ id: '1013627' })).toEqual({ chapter: '1013627', current: 3, total: 59 })
  expect(viewerPlace({ id: '1013625', page: 9 })?.chapter).toBe('1013627')
  vi.stubGlobal('location', new URL('https://example.org/viewer/1013627'))
  expect(viewerPlace({ id: '1013627' })).toBeUndefined()
})

test('a rebuilt viewer still seeks until the reader takes over', () => {
  const dom = parseHTML('<html><body><p class="Viewer-module_pageNumber_test">2 / 59</p></body></html>')
  vi.stubGlobal('document', dom.document)
  vi.stubGlobal('location', new URL(url + '/viewer/1013627'))
  vi.useFakeTimers()
  try {
    const rebuild = () => {
      const surface = dom.document.createElement('div')
      surface.className = 'zao-surface'
      dom.document.querySelector('.zao-surface')?.remove()
      dom.document.body.append(surface)
      surface.innerHTML = '<div class="zao-container"></div>'.repeat(3)
      surface.scrollTop = 0
      const target = surface.lastElementChild!
      Object.defineProperty(target, 'offsetHeight', { value: 570 })
      Object.defineProperty(target, 'getBoundingClientRect', { value: () => ({ top: 174 }) })
      viewerPlace({ id: '1013627', page: 3 })
      return surface.scrollTop
    }
    expect(rebuild()).toBe(174)
    expect(rebuild()).toBe(174)
    dom.document.dispatchEvent(new dom.Event('wheel'))
    expect(rebuild()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})
