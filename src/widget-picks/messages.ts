// The widget's words, written as stub writes its own (src/i18n): each message's English is its id, so `formatjs
// extract` finds these and `npm run i18n:check` holds every catalogue in src/locales to them. Import free, so
// vite.config.ts reads the ids at build time.

/** One of the widget's messages, as react-intl's MessageDescriptor holds it. */
export type Message = { readonly id: string, readonly defaultMessage: string }

// react-intl's own is an identity function too, and importing it would bring react-intl's runtime along; `formatjs
// extract` and the linter know a table of messages by this name, whatever it is imported from
const defineMessages = <T extends Record<string, Message>>(messages: T) => messages

// the words only the widget shows, which stub's pages never do
const OWN = defineMessages({
  recently: { id: 'Watched and read lately', defaultMessage: 'Watched and read lately' },
  noRecent: { id: 'No recent activity', defaultMessage: 'No recent activity' },
  pickMedia: { id: 'Pick media', defaultMessage: 'Pick media' },
  searchTitle: { id: 'Title or Stub link', defaultMessage: 'Title or Stub link' },
  editPicks: { id: 'Edit picks', defaultMessage: 'Edit picks' },
  none: { id: 'No picks yet.', defaultMessage: 'No picks yet.' },
  yourPicks: { id: 'Your picks', defaultMessage: 'Your picks' },
  done: { id: 'Done', defaultMessage: 'Done' },
  tryAgain: { id: 'Try again', defaultMessage: 'Try again' },
  searchRefused: { id: 'Search is not allowed here.', defaultMessage: 'Search is not allowed here.' },
  added: { id: 'Added', defaultMessage: 'Added' },
  full: { id: 'Full', defaultMessage: 'Full' },
  addName: { id: 'Add {name}', defaultMessage: 'Add {name}' },
})

/** Every word the widget shows or says: its own, and those it shares with stub's pages. */
export const MESSAGES = {
  ...OWN,
  ...defineMessages({
    all: { id: 'All#category', defaultMessage: 'All', description: 'category' },
    watched: { id: 'Watched#marked as seen', defaultMessage: 'Watched', description: 'marked as seen' },
    read: { id: 'Read#marked as read', defaultMessage: 'Read', description: 'marked as read' },
    completed: { id: 'Completed#list status, watched or read', defaultMessage: 'Completed', description: 'list status, watched or read' },
    saving: { id: 'Saving...', defaultMessage: 'Saving...' },
    saved: { id: 'Saved', defaultMessage: 'Saved' },
    notSaved: { id: 'Not saved.', defaultMessage: 'Not saved.' },
    loading: { id: 'Loading...', defaultMessage: 'Loading...' },
    cancel: { id: 'Cancel', defaultMessage: 'Cancel' },
    search: { id: 'Search', defaultMessage: 'Search' },
    clearSearch: { id: 'Clear search', defaultMessage: 'Clear search' },
    searchFailed: { id: 'Search did not answer.', defaultMessage: 'Search did not answer.' },
    searching: { id: 'Searching...', defaultMessage: 'Searching...' },
    nothing: { id: 'Nothing matches “{term}”.', defaultMessage: 'Nothing matches “{term}”.' },
    retry: { id: 'Retry', defaultMessage: 'Retry' },
    add: { id: 'Add', defaultMessage: 'Add' },
    up: { id: 'Move {name} up', defaultMessage: 'Move {name} up' },
    down: { id: 'Move {name} down', defaultMessage: 'Move {name} down' },
    remove: { id: 'Remove {name}', defaultMessage: 'Remove {name}' },
    TV: { id: 'TV', defaultMessage: 'TV' },
    TV_SHORT: { id: 'TV Short', defaultMessage: 'TV Short' },
    MOVIE: { id: 'Movie', defaultMessage: 'Movie' },
    SPECIAL: { id: 'Special', defaultMessage: 'Special' },
    OVA: { id: 'OVA', defaultMessage: 'OVA' },
    ONA: { id: 'ONA', defaultMessage: 'ONA' },
    MUSIC: { id: 'Music', defaultMessage: 'Music' },
    MANGA: { id: 'Manga', defaultMessage: 'Manga' },
    NOVEL: { id: 'Light Novel', defaultMessage: 'Light Novel' },
    ONE_SHOT: { id: 'One Shot', defaultMessage: 'One Shot' },
    WEBTOON: { id: 'Webtoon', defaultMessage: 'Webtoon' },
    SERIES: { id: 'TV Show', defaultMessage: 'TV Show' },
  }),
}

/** The ids of every message the widget shows, which is all a catalogue needs to hold for the widget to use it. */
export const MESSAGE_IDS: readonly string[] = Object.values(MESSAGES).map(message => message.id)

const OWN_IDS = new Set(Object.values(OWN).map(message => message.id))

/** `catalogue` with the widget's messages alone, what its bundle carries of a language. */
export const widgetWords = (catalogue: Readonly<Record<string, unknown>>): Record<string, string> =>
  Object.fromEntries(MESSAGE_IDS.flatMap(id => typeof catalogue[id] === 'string' ? [[id, catalogue[id]]] : []))

/** `catalogue` without the words only the widget shows, what the app's builds carry of a language. */
export const appWords = (catalogue: Readonly<Record<string, unknown>>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(catalogue).filter(([id]) => !OWN_IDS.has(id)))
