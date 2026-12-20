# Regional streaming services

Open a film or season in Stub and select a service on the film or episode. Use Stub’s country
setting to change the catalogue. Automatic uses the device’s time zone and falls back to the
US where JustWatch has no catalogue. The service still decides where you can watch.

## Supported links

| Kind of offer | Services |
| --- | --- |
| Films and episodes | Plex, Pluto TV, Tubi, The Roku Channel, Fawesome, ITVX, Channel 4, SBS On Demand, JioHotstar |
| Films | Xumo Play, Filmzie, Hoopla, Kanopy, Télé-Québec, Rakuten TV, Netzkino, Joyn, filmfriend, RTVE Play, ABC iview |
| Episodes | FOD, TOGGO, LINE TV, Vidio, RetroCrush, ToonGoggles, TF1+, BYUtv, U, ZDF, 7plus, 10, MX Player |

[Public films](public-films.md) from Wikimedia Commons and the National Film Board of Canada
are matched separately. They do not require a regional offer.

## What qualifies

Stub requests free and ad-supported web offers for the chosen country. All services share
one lookup on `apis.justwatch.com` through FKN. A title needs a JustWatch identifier in Stub's
catalogue. Only the resolved movie or a season of a specific show can supply a release.
A film and a series can share the same numeric JustWatch ID.

A season must belong to the selected show. Stub uses the first 50 episodes of each season returned by the title query.
A series landing page, a repeated destination, conflicting episode numbers or an ambiguous offer
does not identify a playable episode. Only HTTPS destinations on the specific service's host and
known title paths are accepted. Stub drops referral parameters. 7plus keeps its episode ID.
The player checks the offer again by ID and rejects a URL that differs from the confirmed destination.

## Playback

Stub opens the provider's page with FKN's `attachFrame`. The provider handles
sign-in, advertising, playback rights, and availability. Its page can require a free account or
a participating library. A listed offer does not guarantee playback in a particular browser.

For the first 30 seconds Stub looks for a single visible video playing with browser controls.
If it has a known duration of at least five minutes and FKN can control it, Stub can offer
its controls from `@banou/media-player` for that video. The page keeps its controls for a sign-in screen, a custom player,
a short preview, a video with caption or subtitle tracks, or a refused request. The standalone
[NFB film player](public-films.md) also supports a handoff. Stub stops controlling the previous document on
navigation and returns control on playback end or error. Only a video under Stub's controls sends
progress and receives playback commands.

## Checking a change

Run `npm run test:unit -- tests/unit/sources/streaming tests/unit/sources/justwatch` for offer
selection, discarded links, handoff and playback tests. The embed browser suite also checks the
built-in player's picture, credits and controls with a generated WebM file.

On December 20, 2026 the service URL rules accepted 457 of 463 sampled public offers on supported
hosts. The six rejected destinations were a homepage, two season links, two BYUtv links that
returned 404 and a Pluto TV movie link that redirected to its international landing page.
This checks URL matching only. The count includes repeated samples.

Public catalogue checks included *Anthropoid* in Canada on Plex and Tubi,
*Campus Diaries* in India on MX Player, episode links for LINE TV in Taiwan and Vidio in Indonesia,
and anime links on FOD and RetroCrush. A signed-out browser opened *Rashomon* on Plex through FKN.
The page reported a network error. That check established navigation only. Tubi redirected to a
regional page in a separate public check. Account access and playback on all 33 services remain
unverified.
