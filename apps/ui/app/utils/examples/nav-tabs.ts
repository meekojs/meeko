export const navTabsExamples = {
	layout: `<script lang="ts">
	// Lo que comparten las páginas de la cuenta. Se queda al cambiar de pestaña: solo cambia lo de debajo.
	const tabs = [
		{ label: 'Perfil', to: '/account' },
		{ label: 'Seguridad', to: '/account/security' },
		{ label: 'Avisos', to: '/account/notices' },
	] as const
</script>

<template>
	<UIPage width="narrow">
		<UIPageHeader title="Tu cuenta">
			<snippet name="tabs">
				<UINavTabs
					label="Tu cuenta"
					bind:items="tabs"
				/>
			</snippet>
		</UIPageHeader>
		<MeekoOutlet />
	</UIPage>
</template>`,
	route: `const { id } = useRoute().params.value

const tabs = [
	{ href: href('/clients/[id]', { params: { id } }), label: 'Datos' },
	{ href: href('/clients/[id]/orders', { params: { id } }), label: 'Pedidos' },
]`,
}
