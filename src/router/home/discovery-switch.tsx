import { css } from '@emotion/react'
import { useIntl } from 'react-intl'

import { offersCalendar } from '../../site'
import { useSetting } from '../../utils/use-setting'
import { Switch } from '../settings/playback'
import { readHomeDiscovery, setHomeDiscovery, watchHomeDiscovery } from './discovery-setting'
import { missedSequels } from './sequels-setting'

const standalone = css`
  display: flex;
  flex-direction: column;
  gap: 1rem;
  max-width: 52rem;

  label.switch {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1.2rem;
    padding: 1.4rem 1.6rem;
    border: 1px solid var(--stub-line, rgba(255, 255, 255, 0.1));
    border-radius: 0.8rem;
    background: var(--stub-control, rgba(255, 255, 255, 0.02));
    font-size: 1.5rem;
    font-weight: 600;
    color: var(--stub-text, #fff);
    cursor: pointer;
    transition: border-color 0.15s;

    &:hover { border-color: var(--stub-edge, rgba(255, 255, 255, 0.25)); }
  }
`

/** The same switch is available beside the recommendations and in Tracking settings. */
export const DiscoverySwitch = ({ grouped = false }: { grouped?: boolean }) => {
  const intl = useIntl()
  const enabled = useSetting(readHomeDiscovery, watchHomeDiscovery)
  const sequels = useSetting(missedSequels.read, missedSequels.watch)
  if (!offersCalendar()) return null
  return (
    <>
      <div css={grouped ? undefined : standalone} data-setting="home-discovery">
        <Switch on={enabled} set={setHomeDiscovery}>
          {intl.formatMessage({ id: 'Show Coming up and For you on Home', defaultMessage: 'Show Coming up and For you on Home' })}
        </Switch>
      </div>
      {grouped && (
        <Switch on={sequels} set={missedSequels.set}>
          {intl.formatMessage({ id: 'Show Sequels You Missed on Home', defaultMessage: 'Show Sequels You Missed on Home' })}
        </Switch>
      )}
    </>
  )
}
