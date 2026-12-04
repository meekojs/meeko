/** Ejemplos copiables de la página de context-menu, en español. */
export const contextMenuExamples = {
	contextMenu: `<script lang="ts">
  import type { UIMenuEntry } from '@meekojs/ui/runtime'

  const items: UIMenuEntry[] = [
    { label: 'Renombrar', shortcut: 'F2', onSelect: () => rename() },
    { label: 'Duplicar', shortcut: 'Ctrl+D', onSelect: () => duplicate() },
    { label: 'Archivar', disabled: true },
    { separator: true },
    { label: 'Eliminar', color: 'danger', shortcut: 'Del', onSelect: () => remove() },
  ]
</script>

<template>
  <UIContextMenu focusable label="Acciones del archivo" bind:items="items">
    <p>Haz clic derecho aquí, o enfoca la zona y pulsa Mayús+F10.</p>
  </UIContextMenu>
</template>`,
	row: `<!-- Las mismas acciones, en el menú contextual y en un menú visible de la fila -->
<UIContextMenu bind:items="actionsOf(file)">
  <UIItem variant="outline" bind:title="file.name">
    <snippet name="actions">
      <UIMenu size="sm" placement="bottom-end" bind:ariaLabel="'Acciones de ' + file.name" bind:items="actionsOf(file)" />
    </snippet>
  </UIItem>
</UIContextMenu>`,
	snippets: `<UIContextMenu ref:menu bind:items="items">
  <canvas id="board" tabindex="0"></canvas>
  <!-- El interior de cada ítem; sin él, icono, texto y atajo -->
  <snippet name="item" params="item"><strong>{item.label}</strong></snippet>
</UIContextMenu>

<!-- Abrirlo desde código, en unas coordenadas de la ventana -->
<button type="button" on:click="() => menu.value?.openAt(120, 80)">Abrir el menú</button>`,
}

/** The copyable examples of the context-menu page, in English. */
export const contextMenuEnglishExamples = {
	contextMenu: `<script lang="ts">
  import type { UIMenuEntry } from '@meekojs/ui/runtime'

  const items: UIMenuEntry[] = [
    { label: 'Rename', shortcut: 'F2', onSelect: () => rename() },
    { label: 'Duplicate', shortcut: 'Ctrl+D', onSelect: () => duplicate() },
    { label: 'Archive', disabled: true },
    { separator: true },
    { label: 'Delete', color: 'danger', shortcut: 'Del', onSelect: () => remove() },
  ]
</script>

<template>
  <UIContextMenu focusable label="File actions" bind:items="items">
    <p>Right-click here, or focus the area and press Shift+F10.</p>
  </UIContextMenu>
</template>`,
	row: `<!-- The same actions, in the context menu and in a visible menu of the row -->
<UIContextMenu bind:items="actionsOf(file)">
  <UIItem variant="outline" bind:title="file.name">
    <snippet name="actions">
      <UIMenu size="sm" placement="bottom-end" bind:ariaLabel="'Actions for ' + file.name" bind:items="actionsOf(file)" />
    </snippet>
  </UIItem>
</UIContextMenu>`,
	snippets: `<UIContextMenu ref:menu bind:items="items">
  <canvas id="board" tabindex="0"></canvas>
  <!-- The inside of each item; without it, icon, text and shortcut -->
  <snippet name="item" params="item"><strong>{item.label}</strong></snippet>
</UIContextMenu>

<!-- Open it from code, at window coordinates -->
<button type="button" on:click="() => menu.value?.openAt(120, 80)">Open the menu</button>`,
}
