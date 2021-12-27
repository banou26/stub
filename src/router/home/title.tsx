// import type { SearchResult } from 'src/lib/targets'

import { Fragment, useEffect, useState } from 'react'
import { css } from '@emotion/react'

import { getAnimeSeason } from '../../lib/targets/myanimelist'
import { filterWords } from '../../lib/utils'

const style = css`
  display: flex;
  flex-wrap: wrap;

  > div {
    display: flex;
    flex-direction: column;
    align-items: center;
    
    width: 30rem;
  }
`

export default ({ uri }) => {
  console.log('uri', uri)
}
