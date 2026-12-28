/** Cómo se escribe useSearchFilters. */
export const searchFiltersExamples = {
	usage: `const { clear, filters, isFiltered, page } = useSearchFilters('state', 'text')

const shown = computed(() => orders.filter((order) => matchesText(order.client, filters.text.value)))

<UISearchInput label="Buscar" model="filters.text" />
<UISelect label="Estado" model="filters.state" bind:options="states" />
<UIButton bind:unavailable="!isFiltered.value" on:click="clear">Quitar los filtros</UIButton>
<UITable model:page="page" bind:rows="shown.value" … />`,
}

export const searchFiltersEnglishExamples: typeof searchFiltersExamples = {
	usage: `const { clear, filters, isFiltered, page } = useSearchFilters('state', 'text')

const shown = computed(() => orders.filter((order) => matchesText(order.client, filters.text.value)))

<UISearchInput label="Search" model="filters.text" />
<UISelect label="Status" model="filters.state" bind:options="states" />
<UIButton bind:unavailable="!isFiltered.value" on:click="clear">Remove the filters</UIButton>
<UITable model:page="page" bind:rows="shown.value" … />`,
}
