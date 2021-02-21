import { fetch } from '@oz/package-api'

fetch(
  'https://webtoon-phinf.pstatic.net/20200407_127/1586210898798HCxEY_PNG/158621089877210933325.png?type=opti',
  {
    headers: {
      referer: 'https://www.webtoons.com/'
    }
  }
)
  .then(res => res.blob())
  .then(blob => URL.createObjectURL(blob))
  .then(url => {
    const img = document.createElement('img')
    img.src = url
    document.body.appendChild(img)
  })


const getGoogleCardInfos = (elem: HTMLElement) => ({
    image: (<HTMLElement>elem.querySelector('img'))?.dataset.src,
    title: elem.querySelector('[role="heading"]')?.textContent?.trim()
  })

const filterUniqueArray =
  (func: (obj: any) => string) =>
    (arr: any[]) =>
      [...new Set(arr.map(func))]
        .map(key =>
          arr.find(item => func(item) === key)
        )

const findUniqueGoogleResults = filterUniqueArray(({ title }) => title)

const getGoogleLatestMovies = () =>
  fetch(
    'https://encrypted.google.com/search?q=latest+movies&hl=en&gl=en#safe=active&hl=en&gl=en&q=%s',
    {
      headers: {
        'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.9',
        'accept-encoding': 'gzip, deflate, br',
        'accept-language': 'en-US,en;q=0.9',
        'cache-control': 'no-cache',
        'dnt': '1',
        'pragma': 'no-cache',
        'sec-ch-ua': '" Not A;Brand";v="99", "Chromium";v="90", "Google Chrome";v="90"',
        'sec-ch-ua-mobile': '?0',
        'sec-fetch-dest': 'document',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-site': 'same-origin',
        'sec-fetch-user': '?1',
        'upgrade-insecure-requests': '1',
        'user-agent': navigator.userAgent
      },
      "referrer": "https://www.google.com/"
    }
  )
    .then(async res => {
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html')
      const movieElements = [...doc.querySelectorAll('[data-item-card="true"]')]
      const movieNames = movieElements.map(getGoogleCardInfos)

      const scriptElements = [...doc.querySelectorAll('script')]
      const moviesScriptElement = scriptElements.find(elem => elem.textContent?.includes('window.jsl.dh'))
      const movieScript = moviesScriptElement?.innerText

      const results =
        Array
          .from(movieScript?.matchAll(/window\.jsl\.dh\('.*?','(.*?)'\);/gm) ?? [])
          .map(escapedString =>
            escapedString[1].replaceAll(
              /\\x../gm,
              hex =>
                String.fromCharCode(
                  parseInt(
                    Number(`0x${hex.slice(2)}`).toString(),
                    10
                  )
                )
            )
          )
          .flatMap(str =>
            [
              ...new DOMParser()
                .parseFromString(str, 'text/html')
                .querySelectorAll('[data-item-card="true"]')
            ]
          )
          .map(getGoogleCardInfos)

      return findUniqueGoogleResults([...movieNames, ...results])
  })

