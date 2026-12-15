import type { ReadonlySignal } from '@meekojs/meeko'

import { computed } from '@meekojs/meeko'
import { useRoute } from '@meekojs/meeko/framework'

import type { ActiveCheck, RouteCandidate } from '../utils/navigation'

import { isCurrentItem } from '../utils/navigation'

/**
 * The place of the current link in `items`, or -1 if none is: what a list watches to bring that link into view. A link with
 * `to` is current for the active route, which changes in a client navigation without touching any prop, so it is read here
 * and not from `current`. It is the place and not the items that is watched: a badge that changes must not undo the scroll
 * of the reader. Call it in the setup of the component.
 */
export function useCurrentPlace(items: () => readonly RouteCandidate[], current: () => string | undefined): ReadonlySignal<number> {
	const route = useRoute() as unknown as { readonly isActive?: ActiveCheck }
	return computed(() => items().findIndex((item) => isCurrentItem(item, current(), route)))
}
