import type { appCode as spanish } from './app'

export const englishAppCode = {
	setup: `<template>
	<UIApp><MeekoOutlet /></UIApp>
</template>`,
	toastPlace: `<template>
	<UIApp bind:toasts="{ narrow: 'top', wide: 'bottom-left' }"><MeekoOutlet /></UIApp>
</template>`,
	fromPage: `const { add } = useToast()

const confirm = useConfirm()

const remove = async () => {
	if (!(await confirm({ confirmLabel: 'Delete', danger: true, title: 'Delete the draft?' }))) return
	await api.drafts.remove(id)
	add({ status: 'success', title: 'Draft deleted' })
}`,
} satisfies typeof spanish
