// The package's entry for Stub's picks widget on a Social page, built alone into build/widget-picks.js by
// vite.widget.config.ts: Social mounts it in a panel's frame under `social-widget@1`, and nothing of the app loads with
// it. It keeps nothing in the browser and asks no host but AniList's: its covers, and the holder's search.
import { serveWidget } from '@banou/social'

import { start } from './start'

serveWidget(start)
