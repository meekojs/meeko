import type { useConfirmCode as spanish } from './use-confirm'

export const englishUseConfirmCode = {
	confirm: `const confirm = useConfirm()

const remove = async (client: Client) => {
	const isRemoved = await confirm({
		confirmLabel: 'Delete',
		danger: true,
		description: 'This cannot be undone.',
		// Optional: it does it without closing the question and, if it fails, lets you retry.
		run: () => api.clients.remove(client.id),
		title: \`Delete \${client.name}?\`,
	})
	if (isRemoved) reload()
}`,
} satisfies typeof spanish
