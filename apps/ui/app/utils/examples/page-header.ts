export const pageHeaderExamples = {
	pageHeader: `<UIPageHeader title="Instalación" description="Añade el paquete a tu aplicación.">
  <snippet name="breadcrumb">
    <UIBreadcrumb bind:items="[{ label: 'Inicio', href: '/' }, { label: 'Guías' }]" />
  </snippet>
  <snippet name="actions"><UIButton>Editar en GitHub</UIButton></snippet>
</UIPageHeader>`,
	pageHeaderTitle: `<UIPageHeader description="Una portada con el título traducido y marcado.">
  <snippet name="title">Meeko <em>UI</em></snippet>
</UIPageHeader>`,
}

export const pageHeaderEnglishExamples = {
	pageHeader: `<UIPageHeader title="Installation" description="Add the package to your application.">
  <snippet name="breadcrumb">
    <UIBreadcrumb bind:items="[{ label: 'Home', href: '/' }, { label: 'Guides' }]" />
  </snippet>
  <snippet name="actions"><UIButton>Edit on GitHub</UIButton></snippet>
</UIPageHeader>`,
	pageHeaderTitle: `<UIPageHeader description="A cover with a translated, marked-up title.">
  <snippet name="title">Meeko <em>UI</em></snippet>
</UIPageHeader>`,
}
