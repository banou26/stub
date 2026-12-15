import { serveWidget } from '@banou/social'

import { start } from './start'

// Register before the catalogue is needed. FKN gives a hosted widget a limited time to answer.
serveWidget(start)
