import { effect } from '@meekojs/meeko'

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
export interface RouteCandidate extends CurrentCandidate {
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
	return { href: item.href, to: item.to, params: item.params, search: item.search, resolve: item.resolve, match: item.match, target: item.target, rel: item.rel, download: item.download, hreflang: item.hreflang, lang: item.lang, title: item.title, prefetch: item.prefetch, current: item.current } as UILinkTarget & { readonly current?: boolean | undefined }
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

/**
 * The development hint for a sidebar that folds off the screen: its own button goes with the panel, so something else must
 * unfold it. Only the missing `shortcut` can be known (an outside control bound to the model leaves no trace), so it is
 * worded as a hint. `undefined` when there is nothing to say.
 */
export function offcanvasSidebarHint(collapsible: string | undefined, shortcut: boolean | string | undefined): string | undefined {
	if (collapsible !== 'offcanvas' || (shortcut !== undefined && shortcut !== false && shortcut !== '')) return undefined
	return '<UISidebar collapsible="offcanvas">: the button that folds the sidebar is inside it, so once folded nothing in it can unfold it. Give it a `shortcut`, or a control of your own that sets its `collapsed` model (ignore this hint if you already have one).'
}

/**
 * Warns once, in development only (`import.meta.env.DEV` of the bundler), with {@link offcanvasSidebarHint}. It returns
 * the function to call each time the props are read: it speaks the first time there is something to say.
 */
export function offcanvasSidebarWarning(): (collapsible: string | undefined, shortcut: boolean | string | undefined) => void {
	let warned = false
	return (collapsible, shortcut) => {
		const hint = warned ? undefined : offcanvasSidebarHint(collapsible, shortcut)
		if (!hint || !(import.meta as { env?: { DEV?: boolean } }).env?.DEV) return
		warned = true
		console.warn(hint)
	}
}

/** Puts `child` in the middle of `scroller` without moving the document, as `scrollIntoView` would. */
export function centerInScroller(scroller: HTMLElement, child: HTMLElement, axis: 'block' | 'inline'): void {
	const box = scroller.getBoundingClientRect()
	const rect = child.getBoundingClientRect()
	if (axis === 'block') scroller.scrollTop += rect.top - box.top - (scroller.clientHeight - rect.height) / 2
	else scroller.scrollLeft += rect.left - box.left - (scroller.clientWidth - rect.width) / 2
}

/** Brings `child` into the view of `scroller`, in its middle, unless it is already there. */
export function revealInScroller(scroller: HTMLElement, child: HTMLElement, axis: 'block' | 'inline'): void {
	const box = scroller.getBoundingClientRect()
	const rect = child.getBoundingClientRect()
	const hidden = axis === 'block' ? rect.top < box.top || rect.bottom > box.bottom : rect.left < box.left || rect.right > box.right
	if (hidden) centerInScroller(scroller, child, axis)
}

/** The link of the current page: one in a closed flyout takes no room, so the button that opens it (`data-current`) stands for it. */
const currentLinkSelector = 'a[aria-current]:not([popover] *), button[data-current]'

/**
 * Brings the link with `aria-current` inside `root` into view of the box that scrolls it: `root` itself along the
 * `inline` axis (a row of tabs), or the closest ancestor with a vertical scroll along `block` (a navigation in a
 * sidebar). Nothing to do without a current link or a scroll box.
 *
 * Along `block` it also holds the scroll. The styles may have put it on the current link (`initialScrollToCurrent`), and
 * until something sets it the browser would move the list again on each change of the current link or of its height.
 */
export function revealCurrentLink(root: HTMLElement | null | undefined, axis: 'block' | 'inline'): void {
	const link = root?.querySelector<HTMLElement>(currentLinkSelector)
	const scroller = axis === 'inline' ? root : link && scrollingAncestor(link)
	if (link && scroller) revealInScroller(scroller, link, axis)
	if (axis === 'block' && root) holdScroll(root)
}

/** Sets the scroll of the box around `element` to what it already is, which ends its `scroll-initial-target`. */
function holdScroll(element: HTMLElement): void {
	const scroller = closestScrollBox(element)
	if (scroller) scroller.scrollTop += 0
}

/**
 * Reveals the current link on mount and each time `watch` reads something that changed (the current page, the items):
 * it waits for a frame, so that the link already has its `aria-current`. Call it in `onMounted` and return its result,
 * which stops it.
 */
export function revealCurrentOnChange(root: () => HTMLElement | null | undefined, axis: 'block' | 'inline', watch: () => void): () => void {
	return effect(() => {
		watch()
		const frame = requestAnimationFrame(() => revealCurrentLink(root(), axis))
		return () => cancelAnimationFrame(frame)
	})
}

/** The closest ancestor that scrolls vertically, the sidebar or the drawer that holds a navigation. */
export function scrollingAncestor(element: Element): HTMLElement | undefined {
	return closestScrollBox(element, (box) => box.scrollHeight > box.clientHeight)
}

/** The closest ancestor that is a vertical scroll box and that `accepts` takes; the document does not count. */
function closestScrollBox(element: Element, accepts: (box: HTMLElement) => boolean = () => true): HTMLElement | undefined {
	for (let parent = element.parentElement; parent; parent = parent.parentElement) {
		if (parent === document.body || parent === document.documentElement) return undefined
		const { overflowY } = getComputedStyle(parent)
		if ((overflowY === 'auto' || overflowY === 'scroll') && accepts(parent)) return parent
	}
	return undefined
}
