/** Ejemplos copiables de la página de data-table. */
export const dataTableExamples = {
	dataTable: `<script lang="ts">
  import type { DataTableColumn, DataTableSort } from '@meekojs/ui/runtime'

  interface Person { id: number; name: string; role: string; city: string; age: number }
  const columns = [
    { key: 'name', header: 'Nombre', sortable: true, rowHeader: true },
    { key: 'role', header: 'Puesto', sortable: true },
    { key: 'city', header: 'Ciudad', sortable: true, hideable: true },
    { key: 'age', header: 'Edad', sortable: true, numeric: true, hideable: true },
  ] satisfies DataTableColumn<Person>[]

  const people = signal<Person[]>([/* … */])
  const sort = signal<DataTableSort<Person> | null>({ key: 'name', direction: 'asc' })
  const selected = signal<number[]>([])
</script>

<template>
  <UIDataTable rowKey="id" caption="Equipo" filterable selectable bind:pageSize="5"
    bind:rows="people.value" bind:columns="columns"
    model:sort="sort" model:selected="selected" />
</template>`,
	snippets: `<UIDataTable rowKey="id" caption="Proyectos" filterable bind:rows="projects" bind:columns="columns">
  <!-- value es string: el tipo de Project['state']. -->
  <snippet name="cell-state" params="row, value">
    <UIBadge bind:color="value === 'Activo' ? 'primary' : 'neutral'">{value}</UIBadge>
  </snippet>
  <snippet name="actions" params="row">
    <UIButton size="sm" variant="ghost" on:click="() => open(row)">Abrir {row.name}</UIButton>
  </snippet>
  <snippet name="toolbar">
    <UIButton size="sm" on:click="add">Nuevo proyecto</UIButton>
  </snippet>
</UIDataTable>`,
	manual: `<script lang="ts">
  import type { DataTableSort } from '@meekojs/ui/runtime'

  const sort = signal<DataTableSort<Person> | null>(null)
  const filter = signal('')
  const page = signal(1)
  const rows = signal<Person[]>([])
  const total = signal(0)
  const loading = signal(true)

  // Cada cambio de un modelo es una consulta; la respuesta llega a rows y total.
  effect(() => {
    const query = { sort: sort.value, filter: filter.value, page: page.value }
    loading.value = true
    const controller = new AbortController()
    fetch('/api/people?' + new URLSearchParams({
      sort: query.sort ? query.sort.key + ':' + query.sort.direction : '',
      q: query.filter,
      page: String(query.page),
    }), { signal: controller.signal })
      .then((response) => response.json())
      .then((data) => { rows.value = data.rows; total.value = data.total; loading.value = false })
    return () => controller.abort()
  })
</script>

<template>
  <UIDataTable manual rowKey="id" caption="Directorio" filterable bind:pageSize="5"
    bind:rows="rows.value" bind:columns="columns" bind:total="total.value" bind:loading="loading.value"
    model:sort="sort" model:filter="filter" model:page="page" />
</template>`,
	rowClick: `<UIDataTable
  rowKey="id"
  selectable
  bind:rows="people"
  bind:columns="columns"
  bind:rowLabel="(person) => person.name"
  bind:ui="{ bodyRow: 'text-sm' }"
  on:rowClick="(person) => open(person)"
/>`,
}

/** Los mismos ejemplos, en inglés. */
export const dataTableEnglishExamples = {
	dataTable: `<script lang="ts">
  import type { DataTableColumn, DataTableSort } from '@meekojs/ui/runtime'

  interface Person { id: number; name: string; role: string; city: string; age: number }
  const columns = [
    { key: 'name', header: 'Name', sortable: true, rowHeader: true },
    { key: 'role', header: 'Role', sortable: true },
    { key: 'city', header: 'City', sortable: true, hideable: true },
    { key: 'age', header: 'Age', sortable: true, numeric: true, hideable: true },
  ] satisfies DataTableColumn<Person>[]

  const people = signal<Person[]>([/* … */])
  const sort = signal<DataTableSort<Person> | null>({ key: 'name', direction: 'asc' })
  const selected = signal<number[]>([])
</script>

<template>
  <UIDataTable rowKey="id" caption="Team" filterable selectable bind:pageSize="5"
    bind:rows="people.value" bind:columns="columns"
    model:sort="sort" model:selected="selected" />
</template>`,
	snippets: `<UIDataTable rowKey="id" caption="Projects" filterable bind:rows="projects" bind:columns="columns">
  <!-- value is a string: the type of Project['state']. -->
  <snippet name="cell-state" params="row, value">
    <UIBadge bind:color="value === 'Active' ? 'primary' : 'neutral'">{value}</UIBadge>
  </snippet>
  <snippet name="actions" params="row">
    <UIButton size="sm" variant="ghost" on:click="() => open(row)">Open {row.name}</UIButton>
  </snippet>
  <snippet name="toolbar">
    <UIButton size="sm" on:click="add">New project</UIButton>
  </snippet>
</UIDataTable>`,
	manual: `<script lang="ts">
  import type { DataTableSort } from '@meekojs/ui/runtime'

  const sort = signal<DataTableSort<Person> | null>(null)
  const filter = signal('')
  const page = signal(1)
  const rows = signal<Person[]>([])
  const total = signal(0)
  const loading = signal(true)

  // Each change of a model is a query; the response goes to rows and total.
  effect(() => {
    const query = { sort: sort.value, filter: filter.value, page: page.value }
    loading.value = true
    const controller = new AbortController()
    fetch('/api/people?' + new URLSearchParams({
      sort: query.sort ? query.sort.key + ':' + query.sort.direction : '',
      q: query.filter,
      page: String(query.page),
    }), { signal: controller.signal })
      .then((response) => response.json())
      .then((data) => { rows.value = data.rows; total.value = data.total; loading.value = false })
    return () => controller.abort()
  })
</script>

<template>
  <UIDataTable manual rowKey="id" caption="Directory" filterable bind:pageSize="5"
    bind:rows="rows.value" bind:columns="columns" bind:total="total.value" bind:loading="loading.value"
    model:sort="sort" model:filter="filter" model:page="page" />
</template>`,
	rowClick: `<UIDataTable
  rowKey="id"
  selectable
  bind:rows="people"
  bind:columns="columns"
  bind:rowLabel="(person) => person.name"
  bind:ui="{ bodyRow: 'text-sm' }"
  on:rowClick="(person) => open(person)"
/>`,
}
