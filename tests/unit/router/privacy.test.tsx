// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount } from '../components/dom'

import { afterEach, expect, test } from 'vite-plus/test'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { STORED } from '../../../src/router/privacy/stored-data'
import { providers } from '../../../src/sources/publishers/providers'
import { READING_SITES } from '../../../src/sources/reading/sites'
import { PICTURES } from '../../../src/sources/webtoon/extractor'
import { PICTURES as NAVER_PICTURES } from '../../../src/sources/naver/extractor'
import { FRONTEND_GRAPHQL_URL } from '../../../src/sources/anilist/frontend'
import { asksViewerDirectly, DIRECT_FETCH_ORIGINS } from '../../../src/worker/direct-fetch'

const { default: Privacy } = await import('../../../src/router/privacy')

// The privacy page has to say what stub keeps today (HOR-225, fact 7). It said everything but the
// watch list went when the tab closed, while the keys, the added sources, the layout and the site
// sign-ins all outlive it.

const hosts: HTMLElement[] = []
afterEach(() => { while (hosts.length) unmount(hosts.pop()!) })

const text = () => {
  const host = mount(<Router hook={memoryLocation({ path: '/privacy' }).hook}><Privacy/></Router>)
  hosts.push(host)
  return { host, text: host.textContent!.replace(/\s+/g, ' ') }
}

test('no longer says that everything else goes with the tab', () => {
  expect(text().text).not.toMatch(/everything else stub holds is cleared when you close or refresh the tab/i)
  expect(text().text).not.toMatch(/stores nothing persistently/i)
})

// HOR-1026 (stub in the viewer's language): the page stays in English, so a French page must not read it as French
test('is marked English', () => {
  document.documentElement.setAttribute('lang', 'fr')
  try {
    expect(text().host.querySelector('h1')?.closest('[lang]')?.getAttribute('lang')).toBe('en')
  } finally {
    document.documentElement.removeAttribute('lang')
  }
})

test('names everything stub keeps, from the list the completeness test pins', () => {
  const { text: page } = text()
  for (const item of STORED) expect(page, item.id).toContain(item.title)
})

test('distinguishes the sound output picker from music recognition', () => {
  const { text: page } = text()
  expect(page).toContain('When you choose Sound output')
  expect(page).toContain('microphone access to show device names')
  expect(page).toContain('stops all microphone tracks as soon as it finishes checking')
  expect(page).toContain('Your output choice lasts only for the current page.')
  expect(page).toContain('Music recognition never uses your microphone.')
  expect(page).toContain('up to eight seconds of player audio to Magni')
})

test('the Social shelf keeps the selection without a separate copy of the artwork or a dedicated search provider', () => {
  const { text: page } = text()
  expect(page).toContain('Social saves your chosen titles with your page. The widget keeps no separate copy of your picks in browser storage.')
  expect(page).not.toContain('chosen titles and cover references')
  expect(page).not.toContain('When you search for an anime to add, it sends your search to')
})

test('recent titles follow the visitor’s access to Social posts, with a private link to Social’s policy', () => {
  const { host, text: page } = text()
  const link = host.querySelector('a[href="https://social.fkn.app/privacy"]')
  expect(link?.textContent).toBe('Social’s privacy policy')
  expect(link?.getAttribute('target')).toBe('_blank')
  expect(link?.getAttribute('rel')?.split(' ')).toEqual(expect.arrayContaining(['noreferrer', 'noopener']))
  expect(page).toContain('Watched and read lately shows titles from the Stub posts each visitor can see on Social.')
  expect(page).toContain('It does not read your private tracker lists.')
})

test('episode notifications name what is visible and how to turn them off', () => {
  const { text: page } = text()
  expect(page).toContain('The show name and episode number can appear on your lock screen.')
  expect(page).toContain('FKN uses a code on this device to avoid repeating the same alert within a day.')
  expect(page).toContain('You can turn off New episodes in Stub’s Permissions in FKN.')
  expect(page).toContain('In FKN for Android, each Stub website asks separately')
  expect(page).toContain('the next four weeks')
  expect(page).toContain('matches AniList’s public schedule to your Watching list on this device')
  expect(page).toContain('Your phone keeps the show name, episode number, release time, link and alert code')
  expect(page).toContain('even when Stub and FKN are closed')
  expect(page).toContain('Notify when Stub is closed')
  expect(page).toContain('once an hour while your browser runs')
  expect(page).toContain('Stop notifications in Tracking settings')
  expect(page).toContain('no titles, links, account details or viewing progress')
})

test('public tracker reads name the permission, the addresses each service receives and the limit of the MyAnimeList feed', () => {
  const { text: page } = text()
  expect(page).toContain('Show friends’ activity on titles')
  expect(page).toContain('AniList and Trakt receive the linked username and your IP address')
  expect(page).toContain('MyAnimeList receives the linked username and the IP address of FKN’s proxy')
  expect(page).toContain('recent public anime and manga updates')
  expect(page).toContain('show which episode a friend reached from the same public list')
  expect(page).toContain('The matches stay in memory')
})

// STUB-58 (publish what you watch to your Social profile)
test('says what Post to FKN Social and watch party connections share', () => {
  const { host, text: page } = text()
  expect(page).toContain('stub posts to your Social page each time a save in a title\'s tracking row starts it, raises its episode count or completes it: the title, its cover, the episode and a link to its page on stub.')
  expect(page).toContain('If you turn on Share live activity in Settings, under Tracking, and allow it on Social, stub sends what you are watching while it plays and for two minutes after you pause it: the title, the episode, its picture, your playback progress and a link to the watch page. The link includes the selected source and the plugin addresses in your URL.')
  expect(page).toContain('A title your choices keep out is not shared, as it would not be posted, and a change to them applies at once.')
  expect(page).toContain('If you turn on Share live activity with friends in Social, your Social friends can see this activity even when Discord is paused or disconnected.')
  expect(page).toContain('You can change that choice from Friends on Social in Tracking.')
  expect(page).toContain('The invitation can appear on Discord and on the live activity card your friends see in Social.')
  expect(page).toContain('Stub keeps parties you start yourself private.')
  expect(page).toContain('Anyone with that link can join and follow your playback.')
  expect(page).toContain('silently connects to Social in the background and shares your verified Social profile, display name and avatar with other signed-in party participants.')
  expect(page).toContain('If you choose Show friends from Social and allow it in Social, Stub can also recognize your friends in the room')
  expect([...host.querySelectorAll('a')].map(link => link.getAttribute('href'))).toContain('/settings#tracking')
})

// the owner's words of 2026-12-12, right after what a video shares; src/router/read/live-activity.ts keeps them
test("says a chapter read in stub's reader is shared the same way, from the first scroll, and never where you are in it", () => {
  const { text: page } = text()
  expect(page).toContain("the plugin addresses in your URL. A chapter you read in stub's reader is shared the same way, from your first scroll in it until two minutes pass without one, then as paused for two more minutes: the book, the chapter's number, the book's cover and a link to its page on stub, and never where you are in the chapter. A title your choices")
})

// the owner's answer of 2026-12-09: Light Novels left the switches, and a novel is never posted
test("says which titles Post to FKN Social posts: a manga's or a webtoon's start, reads and end, no novel, the categories, and the genres and tags kept out", () => {
  const { host, text: page } = text()
  expect(page).toContain('A manga or a webtoon is posted when you pick Reading, once when a raise of its chapters or volumes puts it on your lists from no status, with no chapter or volume in the post, and when it is completed; any other raise of a chapter or a volume is posted with its number once you have allowed reading posts on Social, the latest one alone when you raise several within half an hour. A novel or a light novel is never posted.')
  expect(page).toContain('You choose the categories posted, Anime, Series and Movies until you change them, and Manga and Webtoons once you turn them on, and the genres and tags whose titles are never posted, where 18+ stands for every title AniList marks adult.')
  expect(page).toContain('While a category of its kind, videos or reads, is off, or you keep any genre or tag out, a save made before a title\'s details are known is not posted, and while you keep any out, an anime, a manga or a webtoon is posted only once AniList has answered for it.')
  const posts = [...host.querySelectorAll('p')].find(p => p.textContent!.includes('If you turn on Post to FKN Social'))?.textContent
  expect(posts, 'the control: the paragraph').toContain('videos or reads')
  expect(posts, 'no book named in what it posts, since the owner\'s word there is reads').not.toMatch(/\bbooks?\b/i)
  expect(page).toContain('Turning the switch off stops new posts, and a change applies from the next post.')
})

test('names the shared session, its sign-out scope and where to sign out', () => {
  const { host, text: page } = text()
  expect(page).toContain('For sites using the shared FKN session')
  expect(page).toContain('for every fkn.app app on this device')
  const links = [...host.querySelectorAll('a')].map(link => link.getAttribute('href'))
  expect(links).toContain('/settings#sources')
  expect(links, 'Settings has no Accounts category').not.toContain('/settings#accounts')
})

test("says a removed list entry stays as a record that it was removed, and that nothing clears it yet", () => {
  const { text: page } = text()
  expect(page).not.toMatch(/your watch list stays until you remove its entries/i)
  expect(page).toContain('Removing an entry keeps a record that it was removed')
  expect(page).toContain('There is no way to clear these records yet')
})

test('says how each thing is cleared now that Settings has no Data section', () => {
  const { host, text: page } = text()
  expect(page).not.toMatch(/can be seen and cleared in Settings/i)
  expect(page).not.toMatch(/under Data/i)
  expect([...host.querySelectorAll('a')].map(link => link.getAttribute('href'))).not.toContain('/settings#data')
  expect([...host.querySelectorAll('a')].map(link => link.getAttribute('href'))).toContain('/settings#plugins')
  expect(page).toContain('You sign out of a site in Settings, under Sources, and remove a source you added in Settings, under Plugins.')
  expect(page).toContain("Clearing this site's data in your browser removes everything stub keeps in this browser.")
})

test("a sign out removes that site's cookies, and the FKN window is the case without the extension", () => {
  const { text: page } = text()
  expect(page).toContain("Without the FKN browser extension, you sign in on each site's own page, in an FKN window")
  expect(page).toContain("removes that site's cookies from FKN")
})

test('explains which Calendar sign-ins travel, the choice for each site and the scope of sign-out', () => {
  const { text: page, host } = text()
  expect(page).toContain('When a feature first needs website access')
  expect(page).not.toContain('On your first visit, Stub asks')
  expect(page).toContain('When connected to FKN, open Sources and choose Sign in.')
  expect(page).toContain('If you decline, the sign-in stays on this device.')
  expect(page).toContain('AniList, MyAnimeList, Simkl and Trakt')
  expect(page).toContain('Save them to your FKN account')
  expect(page).toContain('FKN saves an encrypted copy of that tracker’s cookies for Stub.')
  expect(page).not.toContain('Save it to your FKN account')
  expect(page).toContain('You choose separately for each tracker.')
  expect(page).toContain('Trakt and Crunchyroll across Stub websites and devices')
  expect(STORED.find(item => item.id === 'calendar-trackers')?.what).toContain('AniList, MyAnimeList, Simkl, Trakt or Crunchyroll')
  expect(STORED.find(item => item.id === 'site-sign-ins')?.what).toContain('For a saved Trakt sign-in, Stub leaves that cache unused.')
  expect(page).toContain('Signing out in Stub ends this sign-in on this device')
  expect(page).toContain('remove all of Stub’s saved sign-ins together')
  expect(host.querySelector('a[href="https://fkn.app/account#website-sign-ins"]')?.textContent).toBe('Website sign-ins')
  expect(STORED.find(item => item.id === 'site-sign-ins')?.lasts).toContain('The saved copy stays in your FKN account')
  expect(page).not.toContain('in a cookie jar every fkn.app app shares')
})

test('the private list export names the exclusions and the copy left after a clear', () => {
  const { text: page } = text()
  expect(page).toContain('Export My list')
  expect(page).toContain('the connected tracker lists you select')
  expect(page).toContain('sign-ins, account identifiers, server addresses, plugin settings and links to personal files')
  expect(page).toContain('Clearing history in Stub does not remove a downloaded copy.')
})

test('says the relay keeps a copy of each answer, rather than only connection metadata', () => {
  const { text: page } = text()
  expect(page).not.toMatch(/processes only the connection metadata/i)
  expect(page).toContain('keeps a copy of each answer for a while')
})

test('names Prime Video among the sign-ins FKN keeps on the cloud, and among the states stub remembers', () => {
  const { text: page } = text()
  expect(page).toContain('stub plays Crunchyroll and Prime Video')
  expect(STORED.find(item => item.id === 'site-sign-ins')?.what).toContain('Prime Video')
  expect(STORED.find(item => item.id === 'site-status')?.what).toContain('Prime Video')
})

test('explains when the Crunchyroll plan is checked and that it stays in this tab', () => {
  const { text: page } = text()
  expect(page).toContain('checks your sign-in, reads your watch history or updates it, Crunchyroll can also say whether you have Premium')
  expect(page).toContain('in this tab to prefer a source you can play. It does not save your plan.')
})

// HOR-1033: Play asks a viewer signed in to a site here before to sign in again, so that mark is kept
test('says the sign-in states keep whether you were signed in to each site before', () => {
  const item = STORED.find(each => each.id === 'site-status')
  expect(item?.what).toContain('whether you were signed in to it on this browser before')
  expect(item?.lasts).toContain("That you were signed in before stays through the sign outs stub finds after it, and goes when you sign out in stub's Settings")
})

// a browser-asked host sees the viewer's address, so the page names exactly the hosts src/worker/direct-fetch.ts lists
test('names every host stub asks from the browser, and of their services only AniList, whose fallback is relayed, as proxied', () => {
  const { host, text: page } = text()
  const intro = [...host.querySelectorAll('p')].find(p => p.textContent!.includes('asked from your browser instead, not through the proxy'))
  const items = [...intro?.nextElementSibling?.querySelectorAll('li') ?? []]
  expect(items.map(item => item.querySelector('.host')!.textContent!).sort()).toEqual([...DIRECT_FETCH_ORIGINS].map(origin => new URL(origin).host).sort())
  const proxied = /through the FKN platform proxy, which then reaches third-party services such as (.*?)\. The proxy requires no account/.exec(page)?.[1]
  expect(proxied).toBeDefined()
  expect(asksViewerDirectly(FRONTEND_GRAPHQL_URL)).toBe(false)
  expect(items.map(item => item.firstChild!.textContent!.trim()).filter(service => proxied!.includes(service))).toEqual(['AniList'])
})

test('names every reading site a manga\'s or a webtoon\'s page asks for its chapters, and the hosts their pictures load from', () => {
  const { host, text: page } = text()
  const intro = [...host.querySelectorAll('p')].find(p => p.textContent!.includes('ask the reading sites its AniList entry links'))
  const items = [...intro?.nextElementSibling?.querySelectorAll('li') ?? []]
  expect(items.map(item => item.querySelector('.host')!.textContent)).toEqual([...READING_SITES, ...providers].map(site => site.host))
  expect(items.map(item => item.firstChild!.textContent!.trim())).toEqual([...READING_SITES, ...providers].map(site => site.name))
  expect(page).toContain('with nothing of yours in the request')
  for (const picture of [new URL(PICTURES).host, 'us-a.tapas.io', new URL(NAVER_PICTURES).host, 'cdn-scissors.gigaviewer.com']) expect(page, picture).toContain(picture)
})

test('says a chapter opened in stub\'s reader is read from its site\'s chapter page the same way, its pictures from the same image server', () => {
  const { host, text: page } = text()
  expect(page).toContain('A chapter opened in stub\'s reader is read from that site\'s chapter page the same way (www.webtoons.com for WEBTOON), and its pictures load from the same image server.')
  const lists = [...host.querySelectorAll('p')].find(p => p.textContent!.includes('ask the reading sites its AniList entry links'))
  expect(lists?.nextElementSibling?.nextElementSibling?.textContent?.replace(/\s+/g, ' ').trim(), 'right after the chapter lists\' sentence and its sites').toMatch(/^A chapter opened in stub's reader/)
  expect(READING_SITES.filter(site => site.reads).map(site => site.name), 'the sites it reads, each named with its hosts above').toEqual(['WEBTOON', 'Tapas', 'Naver Webtoon'])
})

// the reader's pages cut at gaps read a chapter's pictures through FKN
test('says a chapter read in pages cut at gaps loads its pictures through the proxy, right after the image server, and keeps nothing of them', () => {
  const { host, text: page } = text()
  expect(page).toContain('and its pictures load from the same image server. If you choose pages cut at gaps, stub loads that chapter\'s pictures through the proxy, so it can look for the gaps on your device. It keeps nothing of them and sends them nowhere else.')
  const read = [...host.querySelectorAll('p')].find(p => p.textContent!.includes('A chapter opened in stub\'s reader'))
  expect(read?.textContent?.includes('pages cut at gaps'), 'in the reader\'s paragraph').toBe(true)
})

// the words proposed to the owner for Tapas's log in (APP-1407)
test('says stub opens the Tapas chapters the account can read, and asks Tapas again with its session for one Tapas did not open', () => {
  const { host, text: page } = text()
  expect(page).toContain('stub plays Crunchyroll and Prime Video, opens the Tapas chapters your account can read in its reader, and tracks your AniList, MyAnimeList, Simkl and Trakt lists with your own accounts on those sites. Without the FKN browser extension')
  const read = [...host.querySelectorAll('p')].find(p => p.textContent!.includes('A chapter opened in stub\'s reader'))
  expect(read?.textContent?.replace(/\s+/g, ' ').trim(), 'right after the sentence on the reader').toBe('A chapter opened in stub\'s reader is read from that site\'s chapter page the same way (www.webtoons.com for WEBTOON), and its pictures load from the same image server. If you choose pages cut at gaps, stub loads that chapter\'s pictures through the proxy, so it can look for the gaps on your device. It keeps nothing of them and sends them nowhere else. stub first tries to open each chapter without using your Tapas account. If Tapas won’t open it and you’ve logged in to Tapas through stub, stub tries again using your account. Tapas can link that request to you.')
})

test('says what a source added in Settings or by a link is told of the viewer: the languages, and what they entered for it', () => {
  const { text: page } = text()
  expect(page).toContain("Sources you add in Settings, or that a link adds, are told the language you picked there, or else your browser's, and the audio and subtitle languages you picked there or last picked in a player")
  expect(page).toContain('A source also receives what you enter for it there, such as an access key, and its own code decides where that goes.')
})

test('says what is entered for a source follows the FKN account, encrypted in this browser', () => {
  const { text: page } = text()
  expect(page).toContain("Signed in to FKN, it is your account's, so every stub site and device you sign in on gets it.")
  expect(page).not.toContain('you enter it again on each site and device')
})

test('names the theme catalogue, the trailer embeds and the fonts, plus SauceNAO frame search', () => {
  const { text: page } = text()
  for (const host of ['graphql.animethemes.moe', 'ftube.fkn.app', 'fonts.googleapis.com', 'fonts.gstatic.com', 'saucenao.com']) expect(page, host).toContain(host)
  expect(page).not.toContain('youtube.fkn.app')
  expect(page).not.toContain('v.animethemes.moe')
  expect(page).not.toContain('www.youtube.com')
  expect(page).toContain('opens SauceNAO (saucenao.com) in an attached frame and sends that picture there')
})

test('discloses added source player frames and omits external player host lists', () => {
  const { text: page } = text()
  expect(page).toContain('Sources you add in Settings run their own code in an isolated frame.')
  expect(page).toContain('A source can use the FKN extension to load its site and show a verification page in your browser session.')
  expect(page).toContain('The site then sees your IP address. If the extension is unavailable, FKN can load the page through its proxy.')
  expect(page).toContain('that player or host sees your IP address and handles connections under its own privacy policy.')
  expect(page).not.toContain('VPN by default')
  expect(page).not.toContain('direct from your browser')
})

test('comments name when Stub asks, how they travel and which sites receive profile picture requests', () => {
  const { text: page } = text()
  expect(page).toContain('When you reach the comments below a chapter or open the comments panel, Stub asks WEBTOON, Naver Webtoon and Tapas')
  expect(page).toContain('the FKN proxy, which keeps an encrypted copy of each response for up to an hour.')
  expect(page).toContain('Opening AniList discussions sends the title ID, and opening a thread sends its ID')
  expect(page).toContain('When you open comments for an episode or film, your browser asks AniList or Trakt for the discussion.')
  expect(page).toContain('It may also ask ani.zip to match the episode.')
  expect(page).toContain('Profile pictures load from s4.anilist.co, media.trakt.tv, secure.gravatar.com, us-a.tapas.io, kw-wcommunity-phinf.pstatic.net or kw-swcommunity-phinf.pstatic.net.')
  expect(page).toContain('Stub reads comments without signing you in and does not save comments to your device or FKN account.')
})
