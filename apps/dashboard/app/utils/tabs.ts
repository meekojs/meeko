import type { UIStatus } from '@meekojs/ui/runtime'

/** One of `DashLinkTabs`. */
export interface LinkTab {
	label: string
	href: string
	current: boolean
	/** How many there are under it. */
	badge?: string | undefined
	status?: UIStatus | undefined
}
