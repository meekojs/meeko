import { definePlugin } from '@meekojs/meeko/framework'

import { documentNavigationProgress } from '../utils/navigation-progress'

export default definePlugin((app) => {
	// Meeko 2.0 has no `observeLoads`: there, the bar of the sheet follows `data-navigating`.
	if (app.side !== 'client' || typeof app.observeLoads !== 'function') return
	const observer = documentNavigationProgress()
	if (observer) app.observeLoads(observer)
})
