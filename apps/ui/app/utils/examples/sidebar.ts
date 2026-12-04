/** Ejemplos copiables de la página de sidebar. */
export const sidebarExamples = {
	sidebar: `<script lang="ts">
  import type { UISidebarGroup } from '@meekojs/ui/runtime'

  const groups: UISidebarGroup[] = [
    { title: 'Espacio de trabajo', items: [
      { label: 'Inicio', to: '/', icon: 'M2.5 7.5 8 2.5l5.5 5M4 6.5v7h3v-4h2v4h3v-7' },
      { label: 'Proyectos', to: '/projects', match: 'prefix', badge: 12,
        action: { label: 'Nuevo proyecto', icon: 'M8 3v10M3 8h10', onSelect: createProject } },
    ] },
    { items: [{ label: 'Cerrar sesión', onSelect: signOut }] },
  ]
  const collapsed = signal(false)
</script>

<template>
  <UISidebar label="Principal" shortcut bind:groups="groups" model:collapsed="collapsed">
    <snippet name="header" params="collapsed"><strong if:when="!collapsed">Meeko</strong></snippet>
    <snippet name="footer" params="collapsed"><UIAvatar name="Ana Pérez" /></snippet>
  </UISidebar>
</template>`,
	layout: `<UILayoutDefault>
  <snippet name="header"><UIHeader bind:brand="brand" /></snippet>
  <snippet name="sidebar">
    <UISidebar persist shortcut bind:groups="groups" model:collapsed="collapsed" />
  </snippet>
  <MeekoOutlet />
</UILayoutDefault>`,
	persist: `<script server lang="ts">
  // La cookie que escribe \`persist\`: con ella el HTML ya llega plegado, sin el cambio al montar.
  const { request } = usePage()
  const stored = /(?:^|; )ui-sidebar=([^;]*)/.exec(request.headers.get('cookie') ?? '')?.[1]
  export const saved = { collapsed: stored === 'collapsed' }
</script>

<script lang="ts">
  const collapsed = signal(saved.collapsed)
</script>

<template>
  <UISidebar persist bind:groups="groups" model:collapsed="collapsed" />
</template>`,
}

/** Los mismos ejemplos, en inglés. */
export const sidebarEnglishExamples = {
	sidebar: `<script lang="ts">
  import type { UISidebarGroup } from '@meekojs/ui/runtime'

  const groups: UISidebarGroup[] = [
    { title: 'Workspace', items: [
      { label: 'Home', to: '/', icon: 'M2.5 7.5 8 2.5l5.5 5M4 6.5v7h3v-4h2v4h3v-7' },
      { label: 'Projects', to: '/projects', match: 'prefix', badge: 12,
        action: { label: 'New project', icon: 'M8 3v10M3 8h10', onSelect: createProject } },
    ] },
    { items: [{ label: 'Sign out', onSelect: signOut }] },
  ]
  const collapsed = signal(false)
</script>

<template>
  <UISidebar label="Main" shortcut bind:groups="groups" model:collapsed="collapsed">
    <snippet name="header" params="collapsed"><strong if:when="!collapsed">Meeko</strong></snippet>
    <snippet name="footer" params="collapsed"><UIAvatar name="Ana Pérez" /></snippet>
  </UISidebar>
</template>`,
	layout: `<UILayoutDefault>
  <snippet name="header"><UIHeader bind:brand="brand" /></snippet>
  <snippet name="sidebar">
    <UISidebar persist shortcut bind:groups="groups" model:collapsed="collapsed" />
  </snippet>
  <MeekoOutlet />
</UILayoutDefault>`,
	persist: `<script server lang="ts">
  // The cookie that \`persist\` writes: with it the HTML already arrives folded, without the change on mount.
  const { request } = usePage()
  const stored = /(?:^|; )ui-sidebar=([^;]*)/.exec(request.headers.get('cookie') ?? '')?.[1]
  export const saved = { collapsed: stored === 'collapsed' }
</script>

<script lang="ts">
  const collapsed = signal(saved.collapsed)
</script>

<template>
  <UISidebar persist bind:groups="groups" model:collapsed="collapsed" />
</template>`,
}
