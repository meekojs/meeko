/** Code of the page of `useConfirm`: what does not come from a <DocsExample>. */
export const useConfirmCode = {
	confirm: `const confirm = useConfirm()

const remove = async (client: Client) => {
	const isRemoved = await confirm({
		confirmLabel: 'Eliminar',
		danger: true,
		description: 'No se puede deshacer.',
		// Opcional: lo hace sin cerrar la pregunta y, si falla, deja reintentar.
		run: () => api.clients.remove(client.id),
		title: \`¿Eliminar a \${client.name}?\`,
	})
	if (isRemoved) reload()
}`,
}
