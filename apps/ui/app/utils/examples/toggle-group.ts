/** Ejemplos copiables de la página de toggle-group, en español. */
export const toggleGroupExamples = {
	single: `<script lang="ts">
  const align = signal<string | undefined>('left')
  const items = [
    { value: 'left', label: 'Izquierda', icon: 'M2.5 4.5h11M2.5 8h7M2.5 11.5h9' },
    { value: 'center', label: 'Centro', icon: 'M2.5 4.5h11M4.5 8h7M3.5 11.5h9' },
    { value: 'right', label: 'Derecha', icon: 'M2.5 4.5h11M6.5 8h7M4.5 11.5h9' },
  ]
</script>

<template>
  <UIToggleGroup label="Alineación" iconOnly model:value="align" bind:items="items" />
</template>`,
	multiple: `<script lang="ts">
  const formats = signal<string[]>(['bold'])
  const items = [
    { value: 'bold', label: 'Negrita' },
    { value: 'italic', label: 'Cursiva' },
    { value: 'underline', label: 'Subrayado' },
    { value: 'strike', label: 'Tachado', disabled: true },
  ]
</script>

<template>
  <UIToggleGroup label="Formato" type="multiple" model:value="formats" bind:items="items" on:change="save" />
</template>`,
	appearance: `<UIToggleGroup label="Vista" required orientation="vertical" size="sm" model:value="view" bind:items="views" />
<UIToggleGroup label="Tono" variant="soft" color="primary" radius="full" model:value="tone" bind:items="tones" />
<UIToggleGroup label="Deshabilitado" variant="ghost" disabled model:value="tone" bind:items="tones" />`,
	underline: `<script lang="ts">
  const filter = signal<string | undefined>('all')
  const items = [
    { value: 'all', label: 'Todos' },
    { value: 'active', label: 'Activos' },
    { value: 'draft', label: 'Borradores' },
    { value: 'archived', label: 'Archivados', disabled: true },
  ]
</script>

<template>
  <UIToggleGroup label="Estado" variant="underline" required model:value="filter" bind:items="items" />
</template>`,
}

/** The copyable examples of the toggle-group page, in English. */
export const toggleGroupEnglishExamples = {
	single: `<script lang="ts">
  const align = signal<string | undefined>('left')
  const items = [
    { value: 'left', label: 'Left', icon: 'M2.5 4.5h11M2.5 8h7M2.5 11.5h9' },
    { value: 'center', label: 'Center', icon: 'M2.5 4.5h11M4.5 8h7M3.5 11.5h9' },
    { value: 'right', label: 'Right', icon: 'M2.5 4.5h11M6.5 8h7M4.5 11.5h9' },
  ]
</script>

<template>
  <UIToggleGroup label="Alignment" iconOnly model:value="align" bind:items="items" />
</template>`,
	multiple: `<script lang="ts">
  const formats = signal<string[]>(['bold'])
  const items = [
    { value: 'bold', label: 'Bold' },
    { value: 'italic', label: 'Italic' },
    { value: 'underline', label: 'Underline' },
    { value: 'strike', label: 'Strikethrough', disabled: true },
  ]
</script>

<template>
  <UIToggleGroup label="Format" type="multiple" model:value="formats" bind:items="items" on:change="save" />
</template>`,
	appearance: `<UIToggleGroup label="View" required orientation="vertical" size="sm" model:value="view" bind:items="views" />
<UIToggleGroup label="Tone" variant="soft" color="primary" radius="full" model:value="tone" bind:items="tones" />
<UIToggleGroup label="Disabled" variant="ghost" disabled model:value="tone" bind:items="tones" />`,
	underline: `<script lang="ts">
  const filter = signal<string | undefined>('all')
  const items = [
    { value: 'all', label: 'All' },
    { value: 'active', label: 'Active' },
    { value: 'draft', label: 'Drafts' },
    { value: 'archived', label: 'Archived', disabled: true },
  ]
</script>

<template>
  <UIToggleGroup label="Status" variant="underline" required model:value="filter" bind:items="items" />
</template>`,
}
