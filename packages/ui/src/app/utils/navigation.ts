import type { UILinkTarget } from '../types/navigation'

/** What a link needs to tell whether it is the current page. */
interface CurrentCandidate {
	readonly href?: string | undefined
	readonly to?: string | undefined
	readonly current?: boolean | undefined
	readonly aliases?: readonly string[] | undefined
}

/** The path of a location without its hash and its trailing slash (`/` stays), and its query. */
function splitLocation(value: string): { readonly path: string; readonly query: string } {
	const withoutHash = value.split('#', 1)[0]!
	const mark = withoutHash.indexOf('?')
	const path = mark < 0 ? withoutHash : withoutHash.slice(0, mark)
	return { path: path.length > 1 ? path.replace(/\/+$/, '') || '/' : path, query: mark < 0 ? '' : withoutHash.slice(mark + 1) }
}

/**
 * Whether `current` is the location that `link` points to: the hash and a trailing slash do not count, and neither does
 * the query of `current` unless the link has one of its own, which must then be the same. A link that only has a hash or
 * a query is compared as it is.
 */
function sameLocation(link: string, current: string): boolean {
	if (link === current) return true
	const target = splitLocation(link)
	if (target.path === '') return false
	const here = splitLocation(current)
	return target.path === here.path && (target.query === '' || target.query === here.query)
}

/** An explicit `current` wins; otherwise the link is current when its `href`, its `to` or an alias is the given path. */
export function isCurrentLink(item: CurrentCandidate, current: string | undefined): boolean {
	if (item.current !== undefined) return item.current
	if (current === undefined) return false
	return (item.href !== undefined && sameLocation(item.href, current)) || (item.to !== undefined && sameLocation(item.to, current)) || (item.aliases?.some((alias) => sameLocation(alias, current)) ?? false)
}

/** The `isActive` of the route of the framework, as the lists call it: typed per route, so loosely here. */
export type ActiveCheck = (to: string, options?: { readonly params?: unknown; readonly prefix?: boolean }) => 'page' | 'true' | false

/** What a link needs to be checked against the active route. */
interface RouteCandidate extends CurrentCandidate {
	readonly params?: unknown
	readonly match?: 'exact' | 'prefix' | undefined
}

/**
 * Whether an item is the current page with the same rule as its link: its own flag, then the active route for a `to`, or
 * `current` for an `href`. A route that does not exist, or a test without router, only means that it is not the current page.
 */
export function isCurrentItem(item: RouteCandidate, current: string | undefined, route: { readonly isActive?: ActiveCheck }): boolean {
	if (item.current !== undefined) return item.current
	if (item.to === undefined) return item.href !== undefined && isCurrentLink(item, current)
	const check = route.isActive
	if (typeof check !== 'function') return false
	try {
		return check.call(route, item.to, { params: item.params, prefix: item.match === 'prefix' }) !== false
	} catch {
		return false
	}
}

/** The key of an item of a list: its destination (or its text) and its place, so that two items with the same text do not collide. */
export function itemKey(item: { readonly label: string; readonly href?: string | undefined; readonly to?: string | undefined }, index: number): string {
	return `${index}:${item.href ?? item.to ?? item.label}`
}

/** The destination of an item and its own `current` flag, without the props that are not attributes of the link. */
export function linkTarget<Item extends UILinkTarget & { readonly current?: boolean | undefined }>(item: Item): UILinkTarget & { readonly current?: boolean | undefined } {
	return { href: item.href, to: item.to, params: item.params, search: item.search, resolve: item.resolve, match: item.match, target: item.target, rel: item.rel, download: item.download, hreflang: item.hreflang, lang: item.lang, title: item.title, current: item.current } as UILinkTarget & { readonly current?: boolean | undefined }
}

/** A click that follows a link in this tab: with a modifier, the reader is opening another one. */
export function followsLink(event: MouseEvent): boolean {
	return event.target instanceof Element && event.target.closest('a') !== null && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

/**
 * Closes what a narrow window opens (a drawer, a menu) when the window grows past its breakpoint, where the control that
 * opened it is hidden and the panel would stay open without being seen. `isWide` says which mode the window is in, with the
 * stylesheet's own breakpoint. It returns the function that removes the listener.
 */
export function closeWhenWide(isOpen: () => boolean, isWide: () => boolean, close: () => void): () => void {
	const grew = (): void => {
		if (isOpen() && isWide()) close()
	}
	addEventListener('resize', grew)
	return () => removeEventListener('resize', grew)
}

/** Brings `child` into the view of `scroller` without moving the document, as `scrollIntoView` would. */
export function revealInScroller(scroller: HTMLElement, child: HTMLElement, axis: 'block' | 'inline'): void {
	const box = scroller.getBoundingClientRect()
	const rect = child.getBoundingClientRect()
	if (axis === 'block') {
		if (rect.top < box.top || rect.bottom > box.bottom) scroller.scrollTop += rect.top - box.top - (scroller.clientHeight - rect.height) / 2
	} else if (rect.left < box.left || rect.right > box.right) scroller.scrollLeft += rect.left - box.left - (scroller.clientWidth - rect.width) / 2
}

/** The closest ancestor that scrolls vertically, the sidebar or the drawer that holds a navigation. */
export function scrollingAncestor(element: Element): HTMLElement | undefined {
	for (let parent = element.parentElement; parent; parent = parent.parentElement) {
		if (parent === document.body || parent === document.documentElement) return undefined
		const { overflowY } = getComputedStyle(parent)
		if ((overflowY === 'auto' || overflowY === 'scroll') && parent.scrollHeight > parent.clientHeight) return parent
	}
	return undefined
}
