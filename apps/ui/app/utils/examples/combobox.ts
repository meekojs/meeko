/** Ejemplos copiables de /components/combobox. */
export const comboboxExamples = {
	combobox: `<UICombobox id="topics" model="chosen" bind:options="topics"
  name="topics" multiple searchable bind:max="2" placeholder="Busca un tema" />`,
	filter: `<script lang="ts">
  import type { ComboboxFilter } from '@meekojs/ui/runtime'

  const chosen = signal<string[]>([])
  // Búsqueda en un servidor: cancela la petición anterior con el AbortSignal.
  const search: ComboboxFilter<string> = (query, { signal }) =>
    fetch('/api/topics?q=' + encodeURIComponent(query), { signal }).then((response) => response.json())
</script>

<template>
  <UICombobox model="chosen" bind:options="topics" bind:filter="search" searchable multiple>
    <snippet name="empty">Sin resultados para esa búsqueda</snippet>
    <snippet name="loading">Buscando…</snippet>
  </UICombobox>
</template>`,
}

export const comboboxEnglishExamples = {
	combobox: `<UICombobox id="topics" model="chosen" bind:options="topics"
  name="topics" multiple searchable bind:max="2" placeholder="Search for a topic" />`,
	filter: `<script lang="ts">
  import type { ComboboxFilter } from '@meekojs/ui/runtime'

  const chosen = signal<string[]>([])
  // Search on a server: cancel the previous request with the AbortSignal.
  const search: ComboboxFilter<string> = (query, { signal }) =>
    fetch('/api/topics?q=' + encodeURIComponent(query), { signal }).then((response) => response.json())
</script>

<template>
  <UICombobox model="chosen" bind:options="topics" bind:filter="search" searchable multiple>
    <snippet name="empty">No results for that search</snippet>
    <snippet name="loading">Searching…</snippet>
  </UICombobox>
</template>`,
}
