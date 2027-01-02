import { css } from '@emotion/react'
import { Link } from 'wouter'

import LegalDoc from '../../components/legal-doc'
import { providers } from '../../sources/publishers/providers'
import { READING_SITES } from '../../sources/reading/sites'
import { STORED } from './stored-data'

const keptStyle = css`
  display: flex;
  flex-direction: column;
  gap: 1rem;
  margin: 0 0 1.6rem;

  li {
    font-size: 1.5rem;
    line-height: 1.7;
    padding-left: 1.4rem;
    border-left: 2px solid rgba(255, 255, 255, 0.12);
  }

  strong { color: var(--stub-text, #fff); }
  .facts { color: var(--stub-muted, rgba(255, 255, 255, 0.55)); }
`

const hostsStyle = css`
  margin: 0 0 1.6rem;
  padding-left: 2rem;

  li {
    font-size: 1.5rem;
    line-height: 1.7;
  }

  .host { color: var(--stub-muted, rgba(255, 255, 255, 0.55)); }
`

const sentence = (text: string) => text.endsWith('.') ? text : `${text}.`

const Privacy = () => (
  <LegalDoc>
    <h1>Privacy</h1>
    <div className="updated">Last updated 2 January 2027</div>

    <p>
      stub is an independent, non-commercial personal project. In short: it has no accounts and no server
      of its own, runs no analytics, and keeps your settings and your watch list in your browser, or in
      your own FKN account when you choose to.
    </p>

    <h2>What stub keeps</h2>
    <p>
      stub sets no advertising or tracking cookies and runs no analytics or telemetry. This is everything
      it keeps, where, and for how long. You sign out of a site in{' '}
      <Link to="/settings#sources">Settings, under Sources</Link>, and remove a source you added in{' '}
      <Link to="/settings#plugins">Settings, under Plugins</Link>. Clearing this site's data in your
      browser removes everything stub keeps in this browser.
    </p>
    <ul css={keptStyle}>
      {STORED.map(item => (
        <li key={item.id}>
          <strong>{item.title}.</strong> {item.what}{' '}
          <span className="facts">Where: {sentence(item.where)} How long: {sentence(item.lasts)}</span>
        </li>
      ))}
    </ul>
    <p>
      About stub's list: signed out, it is saved in your browser's storage for stub, on this device only.
      Signed in to an FKN account, stub uses that account's list instead: your changes are saved on the
      device and in the account's storage, encrypted in your browser before they leave the device, so
      every device signed in to the same account shows them. A list you kept before signing in is added
      to the account only if you choose to. When you sign out, the account's list is removed from the
      device. Removing an entry keeps a record that it was removed, with the entry's title and last
      values, so that every device using the list removes it too. There is no way to clear these records
      yet.
    </p>

    <p>
      In <Link to="/settings#tracking">Settings, under Tracking</Link>, Export My list lets you download
      your Stub list, dated history and the connected tracker lists you select. Stub reads the selected
      lists on demand and creates the JSON file on this device. It leaves out sign-ins, account identifiers,
      server addresses, plugin settings and links to personal files. The download stays where you save it.
      View JSON shows the same data on screen. Copy puts it on your clipboard.
      Clearing history in Stub does not remove a downloaded copy.
    </p>
    <p>
      Rewind summarizes dated changes in your Stub history on this device. It uses artwork already
      available here and does not request a fresh history from another tracker. Your year, selections
      and totals stay private, including during a watch party. Clear history removes the dated records
      without removing your list entries.
    </p>

    <h2>Browsing interfaces</h2>
    <p>
      When you preview or use an interface in <Link to="/settings#appearance">Appearance</Link>, it can see
      what you type and select there. Stub gives it public catalogue details, cover addresses and episode
      or chapter lists. It cannot use this connection to read your history, private libraries or sign-ins.
      A package you install runs its own code and can keep or send what it sees using its own permissions.
      Back to Stub closes it. Use Stub resets your default and leaves the package installed.
    </p>

    <h2>Sign-ins to other sites</h2>
    <p>
      When a feature first needs website access, Stub asks FKN for permission to run code on the sites
      it uses for lists, playback, reading and scene search. Calendar on Home can ask about connected trackers.
      You can choose which requests to allow. Granting access does not sign you in or save your cookies.
      Sources you install ask for their own permissions.
    </p>
    <p>
      stub plays Crunchyroll and Prime Video, opens the Tapas chapters your account can read in its reader, and tracks
      your AniList, MyAnimeList, Simkl and Trakt lists with your own accounts on those sites. Without the FKN browser extension,
      you sign in on each site's own page, in an FKN window. FKN keeps the cookies on this device. For sites
      using the shared FKN session, signing out in{' '}
      <Link to="/settings#sources">Settings, under Sources</Link>, removes that site's cookies from FKN
      for every fkn.app app on this device.
    </p>
    <p>
      FKN can sync your tracker sign-ins for AniList, MyAnimeList, Simkl, Trakt and Crunchyroll across Stub websites and devices.
      You choose separately for each tracker. When connected to FKN, open Sources and choose <strong>Sign in</strong>.
      If you already use a local sign-in, sign in once more through FKN.
      If you select <strong>Save them to your FKN account</strong>, FKN saves an encrypted copy of that tracker’s cookies for Stub.
      On another Stub website or device signed in to the same FKN account, each tracker checks your sign-in before showing your data.
      Calendar and the Home widget use the lists from AniList, MyAnimeList, Simkl and Trakt.
      If you decline, the sign-in stays on this device. Signing out in Stub ends this
      sign-in on this device. To sign out on every device, open{' '}
      <a href="https://fkn.app/account#website-sign-ins" target="_blank" rel="noreferrer noopener">Website sign-ins</a>{' '}
      in your FKN account and remove all of Stub’s saved sign-ins together.
      This takes effect the next time Stub connects to those trackers on each device.
    </p>
    <p>
      With the extension, Stub can use your browser's own sessions for these sites and for Netflix.
      Those sign-ins stay in your browser. You sign in and out of them on the sites themselves.
    </p>

    <p>
      When Stub checks your sign-in, reads your watch history or updates it, Crunchyroll can also say
      whether you have Premium. Stub uses that answer in this tab to prefer a source you can play.
      It does not save your plan.
    </p>

    <h2>New episode notifications</h2>
    <p>
      If you allow New episodes in FKN, Stub checks your watch list and release times on this device
      while the app is open. The show name and episode number can appear on your lock screen.
      Selecting an alert opens the title in Stub. In a browser or FKN Desktop, FKN uses a code on
      this device to avoid repeating the same alert within a day.
      You can turn off New episodes in Stub’s Permissions in FKN.
    </p>
    <p>
      In FKN for Android, each Stub website asks separately before scheduling alerts for the next four weeks.
      When available, Stub matches AniList’s public schedule to your Watching list on this device.
      Your phone keeps the show name, episode number, release time, link and alert code so it can
      show the alert even when Stub and FKN are closed. The schedule stays on your phone.
    </p>
    <p>
      On a Stub website with the FKN extension, Notify me enables episode alerts for this site
      in this browser. If you also choose Notify when Stub is closed, the extension can open a
      hidden page once an hour while your browser runs. It checks the lists and release times
      it can read with your existing permissions. A tracker that needs a visible tab can wait
      until you open Stub. Your browser shows the alert and opens the title when you select it.
      Stop the background checks in the extension, or choose Stop notifications in{' '}
      <Link to="/settings#tracking">Tracking settings</Link> to turn off both kinds of website alerts.
    </p>

    <h2>Social</h2>
    <p>
      If you turn on Show friends’ activity on titles and allow it in Social, Stub reads tracker links
      your friends make visible to you. AniList and Trakt receive the linked username and your IP address
      when Stub requests public lists. MyAnimeList receives the linked username and the IP address of FKN’s proxy
      for recent public anime and manga updates. Stub sends none of your sign-in details, list or browsing history
      with these requests. For a matching anime, Stub can show which episode a friend reached from the same public list.
      The matches stay in memory and clear when you leave the page, turn off access or switch accounts.
    </p>
    <p>
      If you turn on Post to FKN Social in <Link to="/settings#tracking">Settings, under Tracking</Link>, and allow
      it on Social, stub posts to your Social page each time a save in a title's tracking row starts it, raises
      its episode count or completes it: the title, its cover, the episode and a link to its page on stub. A manga or a
      webtoon is posted when you pick Reading, once when a raise of its chapters or volumes puts it on your lists from no
      status, with no chapter or volume in the post, and when it is completed; any other raise of a chapter or a volume is
      posted with its number once you have allowed reading posts on Social, the latest one alone when you raise several
      within half an hour. A novel or a light novel is never posted.
      You choose the categories posted, Anime, Series and Movies until you change them, and Manga and
      Webtoons once you turn them on, and the genres and tags whose titles are never posted, where 18+ stands for every
      title AniList marks adult. While a category of its kind, videos or reads, is off, or you keep any genre or tag out,
      a save made before a title's details are known is not posted, and while you keep any out, an anime, a manga or a
      webtoon is posted only once AniList has answered for it. Social keeps these posts and shows them to the people you
      chose there, where you can delete them. Turning the switch off stops new posts, and a change applies
      from the next post.
    </p>
    <p>
      If you turn on Share live activity in <Link to="/settings#tracking">Settings, under Tracking</Link>,
      and allow it on Social, stub sends what you are watching while it plays and for two minutes after you pause it:
      the title, the episode, its picture, your playback progress and a link to the watch page. The link includes
      the selected source and the plugin addresses in your URL. A chapter you read in
      stub's reader is shared the same way, from your first scroll in it until two minutes pass without one, then as
      paused for two more minutes: the book, the chapter's number, the book's cover and a link to its page on stub, and
      never where you are in the chapter. A title your choices keep out is not shared, as it would
      not be posted, and a change to them applies at once. Social can show that activity on Discord if you connected
      Discord there. If you turn on Share live activity with friends in Social, your Social friends can see this
      activity even when Discord is paused or disconnected. You can change that choice from Friends on Social
      in Tracking. Live activity clears when playback ends or you leave the page,
      and turning the switch off stops sharing.
    </p>
    <p>
      If you turn on automatic watch parties in Tracking, Stub creates a party when you play a video
      shared through live activity. The invitation can appear on Discord and on the live activity card your
      friends see in Social. The Join watch together button opens the party.
      Anyone with that link can join and follow your playback. Stub keeps parties you start yourself private.
    </p>
    <p>
      If you are signed in to Social when you join or host a watch party, stub silently connects to Social in
      the background and shares your verified Social profile, display name and avatar with other signed-in party
      participants. If you choose Show friends from Social and allow it in Social, Stub can also
      recognize your friends in the room and show the names and pictures you see for them in Social.
    </p>

    <p>
      Social saves your chosen titles with your page. The widget keeps no separate copy of your picks
      in browser storage. Watched and read lately shows titles from the Stub posts each visitor can see
      on Social. It does not read your private tracker lists.
    </p>
    <p>
      <a href="https://social.fkn.app/privacy" target="_blank" rel="noreferrer noopener">Social’s privacy policy</a>{' '}
      explains who can see your posts and live activity.
    </p>

    <h2>Network requests &amp; third parties</h2>
    <p>
      To fetch titles and streams, stub sends requests through the FKN platform
      proxy, which then reaches third-party services such as AniList (anilist.co), MyAnimeList,
      Crunchyroll, Prime Video and JustWatch. The proxy requires no account. It uses your IP
      address to rate-limit requests, and it keeps a copy of each answer for a while, under a
      key made from the whole request (its address, headers and body), so only an identical
      request is answered from that copy. How the FKN platform handles that data is described
      in the{' '}
      <a href="https://fkn.app/privacy" target="_blank" rel="noreferrer noopener">
        FKN platform privacy policy
      </a>
      . Each third-party service receives the requests made to it and applies its own
      privacy policy, especially when you sign in to one (for example Crunchyroll) to watch.
    </p>
    <p>
      The services that allow it are asked from your browser instead, not through the proxy, so each
      of them sees your IP address:
    </p>
    <ul css={hostsStyle}>
      <li>
        AniList <span className="host">graphql.anilist.co</span>. When you open For you, stub can send AniList
        the IDs of up to 50 shows on your lists to get recommendations. With Sequels You Missed on, Home sends
        AniList up to 50 AniList or MyAnimeList IDs of shows you started or finished to find their sequels.
        The anime rankings use the selected genre when you browse by genre. Opening AniList discussions sends the title ID,
        and opening a thread sends its ID. These requests use no AniList sign-in.
      </li>
      <li>Anime News Network <span className="host">cdn.animenewsnetwork.com</span></li>
      <li>AnimeThemes <span className="host">graphql.animethemes.moe</span> for song credits, preview links
        and the episodes where each version plays. It gets the show's AniList or MyAnimeList ID.</li>
      <li>
        AniSkip <span className="host">api.aniskip.com</span> for missing ending times and, with automatic skipping on,
        opening and recap times. It gets the show's MyAnimeList ID, the episode number and the length of the video.
      </li>
      <li>AniZip <span className="host">api.ani.zip</span></li>
      <li>Apple TV <span className="host">uts-api.itunes.apple.com</span></li>
      <li>Kitsu <span className="host">kitsu.io</span></li>
      <li>Netflix <span className="host">www.netflix.com</span>, whose catalogue depends on your country</li>
      <li>TheTVDB <span className="host">api4.thetvdb.com</span></li>
      <li>
        trace.moe <span className="host">api.trace.moe</span>, for a search by picture: it gets a short color code
        of the picture, never the picture itself, and FKN stores neither the code nor your IP address
      </li>
      <li>Trakt <span className="host">apiz.trakt.tv</span></li>
      <li>TVmaze <span className="host">api.tvmaze.com</span></li>
      <li>Wikidata <span className="host">www.wikidata.org</span> for public film identifiers</li>
      <li>Wikimedia Commons <span className="host">commons.wikimedia.org</span> for full film licences and credits. The video loads from upload.wikimedia.org.</li>
    </ul>
    <p>
      For regional videos,
      Stub checks JustWatch for offers in your selected country. When you open a publisher’s reader or
      player, the provider handles access and can receive your IP address and sign-in information.
    </p>
    <p>
      Artwork loads from each service's own image servers. The featured movie and series shelves
      also load title logos from images.metahub.space using the title’s public IMDb ID.
      Your browser loads trailers and the opening or ending previews you choose from FTube (ftube.fkn.app),
      and fonts from Google Fonts (fonts.googleapis.com and
      fonts.gstatic.com), and each of these sees your IP address too. Inside fkn.app, stub adds FTube to its
      packages there to play trailers and previews, and FKN shows a notice when it does. When you pick, paste or drop a picture
      to search by scene, stub also opens SauceNAO (saucenao.com) in an attached frame and sends that picture
      there, so SauceNAO receives both your IP address and the picture itself under its own privacy policy.
    </p>
    <p>
      A manga's or a webtoon's page and preview ask the reading sites its AniList entry links for the chapters each lists,
      through the proxy and with nothing of yours in the request, and draw each chapter's picture from that site's image
      server (swebtoon-phinf.pstatic.net for WEBTOON, us-a.tapas.io for Tapas, shared-comic.pstatic.net for Naver
      Webtoon, cdn-scissors.gigaviewer.com for the others), which sees your IP address:
    </p>
    <ul css={hostsStyle}>
      {[...READING_SITES, ...providers].map(site => <li key={site.origin}>{site.name} <span className="host">{site.host}</span></li>)}
    </ul>
    <p>
      A chapter opened in stub's reader is read from that site's chapter page the same way (www.webtoons.com for WEBTOON),
      and its pictures load from the same image server. If you choose pages cut at gaps, stub loads that chapter's
      pictures through the proxy, so it can look for the gaps on your device. It keeps nothing of them and sends them
      nowhere else. stub first tries to open each chapter without using your Tapas account. If Tapas won’t open it and you’ve logged in to Tapas through stub, stub tries again using your
      account. Tapas can link that request to you.
    </p>
    <p>
      When you open a chapter that uses the publisher’s own viewer, Stub displays that site inside the reader through
      FKN. The publisher can recognize your session and shows its own access and privacy prompts. For MANGA Plus,
      Stub reads the edition’s chapter list and the viewer’s page counter to open your next chapter and remember your place.
    </p>
    <h3>Comments</h3>
    <p>
      When you reach the comments below a chapter or open the comments panel, Stub asks WEBTOON, Naver Webtoon and
      Tapas for comments on each available edition from your enabled sources. These requests go through the FKN proxy,
      which keeps an encrypted copy of each response for up to an hour.
    </p>
    <p>
      When you open comments for an episode or film, your browser asks AniList or Trakt for the discussion. It may also
      ask ani.zip to match the episode. These services see your IP address and the title or episode identifiers they
      receive.
    </p>
    <p>
      Profile pictures load from s4.anilist.co, media.trakt.tv, secure.gravatar.com, us-a.tapas.io,
      kw-wcommunity-phinf.pstatic.net or kw-swcommunity-phinf.pstatic.net. The image host sees your IP address. Stub
      reads comments without signing you in and does not save comments to your device or FKN account.
    </p>
    <p>
      JustWatch is asked for the streaming links of your country: the one you picked in{' '}
      <Link to="/settings#sources">Settings</Link>, or else the one your device's time zone is in.
      Only the country is sent, never the time zone.
    </p>
    <p>
      When you choose Sound output, you can select speakers or headphones. If the browser hides their names,
      it may ask for microphone access to show device names. The player stops all microphone tracks as soon as it
      finishes checking. Your output choice lasts only for the current page.
    </p>
    <p>
      When you choose to identify music, Stub passes up to eight seconds of player audio to Magni.
      If you choose to share tab audio, the sample includes other sounds playing in that tab.
      Music recognition never uses your microphone. Magni sends an audio fingerprint to Shazam and keeps successful matches
      in <a href="https://magni.fkn.app/#history" target="_blank" rel="noopener noreferrer">Magni history</a>,
      which can sync to your FKN account. Stub keeps the result only for the current playback.
    </p>
    <p>
      Sources you add in <Link to="/settings#plugins">Settings</Link>, or that a link adds, are told the language you
      picked there, or else your browser's, and the audio and subtitle languages you picked there or last picked in a player, so they can offer releases in
      them. A source also receives what you enter for it there, such as an access key, and its own code decides where
      that goes. A subtitle source you enable can receive the title, catalogue IDs, episode and release name,
      and any search words you enter in the subtitle browser. If you select a track, the source can supply the
      subtitle text or a link for Stub to fetch through FKN.
    </p>
    <p>
      Sources you add in <Link to="/settings#plugins">Settings</Link> run their own code in an isolated frame.
      A source can use the FKN extension to load its site and show a verification page in your browser session.
      The site then sees your IP address. If the extension is unavailable, FKN can load the page through its proxy. When a
      stream plays through an added source or third-party embed, that player or host sees your IP address and handles
      connections under its own privacy policy.
    </p>

    <h2>The optional browser extension</h2>
    <p>
      If you install the FKN browser extension, it works with your own already-logged-in
      sessions locally on your device so you can play content you have access to. Those
      credentials stay in your browser; stub never receives them.
    </p>

    <h2>Your control</h2>
    <p>
      Disconnecting from FKN, in the account menu at the top right, takes your account's list off the
      device. Your party name and the party you are in go when you close the tab. If you use the browser extension, you can review and revoke its
      access at any time from the extension itself.
    </p>

    <h2>Contact</h2>
    <p>
      Questions about privacy can be raised through the project repository at{' '}
      <a href="https://github.com/banou26/stub" target="_blank" rel="noreferrer noopener">
        github.com/banou26/stub
      </a>
      .
    </p>
  </LegalDoc>
)

export default Privacy
