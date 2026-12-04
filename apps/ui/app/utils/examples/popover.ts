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
}
