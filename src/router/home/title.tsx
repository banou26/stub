// import type { SearchResult } from 'src/lib/targets'

import { Fragment, useEffect, useState } from 'react'
import { css } from '@emotion/react'

import { getAnimeSeason } from '../../lib/targets/myanimelist'
import { filterWords } from '../../lib/utils'
import { GET_TITLE } from 'src/apollo'
import { useQuery, gql, useMutation } from '@apollo/client'
import { GetTitle } from 'src/apollo'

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

export default ({ uri }: { uri: string }) => {
  console.log('uri', uri)
  const { data: { title } = {} } = useQuery<GetTitle>(GET_TITLE, { variables: { uri } })
  console.log('title', title)

  return (
    <Fragment>
      <div css={style}>
        {title?.names?.at(0)}
      </div>
    </Fragment>
  )
}
