/** Copyable examples of the table-of-contents page. */
export const englishTableOfContentsExamples = {
	page: `<UIPage toc>
	<UIPageHeader title="Settings" />
	<UISection id="profile" title="Profile">…</UISection>
	<UISection id="invoices" title="Invoices">…</UISection>
</UIPage>`,
	article: `<script lang="ts">
	const { article } = defineProps<{ article: string }>()

	const parts = [
		{ id: 'whats-included', label: 'What it includes' },
		{ id: 'delivery', label: 'Delivery' },
		{ id: 'outside-the-city', label: 'Outside the city', level: 3 },
	]
</script>

<template>
	<UIPage bind:toc="parts">
		<UIProse><div html="article" /></UIProse>
	</UIPage>
</template>`,
}
