/** Ejemplos copiables de la página de menu, en español. */
export const menuExamples = {
	menu: `<script lang="ts">
  import type { UIMenuEntry } from '@meekojs/ui/runtime'

  const items: UIMenuEntry[] = [
    { label: 'Renombrar', shortcut: 'F2', onSelect: () => rename() },
    { label: 'Duplicar', onSelect: () => duplicate() },
    { label: 'Ver en Popover', to: '/popover' },
    { label: 'Archivar', disabled: true },
    { separator: true },
    { label: 'Eliminar', color: 'danger', onSelect: () => remove() },
  ]
</script>

<template>
  <UIMenu triggerLabel="Acciones del proyecto" bind:items="items" on:select="(item) => console.log(item.label)" />
</template>`,
	menuRow: `<UITable caption="Archivos" bind:hideCaption="true" rowKey="id" bind:rows="files" bind:columns="columns">
  <snippet name="cell-actions" params="file">
    <UIMenu bind:ariaLabel="'Acciones de ' + file.name" size="sm" placement="bottom-end" bind:items="actionsOf(file)" />
  </snippet>
</UITable>`,
	menuSnippets: `<UIMenu label="Cuenta" bind:items="[{ label: 'Perfil', to: '/profile' }, { label: 'Salir', onSelect: logout }]">
  <snippet name="trigger"><img src="/me.png" alt="Mi cuenta" width="24" height="24" /></snippet>
  <snippet name="item" params="item"><strong>{item.label}</strong></snippet>
  <button type="button" role="menuitem" on:click="openHelp">Ayuda</button>
</UIMenu>`,
}

/** The copyable examples of the menu page, in English. */
export const menuEnglishExamples = {
	menu: `<script lang="ts">
  import type { UIMenuEntry } from '@meekojs/ui/runtime'

  const items: UIMenuEntry[] = [
    { label: 'Rename', shortcut: 'F2', onSelect: () => rename() },
    { label: 'Duplicate', onSelect: () => duplicate() },
    { label: 'See Popover', to: '/popover' },
    { label: 'Archive', disabled: true },
    { separator: true },
    { label: 'Delete', color: 'danger', onSelect: () => remove() },
  ]
</script>

<template>
  <UIMenu triggerLabel="Project actions" bind:items="items" on:select="(item) => console.log(item.label)" />
</template>`,
	menuRow: `<UITable caption="Files" bind:hideCaption="true" rowKey="id" bind:rows="files" bind:columns="columns">
  <snippet name="cell-actions" params="file">
    <UIMenu bind:ariaLabel="'Actions for ' + file.name" size="sm" placement="bottom-end" bind:items="actionsOf(file)" />
  </snippet>
</UITable>`,
	menuSnippets: `<UIMenu label="Account" bind:items="[{ label: 'Profile', to: '/profile' }, { label: 'Sign out', onSelect: logout }]">
  <snippet name="trigger"><img src="/me.png" alt="My account" width="24" height="24" /></snippet>
  <snippet name="item" params="item"><strong>{item.label}</strong></snippet>
  <button type="button" role="menuitem" on:click="openHelp">Help</button>
</UIMenu>`,
}
