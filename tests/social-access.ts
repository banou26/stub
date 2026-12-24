/** A signed-in viewer with no permission requested or granted, including friends and shared profile links. */
export const NO_SOCIAL_ACCESS = {
  ready: true as const, posts: [], activity: false, asked: [], friends: false, friendLinks: [],
}
