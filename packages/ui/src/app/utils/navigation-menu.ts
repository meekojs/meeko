/**
 * `<UINavigationMenu>`: what `NavigationMenu/Index.meeko` needs besides its template. `navigationMenuView` works out what the
 * template paints (the ids come from `useId`, so they are the same on the server and in the browser), and
 * `mountNavigationMenu` adds what the platform does not do for the disclosure navigation pattern of the APG: the panels
 * are native popovers (they open with a click, close with `Esc` and the click outside), and the script only keeps
 * `aria-expanded`, opens a panel on hover with a delay, closes the panel when the focus leaves its entry or a link is
 * chosen, and gives the focus back to the button on `Esc`.
 */
import type { UINavigationMenuItem, UINavigationMenuPanel } from '../components/NavigationMenu/types'

import { followsLink } from './navigation'
import { popoverOpen } from './popover'

/** An element of the bar ready for the template. */
export interface NavigationMenuView {
	readonly key: string
	readonly index: number
	readonly item: UINavigationMenuItem
	/** The panel that the element opens, or `undefined` for a link. */
	readonly panel: UINavigationMenuPanel | undefined
	readonly columns: 1 | 2 | 3
	readonly triggerId: string
	readonly panelId: string
}

/** The columns of a panel: `1`, `2` or `3`, `1` for anything else. */
export function navigationMenuColumns(columns: unknown): 1 | 2 | 3 {
	return columns === 2 || columns === 3 ? columns : 1
}

/** The elements of a bar ready for the template, with the ids that come from `id` (the one of `useId`). */
export function navigationMenuView(items: readonly UINavigationMenuItem[], id: string): NavigationMenuView[] {
	return items.map((item, index) => {
		const panel = Array.isArray((item as UINavigationMenuPanel).items) ? (item as UINavigationMenuPanel) : undefined
		return { key: `${index}`, index, item, panel, columns: navigationMenuColumns(panel?.columns), triggerId: `${id}-t${index}`, panelId: `${id}-p${index}` }
	})
}

/** What the template reads of the browser: the panels that are open. */
export interface NavigationMenuReport {
	/** The ids of the open panels. */
	opened(ids: readonly string[]): void
}

/** What `openOnHover` waits for, read on each use so that the props can change. */
export interface NavigationMenuHover {
	readonly enabled: boolean
	readonly delay: number
	readonly closeDelay: number
}

/** What `mountNavigationMenu` hands back. */
export interface NavigationMenuHandle {
	/** Closes every open panel, without moving the focus. */
	closeAll(): void
	release(): void
}

/** A wait of `openOnHover` as the milliseconds `setTimeout` takes: a number that is not one counts as `fallback`. */
export function navigationMenuWait(value: number | undefined, fallback: number): number {
	const wait = value ?? fallback
	return Number.isFinite(wait) && wait > 0 ? wait : 0
}

/** The links that the focus can reach in a panel, in order. */
function panelLinks(panel: HTMLElement): HTMLElement[] {
	return [...panel.querySelectorAll<HTMLElement>('a[href]')]
}

/**
 * The keyboard and the pointer of a bar, once its element is mounted. The markup has one `li[data-navigation-item]` per
 * element, and the ones with a panel hold a `button[data-navigation-trigger]` with `popovertarget` and, after it, the panel:
 * an element with `popover="auto"` and `data-navigation-panel`.
 */
export function mountNavigationMenu(root: HTMLElement, report: NavigationMenuReport, hover: () => NavigationMenuHover): NavigationMenuHandle {
	const document = root.ownerDocument
	const releases: Array<() => void> = []
	const listen = (target: EventTarget, type: string, listener: (event: Event) => void, options?: AddEventListenerOptions): void => {
		target.addEventListener(type, listener, options)
		releases.push(() => target.removeEventListener(type, listener, options))
	}
	const panelOf = (trigger: Element): HTMLElement | null => document.getElementById(trigger.getAttribute('popovertarget') ?? '')
	const triggerOf = (panel: Element): HTMLElement | null => root.querySelector<HTMLElement>(`[data-navigation-trigger][popovertarget="${panel.id}"]`)
	const panels = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[data-navigation-panel]')]
	const show = (panel: HTMLElement): void => {
		if (popoverOpen(panel)) return
		try {
			panel.showPopover({ source: triggerOf(panel) ?? undefined })
		} catch {
			/* Already open, or disconnected: nothing to show. */
		}
	}
	const hide = (panel: HTMLElement): void => {
		if (!popoverOpen(panel)) return
		try {
			panel.hidePopover()
		} catch {
			/* Already closed. */
		}
	}

	// The panels that the pointer opened and no click has pinned: only those close when the pointer leaves.
	const hovered = new Set<HTMLElement>()
	let opened: string[] = []
	listen(
		root,
		'toggle',
		(event) => {
			const panel = event.target as HTMLElement
			if (!panel.matches?.('[data-navigation-panel]')) return
			const open = (event as ToggleEvent).newState === 'open'
			if (!open) hovered.delete(panel)
			opened = open ? [...opened.filter((id) => id !== panel.id), panel.id] : opened.filter((id) => id !== panel.id)
			report.opened(opened)
		},
		{ capture: true },
	)

	listen(root, 'keydown', (event) => {
		const key = event as KeyboardEvent
		if (key.defaultPrevented) return
		const target = key.target as HTMLElement
		const trigger = target.closest<HTMLElement>('[data-navigation-trigger]')
		if (trigger) {
			const panel = panelOf(trigger)
			if (!panel) return
			if (key.key === 'ArrowDown') {
				key.preventDefault()
				show(panel)
				panelLinks(panel)[0]?.focus()
			} else if (key.key === 'Escape' && popoverOpen(panel)) {
				key.preventDefault()
				hide(panel)
			}
			return
		}
		const panel = target.closest<HTMLElement>('[data-navigation-panel]')
		if (panel && key.key === 'Escape') {
			key.preventDefault()
			key.stopPropagation()
			const button = triggerOf(panel)
			hide(panel)
			button?.focus()
		}
	})

	listen(
		root,
		'click',
		(event) => {
			const target = event.target as Element
			// A click on the button of a panel that the pointer opened keeps it open, as a click that confirms it.
			const trigger = target.closest<HTMLElement>('[data-navigation-trigger]')
			const own = trigger ? panelOf(trigger) : null
			if (own && hovered.has(own) && popoverOpen(own)) {
				event.preventDefault()
				hovered.delete(own)
				return
			}
			// Choosing a link of a panel closes it: a navigation of the client keeps the bar mounted.
			const panel = target.closest<HTMLElement>('[data-navigation-panel]')
			if (panel && followsLink(event as MouseEvent)) queueMicrotask(() => hide(panel))
		},
		{ capture: true },
	)

	// The focus leaves an entry for another place of the page: its panel closes. A focus that goes nowhere (the window) does not.
	listen(root, 'focusout', (event) => {
		const next = (event as FocusEvent).relatedTarget as Node | null
		if (!next) return
		const item = (event.target as Element).closest('[data-navigation-item]')
		const panel = item?.querySelector<HTMLElement>('[data-navigation-panel]')
		if (item && panel && !item.contains(next)) hide(panel)
	})

	// The pointer, with `openOnHover`.
	let timer: ReturnType<typeof setTimeout> | undefined
	const cancel = (): void => {
		if (timer !== undefined) clearTimeout(timer)
		timer = undefined
	}
	releases.push(cancel)
	let current: Element | null = null
	const leave = (item: Element, wait: number | undefined): void => {
		const panel = item.querySelector<HTMLElement>('[data-navigation-panel]')
		if (!panel || !hovered.has(panel)) return
		if (wait === undefined) hide(panel)
		else {
			cancel()
			timer = setTimeout(() => {
				timer = undefined
				if (!hovered.has(panel)) return
				// The focus is in the panel: the reader is using it with the keyboard, and it stays.
				if (!panel.contains(document.activeElement)) hide(panel)
			}, wait)
		}
	}
	listen(root, 'pointerover', (event) => {
		const pointer = event as PointerEvent
		if (pointer.pointerType === 'touch' || !hover().enabled) return
		const item = (pointer.target as Element).closest('[data-navigation-item]')
		if (item === current) {
			cancel()
			return
		}
		cancel()
		if (current && current !== item) leave(current, undefined)
		current = item
		const panel = item?.querySelector<HTMLElement>('[data-navigation-panel]')
		if (!item || !panel || popoverOpen(panel)) return
		// Only the button opens it: the panel of the entry that the pointer crosses on its way elsewhere does not.
		if (!(pointer.target as Element).closest('[data-navigation-trigger]')) return
		timer = setTimeout(
			() => {
				timer = undefined
				if (popoverOpen(panel)) return
				hovered.add(panel)
				show(panel)
			},
			navigationMenuWait(hover().delay, 150),
		)
	})
	listen(root, 'pointerleave', () => {
		cancel()
		if (current) leave(current, navigationMenuWait(hover().closeDelay, 200))
		current = null
	})

	return {
		closeAll() {
			for (const panel of panels()) hide(panel)
		},
		release() {
			for (const release of releases.splice(0).reverse()) release()
		},
	}
}
