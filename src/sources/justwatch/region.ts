import { viewerCountry } from '../country'

// every country JustWatch keeps a catalogue for (content/locales/state, 2026-10-16); asked any other,
// Vietnam or Puerto Rico, it answers no offers and no error, so those viewers are asked the US's
const JUSTWATCH_COUNTRIES = new Set((
  'AD AE AG AL AO AR AT AU AZ BA BB BE BF BG BH BM BO BR BS BY BZ CA CD CH CI CL CM CO CR CU CV CY CZ DE '
  + 'DK DO DZ EC EE EG ES FI FJ FR GB GF GG GH GI GQ GR GT GY HK HN HR HU ID IE IL IN IQ IS IT JM JO JP KE '
  + 'KR KW LB LC LI LT LU LV LY MA MC MD ME MG MK ML MT MU MW MX MY MZ NE NG NI NL NO NZ OM PA PE PF PG PH '
  + 'PK PL PS PT PY QA RO RS RU SA SC SE SG SI SK SM SN SV TC TD TH TN TR TT TW TZ UA UG US UY VA VE XK YE '
  + 'ZA ZM ZW'
).split(' '))

// A JustWatch offer is scoped to ONE country, so a single country is a single catalogue. Anime is
// licensed per region and the Japanese catalogue is the one that carries it: measured 2026-09-09,
// The Elusive Samurai is `cra itu cru amz` in US and `nfx amp dnp nfa aam dan pva amz hlu fuj` in JP,
// and Mushoku Tensei has no US Netflix offer at all while JP names `nf:80987039`. So the viewer's
// country is asked with Japan beside it, and a viewer in Japan gets the US beside theirs.
//
// The viewer's offers come first and the first offer per service wins, so the other country only ever
// adds. A JP-only service mints nothing: `extractContentId` switches on the deep link's HOST and returns
// undefined for one it does not know, so happyon.jp or abema.tv contribute no handle. Netflix is safe to
// take from either because its host and title id are the same worldwide. Prime Video is not: its ids
// differ by country (Saltburn is d6674b8e in the US, Canada and the UK, ed457f7e in Germany and France)
// and an account plays its own country's catalogue alone, so a Prime offer off the viewer's own site is
// dropped.
export const offerCountries = () => {
  const viewer = viewerCountry()
  const offerCountry = JUSTWATCH_COUNTRIES.has(viewer) ? viewer : 'US'
  return { offerCountry, extraCountry: offerCountry === 'JP' ? 'US' : 'JP' }
}

/** The offer country, which also decides the country asked beside it. */
export const region = () => offerCountries().offerCountry
