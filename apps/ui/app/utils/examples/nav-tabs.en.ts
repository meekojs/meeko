export const navTabsEnglishExamples = {
	layout: `<script lang="ts">
	// What the pages of the account share. It stays while the tab changes: only what is under it does.
	const tabs = [
		{ label: 'Profile', to: '/account' },
		{ label: 'Security', to: '/account/security' },
		{ label: 'Notices', to: '/account/notices' },
	] as const
</script>

<template>
	<UIPage width="narrow">
		<UIPageHeader title="Your account">
			<snippet name="tabs">
				<UINavTabs
					label="Your account"
					bind:items="tabs"
				/>
			</snippet>
		</UIPageHeader>
		<MeekoOutlet />
	</UIPage>
</template>`,
	route: `const { id } = useRoute().params.value

const tabs = [
	{ href: href('/clients/[id]', { params: { id } }), label: 'Details' },
	{ href: href('/clients/[id]/orders', { params: { id } }), label: 'Orders' },
]`,
}
