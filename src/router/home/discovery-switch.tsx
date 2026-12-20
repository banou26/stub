import { useIntl } from 'react-intl'

import { offersCalendar } from '../../site'
import { useSetting } from '../../utils/use-setting'
import { Switch, switchesStyle } from '../settings/playback'
import { readHomeDiscovery, setHomeDiscovery, watchHomeDiscovery } from './discovery-setting'

/** The same switch is available beside the recommendations and in Tracking settings. */
export const DiscoverySwitch = () => {
  const intl = useIntl()
  const enabled = useSetting(readHomeDiscovery, watchHomeDiscovery)
  if (!offersCalendar()) return null
  return (
    <div css={switchesStyle} data-setting="home-discovery">
      <Switch on={enabled} set={setHomeDiscovery}>
        {intl.formatMessage({ id: 'Show Coming up and For you on Home', defaultMessage: 'Show Coming up and For you on Home' })}
      </Switch>
    </div>
  )
}
