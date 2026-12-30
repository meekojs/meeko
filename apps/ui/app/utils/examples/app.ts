/** Code of the page of `UIApp`: what does not come from a <DocsExample>. */
export const appCode = {
	setup: `<template>
	<UIApp><MeekoOutlet /></UIApp>
</template>`,
	toastPlace: `<template>
	<UIApp bind:toasts="{ narrow: 'top', wide: 'bottom-left' }"><MeekoOutlet /></UIApp>
</template>`,
	fromPage: `const { add } = useToast()

const confirm = useConfirm()

const remove = async () => {
	if (!(await confirm({ confirmLabel: 'Eliminar', danger: true, title: '¿Eliminar el borrador?' }))) return
	await api.drafts.remove(id)
	add({ status: 'success', title: 'Borrador eliminado' })
}`,
}
