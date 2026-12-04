/** Ejemplos copiables de `UIPagination`. */
export const paginationExamples = {
	loadMore: `<UIPagination bind:shown="rows.value.length" bind:total="total" bind:hasMore="more.value"
  bind:busy="loading.value" on:loadMore="load" />`,
	moreLink: `<!-- Un enlace con el cursor en la URL: funciona sin JavaScript -->
<UIPagination bind:shown="rows.length" bind:total="total"
  bind:moreLink="{ to: '/orders', search: { cursor: next } }" />`,
	numbered: `<script lang="ts">
  const page = signal(1)
</script>

<UIPagination model:page="page" bind:total="total" bind:pageSize="20" edges on:change="load" />`,
	link: `<!-- Cada página es un enlace: la URL guarda el estado -->
<UIPagination bind:page="query.page" bind:pageCount="pages"
  bind:pageLink="(page) => ({ to: '/orders', search: { page: String(page) } })" />`,
}

/** Ejemplos copiables de `UIPagination`, en inglés. */
export const paginationEnglishExamples = {
	loadMore: `<UIPagination bind:shown="rows.value.length" bind:total="total" bind:hasMore="more.value"
  bind:busy="loading.value" on:loadMore="load" />`,
	moreLink: `<!-- A link with the cursor in the URL: it works without JavaScript -->
<UIPagination bind:shown="rows.length" bind:total="total"
  bind:moreLink="{ to: '/orders', search: { cursor: next } }" />`,
	numbered: `<script lang="ts">
  const page = signal(1)
</script>

<UIPagination model:page="page" bind:total="total" bind:pageSize="20" edges on:change="load" />`,
	link: `<!-- Each page is a link: the URL keeps the state -->
<UIPagination bind:page="query.page" bind:pageCount="pages"
  bind:pageLink="(page) => ({ to: '/orders', search: { page: String(page) } })" />`,
}
