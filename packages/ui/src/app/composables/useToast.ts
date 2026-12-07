import type { PluginApp } from '@meekojs/meeko/framework'

import { createContext, inject, onCleanup, signal } from '@meekojs/meeko'

import type { UIToastContext, UIToastEntry, UIToastProps } from '../components/Toast/types'

const toastKey = createContext<UIToastContext>('@meekojs/ui/toast')

/** How many toasts the host shows at once: past it, the oldest one that is not persistent (`duration: 0`) is dismissed. */
export const toastMax = 5

/** The entries without the oldest dismissible ones that exceed `max`; the last, the newest, always stays. */
function capEntries(entries: readonly UIToastEntry[], max: number): readonly UIToastEntry[] {
	const kept = [...entries]
	while (kept.length > max) {
		const oldest = kept.findIndex((entry, index) => index < kept.length - 1 && entry.duration !== 0)
		if (oldest === -1) break
		kept.splice(oldest, 1)
	}
	return kept
}

/**
 * Notificaciones de la aplicación con un host UIApp. El estado se aísla por petición SSR.
 * @since 1.8.0
 * @example
 * ```ts
 * import { useToast } from '@meekojs/ui/runtime'
 * const toast = useToast()
 * toast.add({ text: 'Cambios guardados', color: 'success', duration: 5000 })
 * ```
 */
export function useToast(): UIToastContext {
	const context = inject(toastKey)
	if (!context) throw new Error('useToast requires a parent UIApp')
	return context
}

/** Estado privado del host; no se comparte entre peticiones ni aplicaciones. */
export function createToastManager(max: number = toastMax) {
	const entries = signal<readonly UIToastEntry[]>([])
	let nextId = 0
	const context: UIToastContext = {
		add(props: UIToastProps) {
			const id = ++nextId
			entries.value = capEntries([...entries.value, { ...props, id }], max)
			return id
		},
		remove(id) {
			entries.value = entries.value.filter((entry) => entry.id !== id)
		},
		clear() {
			entries.value = []
		},
	}
	return { ...context, entries }
}

const managerKey = createContext<ReturnType<typeof createToastManager>>('@meekojs/ui/toast.manager')

/** Registro privado por aplicación, antes de hidratar páginas y layouts. */
export function installToastPlugin(app: Pick<PluginApp, 'provide' | 'side'>): void {
	const manager = createToastManager()
	app.provide(managerKey, manager)
	app.provide(toastKey, {
		...manager,
		add(props) {
			if (app.side !== 'client') throw new Error('Toasts can only be opened in the browser')
			return manager.add(props)
		},
	})
}

/** Vincula el host visual a la vida de UIApp. */
export function useToastHost() {
	const manager = inject(managerKey)
	onCleanup(manager.clear)
	return manager
}
