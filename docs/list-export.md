# Downloading My list

Open **Settings > Tracking > Export My list**. Select the lists you want, then choose **Download JSON**.
Stub starts selected. To take only another tracker’s list, select that tracker and uncheck Stub.
**Include Stub history** adds dated changes when Stub is selected.

The file is called `stub-list.json`. It is plain text and can reveal what you watch and read.
Keep it somewhere private. Clearing history in Stub leaves downloaded files alone.

**View JSON** displays the same export as selectable text. Choose **Copy** or copy the selection
yourself, then save it as `stub-list.json` in a text editor. Use this option if Firefox inside FKN
does not start a download. The download works directly on [Stub’s website](https://stub.fkn.app/settings#tracking).
The text closes when you leave the tab. A copy on your clipboard stays there until you replace or clear it.

## Version 1

```json
{
  "format": "stub-list",
  "version": 1,
  "lists": [
    {
      "tracker": "stub",
      "medium": "VIDEO",
      "items": [
        {
          "mediaUri": "anilist:1",
          "title": "Cowboy Bebop",
          "type": "TV",
          "status": "WATCHING",
          "progress": 3,
          "score": 90,
          "total": 26
        }
      ]
    },
    { "tracker": "stub", "medium": "BOOK", "items": [] }
  ],
  "history": [
    {
      "at": "2026-12-01T19:00:00.000Z",
      "medium": "VIDEO",
      "mediaUri": "anilist:1",
      "title": "Cowboy Bebop",
      "before": { "progress": 2 },
      "changes": { "progress": 3 }
    }
  ]
}
```

Each section contains one selected tracker’s entries for one medium, including titles hidden by
display filters. Entries from different trackers stay separate even when they describe the same work.
An empty section means the tracker returned an empty list. If a selected list cannot be read, the
download stops. Try again or deselect that tracker.

| Tracker | `tracker` | Included sections |
| --- | --- | --- |
| Stub | `stub` | VIDEO, BOOK |
| AniList | `anilist` | VIDEO, BOOK |
| MyAnimeList | `mal` | VIDEO, BOOK |
| Simkl | `simkl` | VIDEO |
| Trakt | `trakt` | VIDEO |

Other trackers can report progress on individual titles without providing a whole list.
The download uses the lists available to Stub through the existing tracker connections.

- `mediaUri` identifies a title in a public catalogue. Read it together with `medium`.
  For private sources, progress can be present without the source identifier or title.
  The export omits covers, file links, server addresses, account and device identifiers,
  sign-in data and plugin settings.
- `progress` and `total` count episodes or chapters. `progressVolumes` and `volumeCount` count volumes.
  `rewatchCount` includes rereads. Scores use a 0 to 100 scale.
- `status` is one of `PLANNING`, `WATCHING`, `REWATCHING`, `PAUSED`, `COMPLETED` or `DROPPED`.
  For books, watching and rewatching mean reading and rereading.
- `startedAt` and `completedAt` can have just a year or a year and month. A missing or null value is
  unknown. A zero progress or score is a recorded value.
- Optional `history` contains Stub’s dated edits in UTC, including edits on removed titles and any
  previously imported activity (`imported: true`). `before` and `changes` describe the recorded fields.
  An explicit null in `changes` means a field was cleared. A progress jump is one change. Old progress
  with no recorded date stays undated.

This download does not edit any lists, post to Social or send the file to a watch party.
