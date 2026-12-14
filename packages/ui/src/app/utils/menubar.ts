/**
 * `<UIMenubar>`: what `Menubar/Index.meeko` and `internal/MenubarList.meeko` need besides their templates. `menubarView`
 * turns the data into what the template paints (the same on the server and in the browser, from the ids of `useId`), and
 * `mountMenubar` gives the browser the keyboard of the Menubar pattern of the APG on top of the native popovers that the
 * template already writes: the lists open, close and light-dismiss with the `popover` attribute, so the script only moves
 * the focus and the open list from one menu to its neighbor.
 */
import type { MenubarChecked, MenubarRadio, UIMenubarGroup, UIMenubarLeaf, UIMenubarLink, UIMenubarMenu, UIMenubarSeparator, UIMenubarSubmenu } from '../components/Menubar/types'

import { createTypeahead, listKeyTarget, menuItems, popoverOpen, typeaheadIndex, typeaheadKey } from './popover'
import { toggleGroupKeyTarget } from './toggle-group'

/** The ARIA role of an item. */
export type MenubarRole = 'menuitem' | 'menuitemcheckbox' | 'menuitemradio'

/** An item of a list ready for the template: every field is there, whatever its kind. */
export interface MenubarRowView {
	/** Stable within its list: the position of the item among its siblings. */
	readonly key: string
	/** The `id` of the item, to name its submenu and to find it again. */
	readonly id: string
	readonly item: UIMenubarLeaf | UIMenubarSubmenu
	readonly kind: 'action' | 'link' | 'checkbox' | 'radio' | 'submenu'
	readonly role: MenubarRole
	/** The link of an enabled link item: a disabled one is an <a> without `href`, which goes nowhere. */
	readonly link: UIMenubarLink | undefined
	/** A link item, painted as an <a> (or a <MeekoLink> with `to`); the others are a <button>. */
	readonly anchor: boolean
	readonly rel: string | undefined
	/** The keys of its shortcut, one `<kbd>` each. */
	readonly keys: readonly string[]
	/** The list that it opens, if it is a submenu. */
	readonly submenu: MenubarListView | undefined
}

/** A run of items of a list: a labelled group, or the items between two separators. */
export interface MenubarBlockView {
	readonly key: string
	/** `separator` is a line; `section` holds `rows`, in a `role="group"` if it has a `label`. */
	readonly kind: 'separator' | 'section'
	readonly label: string | undefined
	/** The `id` of the label of a group. */
	readonly labelId: string
	readonly rows: readonly MenubarRowView[]
}

/** A list: the content of a menu of the bar, or a submenu. */
export interface MenubarListView {
	readonly id: string
	/** The `id` of the element that names the list: the trigger of the menu, or the item that opens the submenu. */
	readonly labelledBy: string
	readonly sub: boolean
	readonly blocks: readonly MenubarBlockView[]
	/** The rows that open a submenu, to paint their lists after the blocks. */
	readonly submenus: readonly MenubarRowView[]
	/** Whether some item is a checkbox or a radio: the others then keep the width of the indicator. */
	readonly indicator: boolean
}

/** A menu of the bar ready for the template. */
export interface MenubarMenuView {
	readonly key: string
	readonly index: number
	readonly menu: UIMenubarMenu
	readonly triggerId: string
	readonly list: MenubarListView
}

type Entry = UIMenubarMenu['items'][number]

const isSeparator = (entry: Entry): entry is UIMenubarSeparator => (entry as UIMenubarSeparator).separator === true
const isGroup = (entry: Entry): entry is UIMenubarGroup => typeof (entry as UIMenubarGroup).group === 'string'
const isSubmenu = (entry: Entry): entry is UIMenubarSubmenu => Array.isArray((entry as UIMenubarSubmenu).items)

/** The keys of a shortcut: a list as it is, a text as a single key, nothing as none. */
export function menubarKeys(shortcut: string | readonly string[] | undefined): readonly string[] {
	if (shortcut === undefined || shortcut === '') return []
	return typeof shortcut === 'string' ? [shortcut] : shortcut
}

/** The ARIA role of an item by its kind. */
export function menubarRole(item: UIMenubarLeaf | UIMenubarSubmenu): MenubarRole {
	return item.type === 'checkbox' ? 'menuitemcheckbox' : item.type === 'radio' ? 'menuitemradio' : 'menuitem'
}

function rowView(item: UIMenubarLeaf | UIMenubarSubmenu, key: string, listId: string, submenu: (item: UIMenubarSubmenu, id: string) => MenubarListView): MenubarRowView {
	const id = `${listId}-i${key}`
	if (isSubmenu(item)) return { key, id, item, kind: 'submenu', role: 'menuitem', link: undefined, anchor: false, rel: undefined, keys: menubarKeys(item.shortcut), submenu: submenu(item, id) }
	const target = item as UIMenubarLink
	const isLink = target.to !== undefined || target.href !== undefined
	const link = isLink && !item.disabled ? target : undefined
	return {
		key,
		id,
		item,
		kind: item.type === 'checkbox' ? 'checkbox' : item.type === 'radio' ? 'radio' : isLink ? 'link' : 'action',
		role: menubarRole(item),
		link,
		anchor: isLink,
		rel: link ? (link.rel ?? (link.target === '_blank' ? 'noopener noreferrer' : undefined)) : undefined,
		keys: menubarKeys(item.shortcut),
		submenu: undefined,
	}
}

/** The list of `entries` with this `id`: separators and groups split the items into blocks. */
function listView(entries: readonly Entry[], id: string, labelledBy: string, sub: boolean): MenubarListView {
	const blocks: MenubarBlockView[] = []
	const submenus: MenubarRowView[] = []
	let indicator = false
	let run: MenubarRowView[] = []
	const makeSubmenu = (item: UIMenubarSubmenu, itemId: string): MenubarListView => listView(item.items, `${itemId}-menu`, itemId, true)
	const row = (item: UIMenubarLeaf | UIMenubarSubmenu, key: string): MenubarRowView => {
		const view = rowView(item, key, id, makeSubmenu)
		if (view.kind === 'checkbox' || view.kind === 'radio') indicator = true
		if (view.submenu) submenus.push(view)
		return view
	}
	const flush = (): void => {
		if (run.length) blocks.push({ key: `s${blocks.length}`, kind: 'section', label: undefined, labelId: '', rows: run })
		run = []
	}
	entries.forEach((entry, position) => {
		if (isSeparator(entry)) {
			flush()
			blocks.push({ key: `l${blocks.length}`, kind: 'separator', label: undefined, labelId: '', rows: [] })
		} else if (isGroup(entry)) {
			flush()
			const rows = entry.items.map((item, index) => row(item, `${position}-${index}`))
			blocks.push({ key: `g${blocks.length}`, kind: 'section', label: entry.group, labelId: `${id}-g${position}`, rows })
		} else run.push(row(entry, String(position)))
	})
	flush()
	return { id, labelledBy, sub, blocks, submenus, indicator }
}

/** The menus of a bar ready for the template, with the ids that come from `id` (the one of `useId`). */
export function menubarView(menus: readonly UIMenubarMenu[], id: string): MenubarMenuView[] {
	return menus.map((menu, index) => {
		const triggerId = `${id}-t${index}`
		return { key: `${index}`, index, menu, triggerId, list: listView(menu.items, `${id}-m${index}`, triggerId, false) }
	})
}

/** Whether a checkbox item is on in the model. */
export function menubarChecked(model: MenubarChecked | null | undefined, name: string): boolean {
	return model?.[name] === true
}

/** The model of the checkboxes after choosing `name`: its state flipped. */
export function nextMenubarChecked(model: MenubarChecked | null | undefined, name: string): MenubarChecked {
	return { ...model, [name]: !menubarChecked(model, name) }
}

/** The model of the radios after choosing `value` in the group `name`. */
export function nextMenubarRadio(model: MenubarRadio | null | undefined, name: string, value: string): MenubarRadio {
	return { ...model, [name]: value }
}

/** The menu of the bar that Tab reaches (the others are skipped, `tabindex="-1"`): the last focused, otherwise the first enabled. `-1` if none can. */
export function menubarStop(disabled: readonly boolean[], focused: number | undefined): number {
	if (focused !== undefined && disabled[focused] === false) return focused
	return disabled.findIndex((entry) => !entry)
}

/** What `internal/MenubarList.meeko` needs of the bar that holds it: the classes of each part and what the reader does to an item. */
export interface MenubarContext {
	/** The classes of the list: a menu of the bar or a submenu. */
	popover(sub: boolean): string
	item(row: MenubarRowView): string
	icon(): string
	label(): string
	shortcut(): string
	separator(): string
	group(): string
	groupLabel(): string
	indicator(): string
	dot(): string
	chevron(): string
	/** `aria-checked` of a checkbox or a radio, from the models; `undefined` in any other item. */
	checked(row: MenubarRowView): 'true' | 'false' | undefined
	/** `aria-expanded` of the item that opens the list with this `id`. */
	expanded(id: string): 'true' | 'false'
	/** Choosing an item: the models, its `onSelect` and the `select` event. */
	choose(row: MenubarRowView, event: MouseEvent): void
}

/** What the template reads of the browser: the lists that are open, and the menu of the bar that holds the focus. */
export interface MenubarReport {
	/** The ids of the open lists, the last opened last. */
	opened(ids: readonly string[]): void
	/** The index of the menu of the bar that took the focus. */
	focused(index: number): void
}

const itemSelector = '[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio]'

/** The items of one list: not those of the submenus inside it. */
export function listItems(menu: HTMLElement): HTMLElement[] {
	return menuItems(menu).filter((item) => item.closest('[role=menu]') === menu)
}

/** Whether an item cannot be chosen. */
const disabled = (item: Element): boolean => item.getAttribute('aria-disabled') === 'true'

/**
 * The keyboard and the pointer of a bar, once its element is mounted. Returns what releases it.
 *
 * The markup is the one of the APG, with a `button[data-menubar-trigger]` per menu and, in the same wrapper, its list: an
 * element with `popover="auto"`, `role="menu"` and `data-menubar-menu`; a submenu is one inside it with `data-menubar-sub`,
 * and its item has `popovertarget`. Opening, closing and the click outside are the browser's. This script moves the focus
 * (roving tabindex on the bar, arrows, `Home`, `End`, typeahead, `Esc`, `Tab`), opens the neighbor with the side arrows and
 * with the pointer while another is open, and closes the lists when an item is chosen or the focus leaves.
 */
export function mountMenubar(root: HTMLElement, report: MenubarReport): () => void {
	const document = root.ownerDocument
	const releases: Array<() => void> = []
	const listen = (target: EventTarget, type: string, listener: (event: Event) => void, options?: AddEventListenerOptions): void => {
		target.addEventListener(type, listener, options)
		releases.push(() => target.removeEventListener(type, listener, options))
	}
	const triggers = (): HTMLButtonElement[] => [...root.querySelectorAll<HTMLButtonElement>('[data-menubar-trigger]')]
	const menuOf = (trigger: Element): HTMLElement | null => document.getElementById(trigger.getAttribute('popovertarget') ?? '')
	const topMenu = (from: Element): HTMLElement | null => from.closest<HTMLElement>('[data-menubar-menu]:not([data-menubar-sub])')
	const triggerOf = (menu: HTMLElement): HTMLElement | null => root.querySelector<HTMLElement>(`[data-menubar-trigger][popovertarget="${menu.id}"]`)
	const invokerOf = (menu: HTMLElement): HTMLElement | null => root.querySelector<HTMLElement>(`[popovertarget="${menu.id}"]`)
	const rtl = (): boolean => (document.defaultView?.getComputedStyle(root).direction ?? 'ltr') === 'rtl'
	/** Where the focus goes when a list that was asked to open arrives: its first or last item. */
	let pending: 'first' | 'last' | undefined
	const typeahead = createTypeahead()
	releases.push(() => typeahead.clear())
	let timer: ReturnType<typeof setTimeout> | undefined
	releases.push(() => {
		if (timer !== undefined) clearTimeout(timer)
	})

	const show = (menu: HTMLElement, source: HTMLElement | null): void => {
		if (popoverOpen(menu)) return
		try {
			menu.showPopover({ source: source ?? undefined })
		} catch {
			/* Already open, or disconnected: nothing to show. */
		}
	}
	const hide = (menu: HTMLElement): void => {
		if (!popoverOpen(menu)) return
		try {
			menu.hidePopover()
		} catch {
			/* Already closed. */
		}
	}
	const closeAll = (): void => {
		for (const menu of root.querySelectorAll<HTMLElement>('[data-menubar-menu]:not([data-menubar-sub])')) hide(menu)
	}
	const anyOpen = (): boolean => [...root.querySelectorAll<HTMLElement>('[data-menubar-menu]:not([data-menubar-sub])')].some(popoverOpen)
	/** Focuses the first or last item that can be chosen, or the list itself if it has none. */
	const focusItem = (menu: HTMLElement, which: 'first' | 'last'): void => {
		const items = listItems(menu).filter((item) => !disabled(item))
		;(which === 'last' ? items.at(-1) : items[0])?.focus()
		if (!items.length) menu.focus()
	}
	/** Opens a menu of the bar and takes the focus into it. */
	const openMenu = (trigger: HTMLElement, which: 'first' | 'last' | undefined): void => {
		const menu = menuOf(trigger)
		if (!menu) return
		// The list is displayed as soon as it is shown, so its items can take the focus without waiting for the event.
		show(menu, trigger)
		if (which) focusItem(menu, which)
	}
	/** Closes the list of a menu of the bar and gives the focus back to its trigger. */
	const closeToTrigger = (menu: HTMLElement): void => {
		const top = topMenu(menu)
		if (!top) return
		const trigger = triggerOf(top)
		hide(top)
		trigger?.focus()
	}
	const closeSubmenu = (menu: HTMLElement): void => {
		const invoker = invokerOf(menu)
		hide(menu)
		invoker?.focus()
	}

	listen(root, 'pointerdown', () => (pending = undefined), { capture: true })

	// The open lists, for `aria-expanded`; and where the focus goes when the keyboard opened one.
	let opened: string[] = []
	listen(
		root,
		'toggle',
		(event) => {
			const menu = event.target as HTMLElement
			if (!menu.matches?.('[data-menubar-menu]')) return
			const open = (event as ToggleEvent).newState === 'open'
			opened = open ? [...opened.filter((id) => id !== menu.id), menu.id] : opened.filter((id) => id !== menu.id)
			report.opened(opened)
			if (open && pending) {
				const which = pending
				pending = undefined
				focusItem(menu, which)
			}
		},
		{ capture: true },
	)
	listen(root, 'focusin', (event) => {
		const trigger = (event.target as Element).closest?.('[data-menubar-trigger]')
		if (trigger) report.focused(triggers().indexOf(trigger as HTMLButtonElement))
	})
	// The focus left the bar for another place: the lists close. A focus that goes nowhere (the window) does not.
	listen(root, 'focusout', (event) => {
		const next = (event as FocusEvent).relatedTarget as Node | null
		if (next && !root.contains(next)) closeAll()
	})

	function barKey(event: KeyboardEvent, trigger: HTMLButtonElement): void {
		const all = triggers()
		const index = all.indexOf(trigger)
		const move = toggleGroupKeyTarget(
			event.key,
			index,
			all.map((entry) => entry.disabled),
			'horizontal',
			rtl(),
		)
		if (move !== undefined) {
			event.preventDefault()
			const next = move >= 0 ? all[move] : undefined
			if (!next) return
			// With a list open, the arrows carry it along: the neighbor opens as the focus reaches it.
			const wasOpen = menuOf(trigger) ? popoverOpen(menuOf(trigger)!) : false
			next.focus()
			if (wasOpen && next !== trigger) openMenu(next, undefined)
			return
		}
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault()
			openMenu(trigger, event.key === 'ArrowUp' ? 'last' : 'first')
		} else if (event.key === 'Enter' || event.key === ' ') {
			// The click opens the list, natively; the event that follows takes the focus into it.
			const menu = menuOf(trigger)
			pending = menu && !popoverOpen(menu) ? 'first' : undefined
		} else if (event.key === 'Escape') {
			const menu = menuOf(trigger)
			if (menu && popoverOpen(menu)) {
				event.preventDefault()
				hide(menu)
			}
		}
	}

	function menuKey(event: KeyboardEvent, menu: HTMLElement, item: HTMLElement | null): void {
		const sub = menu.hasAttribute('data-menubar-sub')
		const forward = rtl() ? 'ArrowLeft' : 'ArrowRight'
		const back = rtl() ? 'ArrowRight' : 'ArrowLeft'
		if (event.key === 'Escape') {
			event.preventDefault()
			event.stopPropagation()
			if (sub) closeSubmenu(menu)
			else closeToTrigger(menu)
			return
		}
		if (event.key === 'Tab') {
			if (event.shiftKey) event.preventDefault()
			closeToTrigger(menu)
			return
		}
		if (event.key === forward && item?.hasAttribute('aria-haspopup')) {
			event.preventDefault()
			const submenu = menuOf(item)
			if (submenu) {
				show(submenu, item)
				focusItem(submenu, 'first')
			}
			return
		}
		if (event.key === forward || event.key === back) {
			event.preventDefault()
			if (event.key === back && sub) {
				closeSubmenu(menu)
				return
			}
			// The side arrows of a list go to the neighbor menu of the bar, with its list open.
			const top = topMenu(menu)
			const current = top ? triggerOf(top) : null
			const all = triggers()
			const move = current
				? toggleGroupKeyTarget(
						event.key,
						all.indexOf(current as HTMLButtonElement),
						all.map((entry) => entry.disabled),
						'horizontal',
						rtl(),
					)
				: undefined
			const next = move !== undefined && move >= 0 ? all[move] : undefined
			if (next && next !== current) {
				next.focus()
				openMenu(next, 'first')
			}
			return
		}
		if ((event.key === 'Enter' || event.key === ' ') && item) {
			if (item.hasAttribute('aria-haspopup')) {
				const submenu = menuOf(item)
				pending = submenu && !popoverOpen(submenu) ? 'first' : undefined
			} else if (item.localName === 'a' && event.key === ' ') {
				event.preventDefault()
				item.click()
			}
			return
		}
		const items = listItems(menu)
		const current = item ? items.indexOf(item) : -1
		const skip = (index: number): boolean => disabled(items[index]!)
		let target = listKeyTarget(event.key, current, items.length, skip)
		if (target === undefined && typeaheadKey(event)) {
			target = typeaheadIndex(
				items.map((entry) => entry.querySelector('[data-menubar-label]')?.textContent ?? entry.textContent ?? ''),
				typeahead.push(event.key),
				current,
				skip,
			)
		}
		if (target === undefined || target < 0) return
		event.preventDefault()
		items[target]?.focus()
	}

	listen(root, 'keydown', (event) => {
		const key = event as KeyboardEvent
		if (key.defaultPrevented) return
		const target = key.target as HTMLElement
		const trigger = target.closest<HTMLButtonElement>('[data-menubar-trigger]')
		if (trigger) {
			barKey(key, trigger)
			return
		}
		const menu = target.closest<HTMLElement>('[data-menubar-menu]')
		if (!menu || !root.contains(menu)) return
		menuKey(key, menu, target.closest<HTMLElement>(itemSelector))
	})

	// Choosing an item closes the lists and gives the focus back to the bar; the item that opens a submenu does not.
	listen(root, 'click', (event) => {
		const item = (event.target as Element).closest<HTMLElement>(itemSelector)
		const menu = item?.closest<HTMLElement>('[data-menubar-menu]')
		if (!item || !menu || !root.contains(menu) || disabled(item) || item.hasAttribute('aria-haspopup')) return
		// After the handler of the item, which runs first, and the navigation of a link.
		queueMicrotask(() => closeToTrigger(menu))
	})

	// Where the pointer was last: a list that opens or scrolls under a still one also fires `pointerover`, and that must
	// not take the focus from the keyboard.
	let pointerAt: string | undefined
	const pointerMoved = (event: PointerEvent): boolean => {
		const before = pointerAt
		pointerAt = `${event.clientX},${event.clientY}`
		return pointerAt !== before
	}
	for (const type of ['pointermove', 'pointerdown']) listen(root, type, (event) => void pointerMoved(event as PointerEvent))

	// The pointer: with a list open, the neighbor opens as it is reached; inside a list the item under it takes the focus,
	// and a submenu opens a moment after its item is reached.
	listen(root, 'pointerover', (event) => {
		const pointer = event as PointerEvent
		if (pointer.pointerType === 'touch' || !pointerMoved(pointer)) return
		const target = pointer.target as Element
		const trigger = target.closest<HTMLButtonElement>('[data-menubar-trigger]')
		if (trigger) {
			const menu = menuOf(trigger)
			if (menu && !trigger.disabled && !popoverOpen(menu) && anyOpen()) {
				trigger.focus()
				openMenu(trigger, undefined)
			}
			return
		}
		const item = target.closest<HTMLElement>(itemSelector)
		const menu = item?.closest<HTMLElement>('[data-menubar-menu]')
		if (!item || !menu || !root.contains(menu) || disabled(item)) return
		if (document.activeElement !== item) item.focus({ preventScroll: true })
		if (timer !== undefined) clearTimeout(timer)
		const own = item.hasAttribute('aria-haspopup') ? menuOf(item) : null
		// The submenus of this list that are not the one of this item close.
		for (const entry of listItems(menu)) {
			const submenu = entry.hasAttribute('aria-haspopup') ? menuOf(entry) : null
			if (submenu && submenu !== own) hide(submenu)
		}
		if (own && !popoverOpen(own))
			timer = setTimeout(() => {
				timer = undefined
				show(own, item)
			}, 120)
	})

	return () => {
		for (const release of releases.splice(0).reverse()) release()
	}
}
