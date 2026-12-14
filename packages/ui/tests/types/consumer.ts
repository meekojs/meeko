// @ts-expect-error Package internals have no public entry point.
import type { createModalManager } from '@meekojs/ui/internal'
import type { ModalContext, ModalDismissReason, ModalInstanceContext, UIConfirmOptions } from '@meekojs/ui/runtime'
// @ts-expect-error Internal registry and resolver types are not public named exports.
import type { ModalArgs, ModalInstance, ModalName, ModalResolver } from '@meekojs/ui/runtime'
type _PrivateManager = typeof createModalManager

import { useModal, useModalInstance, useModalParam } from '@meekojs/ui/runtime'
// @ts-expect-error Internal helpers are not part of the public runtime.
import { provideModal } from '@meekojs/ui/runtime'
type _InternalTypes = [ModalArgs, ModalInstance, ModalName, ModalResolver]
void provideModal

const context: ModalContext = useModal()
const instanceContext: ModalInstanceContext<boolean> = useModalInstance<boolean>()
const reason: ModalDismissReason = 'escape'
void [context, instanceContext, reason]

declare module '@meekojs/meeko' {
	interface ComponentRegistry {
		ModalConfirm: { renderToString(props: { message: string }): string }
		ModalUserCreate: { renderToString(props: { organizationId: number }): string }
		Button: { renderToString(props: { label: string }): string }
	}
}

const modal = useModal()
const result: Promise<boolean | undefined> = modal.open<boolean>('ModalConfirm', { message: 'Continue?' })
void result
modal.open('ModalUserCreate', { organizationId: 1 })
// @ts-expect-error Only Modal-prefixed components can be opened.
modal.open('Button', { label: 'Save' })
// @ts-expect-error Props remain correlated with the selected component.
modal.open('ModalUserCreate', { message: 'Wrong' })
// @ts-expect-error Missing required prop.
modal.open('ModalConfirm', {})
// @ts-expect-error The result includes cancellation.
const requiredResult: Promise<boolean> = modal.open<boolean>('ModalConfirm', { message: 'Continue?' })
void requiredResult
const instance = useModalInstance<{ id: number }>()
instance.close({ id: 1 })
instance.dismiss()
// @ts-expect-error Result contracts are checked at the call site.
instance.close('wrong')
// @ts-expect-error Instance snapshots cannot be assigned by consumers.
modal.instances.value = new Map()
// @ts-expect-error Instance snapshots expose a read-only Map.
modal.instances.value.clear()
const decision: Promise<boolean> = modal.confirm({ title: 'Delete?', description: 'It cannot be undone.', color: 'danger', confirmLabel: 'Delete', cancelLabel: 'Keep', size: 'md' })
void decision
const options: UIConfirmOptions = { title: 'Discard changes?' }
void modal.confirm(options)
// @ts-expect-error A confirmation needs its title.
void modal.confirm({ description: 'Missing title' })
// @ts-expect-error The color is one of a button.
void modal.confirm({ title: 'Wrong color', color: 'accent' })
// @ts-expect-error tone is gone: color: 'danger'.
void modal.confirm({ title: 'Old tone', tone: 'danger' })
void modal.confirm({ title: 'Own surface', surface: '#7c3aed' })
// @ts-expect-error The surface is a CSS color, a string.
void modal.confirm({ title: 'Wrong surface', surface: 7 })
const customer = useModalParam('customer', { beforeDismiss: () => modal.confirm({ title: 'Discard?' }) })
customer.show('42')
customer.open.value = false
// @ts-expect-error The value is read here and written with show().
customer.value.value = '43'
modal.openFromUrl('settings', (value) => (value === 'billing' ? ['ModalUserCreate', { organizationId: 1 }] : undefined), { history: true })
// @ts-expect-error What the URL opens is correlated like open(): the props belong to the component.
modal.openFromUrl('settings', () => ['ModalUserCreate', { message: 'Wrong' }])
