export const layoutDashboardExamples = {
	usage: `<!-- app/layouts/default.meeko -->
<script lang="ts">
  import type { UISidebarProps } from '@meekojs/ui/runtime'

  const auth = useAuth()
  const sidebar = computed<UISidebarProps>(() => ({
    persist: true,
    shortcut: true,
    brand: { name: 'Acme', to: '/', image: { src: '/logo.svg', width: 24, height: 24 } },
    groups: [{ items: [{ label: 'Inicio', to: '/' }, { label: 'Proyectos', to: '/projects', match: 'prefix' }] }],
    user: {
      name: auth.user.value?.name ?? '',
      menu: [{ label: 'Ajustes', to: '/settings' }, { separator: true }, { label: 'Cerrar sesión', onSelect: () => void auth.logout() }],
    },
  }))
</script>

<template>
  <UILayoutDashboard bind:sidebar="sidebar.value">
    <snippet name="header">
      <strong>Panel</strong>
      <UIButton class="ms-auto" size="sm">Nuevo</UIButton>
    </snippet>
    <MeekoOutlet />
  </UILayoutDashboard>
</template>`,
	accounts: `const accounts = computed<UISidebarAccounts>(() => ({
  current: session.account.value,
  items: [
    { value: 'acme', label: 'Acme', description: 'Plan Pro' },
    { value: 'globex', label: 'Globex' },
  ],
  // Mientras dura la promesa, la fila enseña que está cambiando.
  onSelect: (account) => switchAccount(account.value),
  actions: [{ label: 'Crear cuenta', to: '/accounts/new' }],
}))`,
	custom: `<UILayoutDashboard sidebarId="menu">
  <snippet name="sidebar">
    <UISidebar id="menu" bind:bar="false" bind:groups="groups">
      <snippet name="header" params="collapsed">…</snippet>
    </UISidebar>
  </snippet>
  <MeekoOutlet />
</UILayoutDashboard>`,
	scroll: `<!-- Se desplaza el documento (por defecto): la barra superior queda fija con sticky. -->
<UILayoutDashboard>…</UILayoutDashboard>

<!-- Sólo se desplaza el contenido: para tablas o un chat que llenan la altura. -->
<UILayoutDashboard scroll="main">…</UILayoutDashboard>`,
	width: `<!-- Contenido de ancho limitado, con el margen de UIContainer. -->
<UILayoutDashboard width="xl" gutter="lg">…</UILayoutDashboard>

<!-- Una tabla a sangre, a toda la altura de la ventana. -->
<UILayoutDashboard scroll="main" flush>
  <UIPage fill>
    <UIDataTable … />
  </UIPage>
</UILayoutDashboard>`,
	align: `<UILayoutDashboard width="lg" align="start">
  <UIPage>…</UIPage>
</UILayoutDashboard>

// meeko.config.ts
ui: { defaults: { layoutDashboard: { align: 'start' } } }`,
}

export const layoutDashboardEnglishExamples = {
	usage: `<!-- app/layouts/default.meeko -->
<script lang="ts">
  import type { UISidebarProps } from '@meekojs/ui/runtime'

  const auth = useAuth()
  const sidebar = computed<UISidebarProps>(() => ({
    persist: true,
    shortcut: true,
    brand: { name: 'Acme', to: '/', image: { src: '/logo.svg', width: 24, height: 24 } },
    groups: [{ items: [{ label: 'Home', to: '/' }, { label: 'Projects', to: '/projects', match: 'prefix' }] }],
    user: {
      name: auth.user.value?.name ?? '',
      menu: [{ label: 'Settings', to: '/settings' }, { separator: true }, { label: 'Sign out', onSelect: () => void auth.logout() }],
    },
  }))
</script>

<template>
  <UILayoutDashboard bind:sidebar="sidebar.value">
    <snippet name="header">
      <strong>Dashboard</strong>
      <UIButton class="ms-auto" size="sm">New</UIButton>
    </snippet>
    <MeekoOutlet />
  </UILayoutDashboard>
</template>`,
	accounts: `const accounts = computed<UISidebarAccounts>(() => ({
  current: session.account.value,
  items: [
    { value: 'acme', label: 'Acme', description: 'Pro plan' },
    { value: 'globex', label: 'Globex' },
  ],
  // While the promise lasts, the row shows that it is changing.
  onSelect: (account) => switchAccount(account.value),
  actions: [{ label: 'Create account', to: '/accounts/new' }],
}))`,
	custom: `<UILayoutDashboard sidebarId="menu">
  <snippet name="sidebar">
    <UISidebar id="menu" bind:bar="false" bind:groups="groups">
      <snippet name="header" params="collapsed">…</snippet>
    </UISidebar>
  </snippet>
  <MeekoOutlet />
</UILayoutDashboard>`,
	scroll: `<!-- The document scrolls (the default): the top bar sticks with sticky. -->
<UILayoutDashboard>…</UILayoutDashboard>

<!-- Only the content scrolls: for tables or a chat that fill the height. -->
<UILayoutDashboard scroll="main">…</UILayoutDashboard>`,
	width: `<!-- Content of limited width, with the margin of UIContainer. -->
<UILayoutDashboard width="xl" gutter="lg">…</UILayoutDashboard>

<!-- A table at the edges, at the full height of the window. -->
<UILayoutDashboard scroll="main" flush>
  <UIPage fill>
    <UIDataTable … />
  </UIPage>
</UILayoutDashboard>`,
	align: `<UILayoutDashboard width="lg" align="start">
  <UIPage>…</UIPage>
</UILayoutDashboard>

// meeko.config.ts
ui: { defaults: { layoutDashboard: { align: 'start' } } }`,
}
