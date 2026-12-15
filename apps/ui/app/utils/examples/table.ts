/** Ejemplos copiables de la página de table. */
export const tableExamples = {
	table: `<script lang="ts">
  import type { TableColumn } from '@meekojs/ui/runtime'

  interface Project { id: number; name: string; status: string }
  const columns = [
    { key: 'name', label: 'Proyecto' },
    { key: 'status', label: 'Estado', format: value => value.toUpperCase() },
  ] satisfies TableColumn<Project>[]
  const rows = signal<Project[]>([
    { id: 1, name: 'Sitio principal', status: 'Publicado' },
  ])
</script>

<template>
  <UITable bind:columns="columns" bind:rows="rows.value"
    rowKey="id" caption="Proyectos del equipo" />
</template>`,
	tableColumnSnippets: `<UITable bind:columns="columns" bind:rows="rows.value" rowKey="id">
  <!-- value es string: el tipo de Project['status']. -->
  <snippet name="cell-status" params="row, value">
    <UIBadge bind:color="value === 'Publicado' ? 'primary' : 'neutral'">{value}</UIBadge>
  </snippet>
  <snippet name="header-name" params="column">
    <abbr title="Nombre del proyecto">{column.label}</abbr>
  </snippet>
  <!-- name="cell-email" no compila: Project no tiene email. -->
</UITable>`,
	rowClick: `<UITable
  rowKey="id"
  caption="Pedidos"
  bind:rows="orders"
  bind:columns="columns"
  bind:rowLabel="(row) => \`Ver \${row.id}\`"
  on:rowClick="(row) => open(row)"
/>`,
}

/** Los mismos ejemplos, en inglés. */
export const tableEnglishExamples = {
	table: `<script lang="ts">
  import type { TableColumn } from '@meekojs/ui/runtime'

  interface Project { id: number; name: string; status: string }
  const columns = [
    { key: 'name', label: 'Project' },
    { key: 'status', label: 'Status', format: value => value.toUpperCase() },
  ] satisfies TableColumn<Project>[]
  const rows = signal<Project[]>([
    { id: 1, name: 'Main site', status: 'Published' },
  ])
</script>

<template>
  <UITable bind:columns="columns" bind:rows="rows.value"
    rowKey="id" caption="Team projects" />
</template>`,
	tableColumnSnippets: `<UITable bind:columns="columns" bind:rows="rows.value" rowKey="id">
  <!-- value is a string: the type of Project['status']. -->
  <snippet name="cell-status" params="row, value">
    <UIBadge bind:color="value === 'Published' ? 'primary' : 'neutral'">{value}</UIBadge>
  </snippet>
  <snippet name="header-name" params="column">
    <abbr title="Project name">{column.label}</abbr>
  </snippet>
  <!-- name="cell-email" does not compile: Project has no email. -->
</UITable>`,
	rowClick: `<UITable
  rowKey="id"
  caption="Orders"
  bind:rows="orders"
  bind:columns="columns"
  bind:rowLabel="(row) => \`Open \${row.id}\`"
  on:rowClick="(row) => open(row)"
/>`,
}
