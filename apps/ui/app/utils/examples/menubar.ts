/** Ejemplos copiables de la página de menubar, en español. */
export const menubarExamples = {
	menubar: `<script lang="ts">
  import type { UIMenubarMenu } from '@meekojs/ui/runtime'

  const menus: UIMenubarMenu[] = [
    {
      label: 'Archivo',
      items: [
        { label: 'Nuevo', shortcut: ['Ctrl', 'N'], onSelect: () => create() },
        { label: 'Guardar', shortcut: ['Ctrl', 'S'], onSelect: () => save() },
        { separator: true },
        { label: 'Exportar', items: [{ label: 'Como PDF', onSelect: exportPdf }, { label: 'Copiar enlace', onSelect: copyLink }] },
        { separator: true },
        { label: 'Salir sin guardar', color: 'danger', onSelect: () => quit() },
      ],
    },
    {
      label: 'Editar',
      items: [{ label: 'Deshacer', shortcut: ['Ctrl', 'Z'] }, { label: 'Cortar', shortcut: ['Ctrl', 'X'], disabled: true }],
    },
    { label: 'Ayuda', items: [{ label: 'Documentación', to: '/components/menu' }] },
  ]
</script>

<template>
  <UIMenubar label="Menú del editor" bind:menus="menus" on:select="(item) => console.log(item.label)" />
</template>`,
	menubarModels: `<script lang="ts">
  import type { MenubarChecked, MenubarRadio, UIMenubarMenu } from '@meekojs/ui/runtime'

  const checked = signal<MenubarChecked>({ grid: true, ruler: false })
  const radio = signal<MenubarRadio>({ zoom: '100' })
  const menus: UIMenubarMenu[] = [
    {
      label: 'Ver',
      items: [
        { type: 'checkbox', name: 'grid', label: 'Cuadrícula', shortcut: ['Ctrl', 'G'] },
        { type: 'checkbox', name: 'ruler', label: 'Reglas' },
        { separator: true },
        {
          group: 'Zoom',
          items: [
            { type: 'radio', name: 'zoom', value: '100', label: '100 %' },
            { type: 'radio', name: 'zoom', value: '150', label: '150 %' },
            { type: 'radio', name: 'zoom', value: '200', label: '200 %' },
          ],
        },
      ],
    },
  ]
</script>

<template>
  <UIMenubar label="Menú de vista" model:checked="checked" model:radio="radio" bind:menus="menus" />
</template>`,
}

/** The copyable examples of the menubar page, in English. */
export const menubarEnglishExamples = {
	menubar: `<script lang="ts">
  import type { UIMenubarMenu } from '@meekojs/ui/runtime'

  const menus: UIMenubarMenu[] = [
    {
      label: 'File',
      items: [
        { label: 'New', shortcut: ['Ctrl', 'N'], onSelect: () => create() },
        { label: 'Save', shortcut: ['Ctrl', 'S'], onSelect: () => save() },
        { separator: true },
        { label: 'Export', items: [{ label: 'As PDF', onSelect: exportPdf }, { label: 'Copy link', onSelect: copyLink }] },
        { separator: true },
        { label: 'Quit without saving', color: 'danger', onSelect: () => quit() },
      ],
    },
    {
      label: 'Edit',
      items: [{ label: 'Undo', shortcut: ['Ctrl', 'Z'] }, { label: 'Cut', shortcut: ['Ctrl', 'X'], disabled: true }],
    },
    { label: 'Help', items: [{ label: 'Documentation', to: '/components/menu' }] },
  ]
</script>

<template>
  <UIMenubar label="Editor menu" bind:menus="menus" on:select="(item) => console.log(item.label)" />
</template>`,
	menubarModels: `<script lang="ts">
  import type { MenubarChecked, MenubarRadio, UIMenubarMenu } from '@meekojs/ui/runtime'

  const checked = signal<MenubarChecked>({ grid: true, ruler: false })
  const radio = signal<MenubarRadio>({ zoom: '100' })
  const menus: UIMenubarMenu[] = [
    {
      label: 'View',
      items: [
        { type: 'checkbox', name: 'grid', label: 'Grid', shortcut: ['Ctrl', 'G'] },
        { type: 'checkbox', name: 'ruler', label: 'Rulers' },
        { separator: true },
        {
          group: 'Zoom',
          items: [
            { type: 'radio', name: 'zoom', value: '100', label: '100 %' },
            { type: 'radio', name: 'zoom', value: '150', label: '150 %' },
            { type: 'radio', name: 'zoom', value: '200', label: '200 %' },
          ],
        },
      ],
    },
  ]
</script>

<template>
  <UIMenubar label="View menu" model:checked="checked" model:radio="radio" bind:menus="menus" />
</template>`,
}
