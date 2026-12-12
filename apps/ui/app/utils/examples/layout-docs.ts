export const layoutDocsExamples = {
	layoutDocs: `<UILayoutDocs>
  <snippet name="header">
    <UIHeader bind:brand="brand" bind:items="items">
      <snippet name="actions"><UIThemeToggle /></snippet>
    </UIHeader>
  </snippet>
  <snippet name="bar">
    <UIDrawer title="Contenidos" triggerLabel="Contenidos">
      <UINavigationTree bind:groups="groups" />
    </UIDrawer>
  </snippet>
  <snippet name="sidebar"><UINavigationTree bind:groups="groups" /></snippet>
  <snippet name="aside"><UITableOfContents bind:entries="toc" /></snippet>
  <UIPage>
    <UIPageHeader title="Instalación" description="Añade el paquete a tu aplicación." />
    <UIProse as="article" bind:html="doc.html" />
    <UIPageNavigation bind:next="{ label: 'Rutas', to: '/routes' }" />
  </UIPage>
  <snippet name="footer"><UIFooter bind:brand="brand" /></snippet>
</UILayoutDocs>`,
}

export const layoutDocsEnglishExamples = {
	layoutDocs: `<UILayoutDocs>
  <snippet name="header">
    <UIHeader bind:brand="brand" bind:items="items">
      <snippet name="actions"><UIThemeToggle /></snippet>
    </UIHeader>
  </snippet>
  <snippet name="bar">
    <UIDrawer title="Contents" triggerLabel="Contents">
      <UINavigationTree bind:groups="groups" />
    </UIDrawer>
  </snippet>
  <snippet name="sidebar"><UINavigationTree bind:groups="groups" /></snippet>
  <snippet name="aside"><UITableOfContents bind:entries="toc" /></snippet>
  <UIPage>
    <UIPageHeader title="Installation" description="Add the package to your application." />
    <UIProse as="article" bind:html="doc.html" />
    <UIPageNavigation bind:next="{ label: 'Routes', to: '/routes' }" />
  </UIPage>
  <snippet name="footer"><UIFooter bind:brand="brand" /></snippet>
</UILayoutDocs>`,
}
