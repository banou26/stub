// A placeholder loads successfully, so it must be excluded before ranking or caching the artwork.
const PLACEHOLDER = /\/pics\/no_pic\.png$|\/\/cdn\.anime-planet\.com\/images\/anime\/default\/|\/anilistcdn\/media\/(?:anime|manga)\/cover\/\w+\/default\.jpg(?:[?#]|$)/

export const hasCoverImage = (url?: string | null): url is string => !!url && !PLACEHOLDER.test(url)

/** Bundled and cached portraits can carry just the image URL, without a source ID. */
export const isAniListCover = (url: unknown) => {
  const host = typeof url === 'string' ? URL.parse(url)?.hostname : undefined
  return host === 'anilist.co' || !!host?.endsWith('.anilist.co')
}
