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
	identity: `<UISidebar
  bind:groups="groups"
  bind:brand="{ name: 'Meeko', to: '/', image: { src: '/logo.svg', width: 24, height: 24 } }"
  bind:accounts="{
    current: account.value,
    items: [{ value: 'acme', label: 'Acme' }, { value: 'globex', label: 'Globex' }],
    onSelect: (next) => switchAccount(next.value),
  }"
  bind:user="{
    name: 'Ana Pérez',
    description: 'ana@example.com',
    menu: [{ label: 'Ajustes', to: '/settings' }, { separator: true }, { label: 'Cerrar sesión', onSelect: signOut }],
  }"
/>`,
	submenus: `<script lang="ts">
  import type { UISidebarGroup } from '@meekojs/ui/runtime'

  const groups: UISidebarGroup[] = [
    { items: [
      { label: 'Inicio', to: '/', icon: icons.home },
      // Un ítem sin destino con children es un submenú: se abre solo si contiene la página actual.
      { label: 'Facturación', icon: icons.card, children: [
        { label: 'Facturas', to: '/billing/invoices', match: 'prefix' },
        { label: 'Métodos de pago', to: '/billing/methods' },
      ] },
      { label: 'Ajustes', open: true, children: [
        { label: 'Perfil', to: '/settings/profile' },
        { label: 'Cerrar sesión', onSelect: signOut },
      ] },
    ] },
  ]
</script>

<template>
  <UISidebar bind:groups="groups" model:collapsed="collapsed" />
</template>`,
	icons: `<script lang="ts">
  import type { IconName } from '@meekojs/icon'
  import type { UISidebarGroup, UISidebarItem } from '@meekojs/ui/runtime'

  // Con el snippet icon, icon es el nombre de un icono: añade cada uno a icon.include de meeko.config.ts.
  const groups: UISidebarGroup[] = [
    { items: [
      { label: 'Bandeja', to: '/inbox', icon: 'lucide:inbox' },
      { label: 'Equipo', to: '/team', icon: 'lucide:users', match: 'prefix' },
    ] },
  ]
  const iconName = (item: UISidebarItem) => item.icon as IconName
</script>

<template>
  <UISidebar bind:groups="groups">
    <snippet name="icon" params="item"><UIIcon bind:name="iconName(item)" /></snippet>
  </UISidebar>
</template>`,
	bar: `<script lang="ts">
  const menuOpen = signal(false)
</script>

<template>
  <div class="flex h-dvh">
    <UISidebar id="panel" bind:bar="false" model:open="menuOpen" bind:groups="groups" />
    <div class="flex min-w-0 flex-1 flex-col">
      <header class="flex items-center gap-2">
        <!-- Sólo en una pantalla estrecha: abre el panel de la barra -->
        <UIIconButton label="Abrir menú" class="sidebar:hidden" on:click="() => (menuOpen.value = true)">
          <UIIcon name="lucide:menu" />
        </UIIconButton>
      </header>
      <main class="min-h-0 flex-1 overflow-y-auto"><MeekoOutlet /></main>
    </div>
  </div>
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
	identity: `<UISidebar
  bind:groups="groups"
  bind:brand="{ name: 'Meeko', to: '/', image: { src: '/logo.svg', width: 24, height: 24 } }"
  bind:accounts="{
    current: account.value,
    items: [{ value: 'acme', label: 'Acme' }, { value: 'globex', label: 'Globex' }],
    onSelect: (next) => switchAccount(next.value),
  }"
  bind:user="{
    name: 'Ana Pérez',
    description: 'ana@example.com',
    menu: [{ label: 'Settings', to: '/settings' }, { separator: true }, { label: 'Sign out', onSelect: signOut }],
  }"
/>`,
	submenus: `<script lang="ts">
  import type { UISidebarGroup } from '@meekojs/ui/runtime'

  const groups: UISidebarGroup[] = [
    { items: [
      { label: 'Home', to: '/', icon: icons.home },
      // An item without a destination with children is a submenu: it opens by itself if it holds the current page.
      { label: 'Billing', icon: icons.card, children: [
        { label: 'Invoices', to: '/billing/invoices', match: 'prefix' },
        { label: 'Payment methods', to: '/billing/methods' },
      ] },
      { label: 'Settings', open: true, children: [
        { label: 'Profile', to: '/settings/profile' },
        { label: 'Sign out', onSelect: signOut },
      ] },
    ] },
  ]
</script>

<template>
  <UISidebar bind:groups="groups" model:collapsed="collapsed" />
</template>`,
	icons: `<script lang="ts">
  import type { IconName } from '@meekojs/icon'
  import type { UISidebarGroup, UISidebarItem } from '@meekojs/ui/runtime'

  // With the icon snippet, icon is the name of an icon: add each one to icon.include of meeko.config.ts.
  const groups: UISidebarGroup[] = [
    { items: [
      { label: 'Inbox', to: '/inbox', icon: 'lucide:inbox' },
      { label: 'Team', to: '/team', icon: 'lucide:users', match: 'prefix' },
    ] },
  ]
  const iconName = (item: UISidebarItem) => item.icon as IconName
</script>

<template>
  <UISidebar bind:groups="groups">
    <snippet name="icon" params="item"><UIIcon bind:name="iconName(item)" /></snippet>
  </UISidebar>
</template>`,
	bar: `<script lang="ts">
  const menuOpen = signal(false)
</script>

<template>
  <div class="flex h-dvh">
    <UISidebar id="panel" bind:bar="false" model:open="menuOpen" bind:groups="groups" />
    <div class="flex min-w-0 flex-1 flex-col">
      <header class="flex items-center gap-2">
        <!-- Only on a narrow screen: opens the panel of the bar -->
        <UIIconButton label="Open menu" class="sidebar:hidden" on:click="() => (menuOpen.value = true)">
          <UIIcon name="lucide:menu" />
        </UIIconButton>
      </header>
      <main class="min-h-0 flex-1 overflow-y-auto"><MeekoOutlet /></main>
    </div>
  </div>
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
