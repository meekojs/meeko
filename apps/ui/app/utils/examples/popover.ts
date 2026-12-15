export const popoverExamples = {
	popoverMenu: `<script lang="ts">
  const action = signal('')
</script>

<template>
  <UIPopover role="menu" placement="bottom-start" bind:offset="6">
    <snippet name="trigger">Acciones del proyecto</snippet>
    <UIButton variant="ghost" color="neutral" role="menuitem" on:click="() => (action.value = 'renombrar')">Renombrar</UIButton>
    <UIButton variant="ghost" color="neutral" role="menuitem" on:click="() => (action.value = 'duplicar')">Duplicar</UIButton>
    <UIButton variant="ghost" color="neutral" role="menuitem" on:click="() => (action.value = 'archivar')">Archivar</UIButton>
  </UIPopover>
</template>`,
	popoverDialog: `<script lang="ts">
  const opened = signal(false)
</script>

<template>
  <UIPopover role="dialog" label="Filtrar proyectos" model="opened">
    <snippet name="trigger">Filtrar</snippet>
    <UICheckbox label="Publicados" model="published" />
    <UIButton on:click="() => (opened.value = false)">Aplicar filtros</UIButton>
  </UIPopover>
</template>`,
	popoverTooltip: `<UITooltip bind:offset="6">
  <snippet name="trigger">Estado: borrador</snippet>
  Sólo tu equipo puede verlo hasta que lo publiques.
</UITooltip>`,
	popoverAnchor: `<UIPopover role="menu">
  <snippet name="anchor" params="trigger">
    <button type="button" class="avatar" bind="trigger">
      <img src="/avatar.png" alt="Mi cuenta">
    </button>
  </snippet>
  <button role="menuitem">Perfil</button>
  <button role="menuitem">Cerrar sesión</button>
</UIPopover>`,
	popoverOwnTrigger: `<UIPopover role="dialog" label="Más información">
  <snippet name="anchor" params="trigger">
    <UIButton variant="outline" bind="trigger">Más información</UIButton>
  </snippet>
  <p>Con <code>bind="trigger"</code> el botón lleva el anclaje, <code>aria-expanded</code> y el foco de vuelta.</p>
</UIPopover>`,
	popoverLoading: `<!-- app/components/ProjectSummary.meeko carga sus datos con await useApi(...) -->
<UIPopover role="dialog" label="Resumen del proyecto" lazy bind:loadingDelay="150">
  <snippet name="trigger">Resumen</snippet>
  <snippet name="loading"><UISkeleton bind:lines="3" /></snippet>
  <snippet name="error" params="error, retry">
    <p>No se pudo cargar: {error.message}</p>
    <UIButton on:click="retry">Reintentar</UIButton>
  </snippet>
  <ProjectSummary bind:id="projectId" />
</UIPopover>`,
	popoverUi: `<!-- ui.base va al contenido y ui.trigger, al botón que pinta Meeko (triggerClass está obsoleta) -->
<UIPopover bind:ui="{ base: 'w-80', trigger: 'font-semibold' }">
  <snippet name="trigger">Filtrar</snippet>
  ...
</UIPopover>`,
}

export const popoverEnglishExamples = {
	popoverMenu: `<script lang="ts">
  const action = signal('')
</script>

<template>
  <UIPopover role="menu" placement="bottom-start" bind:offset="6">
    <snippet name="trigger">Project actions</snippet>
    <UIButton variant="ghost" color="neutral" role="menuitem" on:click="() => (action.value = 'rename')">Rename</UIButton>
    <UIButton variant="ghost" color="neutral" role="menuitem" on:click="() => (action.value = 'duplicate')">Duplicate</UIButton>
    <UIButton variant="ghost" color="neutral" role="menuitem" on:click="() => (action.value = 'archive')">Archive</UIButton>
  </UIPopover>
</template>`,
	popoverDialog: `<script lang="ts">
  const opened = signal(false)
</script>

<template>
  <UIPopover role="dialog" label="Filter projects" model="opened">
    <snippet name="trigger">Filter</snippet>
    <UICheckbox label="Published" model="published" />
    <UIButton on:click="() => (opened.value = false)">Apply filters</UIButton>
  </UIPopover>
</template>`,
	popoverTooltip: `<UITooltip bind:offset="6">
  <snippet name="trigger">Status: draft</snippet>
  Only your team can see it until you publish it.
</UITooltip>`,
	popoverAnchor: `<UIPopover role="menu">
  <snippet name="anchor" params="trigger">
    <button type="button" class="avatar" bind="trigger">
      <img src="/avatar.png" alt="My account">
    </button>
  </snippet>
  <button role="menuitem">Profile</button>
  <button role="menuitem">Sign out</button>
</UIPopover>`,
	popoverOwnTrigger: `<UIPopover role="dialog" label="More information">
  <snippet name="anchor" params="trigger">
    <UIButton variant="outline" bind="trigger">More information</UIButton>
  </snippet>
  <p>With <code>bind="trigger"</code> the button carries the anchor, <code>aria-expanded</code> and the focus return.</p>
</UIPopover>`,
	popoverLoading: `<!-- app/components/ProjectSummary.meeko loads its data with await useApi(...) -->
<UIPopover role="dialog" label="Project summary" lazy bind:loadingDelay="150">
  <snippet name="trigger">Summary</snippet>
  <snippet name="loading"><UISkeleton bind:lines="3" /></snippet>
  <snippet name="error" params="error, retry">
    <p>It could not be loaded: {error.message}</p>
    <UIButton on:click="retry">Retry</UIButton>
  </snippet>
  <ProjectSummary bind:id="projectId" />
</UIPopover>`,
	popoverUi: `<!-- ui.base goes to the content and ui.trigger to the button Meeko paints (triggerClass is deprecated) -->
<UIPopover bind:ui="{ base: 'w-80', trigger: 'font-semibold' }">
  <snippet name="trigger">Filter</snippet>
  ...
</UIPopover>`,
}
