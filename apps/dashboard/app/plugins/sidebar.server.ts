import { definePlugin } from '@meekojs/meeko/framework'

import { sidebarCollapsed, sidebarKey } from '../utils/sidebar'

// The state of the sidebar in the first HTML: without it, a folded one would unfold until it hydrates.
export default definePlugin((app) => {
	app.provide(sidebarKey, sidebarCollapsed(app.request?.headers.get('cookie')))
})
