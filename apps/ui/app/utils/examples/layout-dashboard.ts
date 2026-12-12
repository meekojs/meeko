export const layoutDashboardExamples = {
	usage: `<!-- app/layouts/default.meeko -->
<UILayoutDashboard sidebarId="menu">
  <snippet name="sidebar">
    <UISidebar id="menu" bind:bar="false" bind:groups="groups" persist shortcut />
  </snippet>
  <snippet name="header">
    <strong>Panel</strong>
    <UIButton class="ms-auto" size="sm">Nuevo</UIButton>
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
}

export const layoutDashboardEnglishExamples = {
	usage: `<!-- app/layouts/default.meeko -->
<UILayoutDashboard sidebarId="menu">
  <snippet name="sidebar">
    <UISidebar id="menu" bind:bar="false" bind:groups="groups" persist shortcut />
  </snippet>
  <snippet name="header">
    <strong>Dashboard</strong>
    <UIButton class="ms-auto" size="sm">New</UIButton>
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
}
