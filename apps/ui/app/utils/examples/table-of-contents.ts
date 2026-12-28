/** Ejemplos copiables de la página de table-of-contents. */
export const tableOfContentsExamples = {
	page: `<UIPage toc>
	<UIPageHeader title="Ajustes" />
	<UISection id="perfil" title="Perfil">…</UISection>
	<UISection id="facturas" title="Facturas">…</UISection>
</UIPage>`,
	article: `<script lang="ts">
	const { article } = defineProps<{ article: string }>()

	const parts = [
		{ id: 'que-incluye', label: 'Qué incluye' },
		{ id: 'el-envio', label: 'El envío' },
		{ id: 'fuera-de-la-ciudad', label: 'Fuera de la ciudad', level: 3 },
	]
</script>

<template>
	<UIPage bind:toc="parts">
		<UIProse><div html="article" /></UIProse>
	</UIPage>
</template>`,
}
