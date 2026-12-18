import { defineApiRoute } from '@meekojs/meeko/server'
import { metricsRateLimits, navigationPaths, viewHandler, viewInput } from 'meeko-docs/metrics/server'

import { navigation } from '../../../app/utils/navigation'

// Una vista de una página de la navegación, que envía el beacon del módulo meeko-docs. Sin cookies,
// IP ni identificadores: sólo suma uno a la página y al día (UTC). Responde 204 siempre.
export default defineApiRoute({
	auth: 'public',
	body: viewInput,
	status: 204,
	rateLimit: metricsRateLimits.view,
	handler: viewHandler({ site: 'ui', localized: true, knownPath: navigationPaths('ui', navigation) }),
})
