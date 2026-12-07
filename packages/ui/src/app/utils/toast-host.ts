import { modalTopAttribute } from './modal-dialog'

/** The topmost modal dialog that is open: the one that <UIModal>, <UIDrawer> and <UICommandPalette> mark, else the last one of the document. */
function topModal(document: Document): HTMLDialogElement | undefined {
	let last: HTMLDialogElement | undefined
	for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog:modal')) {
		if (dialog.hasAttribute(modalTopAttribute)) return dialog
		last = dialog
	}
	return last
}

/**
 * Makes the host of the toasts of <UIApp> (a manual popover in the top layer, outside of every dialog) usable while a
 * modal dialog is open: a modal makes everything outside of itself inert, so a toast over it would not answer to the
 * pointer or the keyboard, and one that was already in view would stay under its backdrop. While a modal is open the host
 * lives inside the topmost one, which keeps it interactive, and it shows again after the dialog so that it is on top; when
 * the modals are gone it returns to its place. And keeps the newest toast in view: the host scrolls, and a new toast
 * goes below the others. Returns what releases both.
 */
export function mountToastHost(host: HTMLElement): () => void {
	const document = host.ownerDocument
	// Where the host belongs, marked the first time it leaves.
	const home = document.createComment('')
	const show = (): void => {
		if (host.isConnected && !host.matches(':popover-open')) host.showPopover?.()
	}
	const place = (): void => {
		const dialog = topModal(document)
		const parent = dialog ?? home.parentNode
		// No modal now, and none ever: the host has not moved.
		if (!parent) return
		if (host.parentNode !== parent) {
			if (dialog) {
				if (!home.parentNode) host.before(home)
				dialog.append(host)
			} else parent.insertBefore(host, home)
		}
		// Moving it hides the popover: shown again, it is above the dialog in the top layer.
		show()
	}
	// A dialog opens, closes or changes its place in the stack (attributes), or leaves the page without closing and takes
	// the host with it (children): any other change of the page is none of the host's business.
	const stack = new MutationObserver((records) => {
		if (host.isConnected && records.every((record) => record.type === 'childList')) return
		place()
	})
	stack.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', modalTopAttribute] })
	const added = new MutationObserver((records) => {
		if (records.some((record) => record.addedNodes.length > 0)) host.scrollTo({ top: host.scrollHeight })
	})
	added.observe(host, { childList: true })
	show()
	place()
	return () => {
		stack.disconnect()
		added.disconnect()
		if (home.parentNode) home.parentNode.insertBefore(host, home)
		home.remove()
	}
}
