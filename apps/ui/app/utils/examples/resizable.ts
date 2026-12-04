/** Ejemplos copiables de la página de resizable. */
export const resizableExamples = {
	resizable: `<script lang="ts">
  const panels = [
    { id: 'files', defaultSize: 30, minSize: 15, maxSize: 50, collapsible: true, label: 'Archivos' },
    { id: 'editor', defaultSize: 70, label: 'Editor' },
  ]
  const sizes = signal<readonly number[]>([30, 70])
</script>

<template>
  <UIResizable model:sizes="sizes" bind:panels="panels" grip class="h-56 rounded-md border border-ui-border">
    <snippet name="panel-files" params="panel, size"><p>Archivos: {Math.round(size)} %</p></snippet>
    <snippet name="panel-editor" params="panel, size"><p>Editor: {Math.round(size)} %</p></snippet>
  </UIResizable>
</template>`,
	several: `<!-- Con tres paneles hay dos separadores; el snippet panel sirve a los que no tienen el suyo -->
<UIResizable bind:panels="panels" class="h-40 rounded-md border border-ui-border">
  <snippet name="panel" params="panel, size"><p>{panel.label}</p></snippet>
</UIResizable>`,
	vertical: `<!-- Uno encima de otro: el grupo necesita una altura -->
<UIResizable orientation="vertical" grip bind:panels="panels" class="h-64 rounded-md border border-ui-border">
  <snippet name="panel" params="panel, size"><p>{panel.label}</p></snippet>
</UIResizable>`,
	storage: `<!-- Guarda los tamaños en localStorage y los restaura al hidratar -->
<UIResizable storageKey="my-layout" bind:panels="panels" class="h-32 rounded-md border border-ui-border">
  <snippet name="panel" params="panel, size"><p>{panel.label}</p></snippet>
</UIResizable>`,
}

/** The same examples, in English. */
export const resizableEnglishExamples = {
	resizable: `<script lang="ts">
  const panels = [
    { id: 'files', defaultSize: 30, minSize: 15, maxSize: 50, collapsible: true, label: 'Files' },
    { id: 'editor', defaultSize: 70, label: 'Editor' },
  ]
  const sizes = signal<readonly number[]>([30, 70])
</script>

<template>
  <UIResizable model:sizes="sizes" bind:panels="panels" grip class="h-56 rounded-md border border-ui-border">
    <snippet name="panel-files" params="panel, size"><p>Files: {Math.round(size)} %</p></snippet>
    <snippet name="panel-editor" params="panel, size"><p>Editor: {Math.round(size)} %</p></snippet>
  </UIResizable>
</template>`,
	several: `<!-- With three panels there are two separators; the panel snippet serves the ones without their own -->
<UIResizable bind:panels="panels" class="h-40 rounded-md border border-ui-border">
  <snippet name="panel" params="panel, size"><p>{panel.label}</p></snippet>
</UIResizable>`,
	vertical: `<!-- One above the other: the group needs a height -->
<UIResizable orientation="vertical" grip bind:panels="panels" class="h-64 rounded-md border border-ui-border">
  <snippet name="panel" params="panel, size"><p>{panel.label}</p></snippet>
</UIResizable>`,
	storage: `<!-- Saves the sizes in localStorage and restores them when hydrating -->
<UIResizable storageKey="my-layout" bind:panels="panels" class="h-32 rounded-md border border-ui-border">
  <snippet name="panel" params="panel, size"><p>{panel.label}</p></snippet>
</UIResizable>`,
}
