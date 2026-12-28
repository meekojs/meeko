import { effect, onMounted, signal, untrack } from '@meekojs/meeko'

import type { SectionKey } from '../utils/sections'

type Counts = Partial<Record<SectionKey, number>>

/**
 * What waits in some sections: the agent's new pages to review, the revisions that are not published and the
 * open errors. Read in the browser, on loading and on each navigation: a count that cannot be read is left out.
 */
export function useMenuBadges(isSignedIn: () => boolean) {
	const counts = signal<Counts>({})
	const route = useRoute()

	async function read(): Promise<void> {
		const [drafts, revisions, issues] = await Promise.allSettled([rpc.drafts.list(), rpc.revisions.pending({}), rpc.monitoring.issues.list({ status: 'open' })])
		counts.value = {
			sources: drafts.status === 'fulfilled' ? drafts.value.length : 0,
			snapshots: revisions.status === 'fulfilled' ? revisions.value.revisions.length : 0,
			monitoring: issues.status === 'fulfilled' ? issues.value.total : 0,
		}
	}

	onMounted(() =>
		effect(() => {
			if (route.path.value && untrack(isSignedIn)) untrack(() => void read())
		}),
	)

	return counts
}
