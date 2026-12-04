/** Ejemplos copiables de `UIBreadcrumb`. */
export const breadcrumbExamples = {
	basic: `<UIBreadcrumb label="Migas" bind:items="[
  { label: 'Inicio', href: '/' },
  { label: 'Guías', href: '/guides' },
  { label: 'Tablas' },
]" />`,
	routes: `<UIBreadcrumb bind:items="[
  { label: 'Referencia', to: '/docs/reference' },
  { label: 'useSignal' },
]" />`,
	current: `<!-- Por defecto, el último paso es la página actual; current lo cambia -->
<UIBreadcrumb bind:items="[
  { label: 'Inicio', href: '/' },
  { label: 'Pedidos', href: '/orders', current: true },
  { label: 'Editar' },
]" />`,
}

/** Ejemplos copiables de `UIBreadcrumb`, en inglés. */
export const breadcrumbEnglishExamples = {
	basic: `<UIBreadcrumb label="Breadcrumb" bind:items="[
  { label: 'Home', href: '/' },
  { label: 'Guides', href: '/guides' },
  { label: 'Tables' },
]" />`,
	routes: `<UIBreadcrumb bind:items="[
  { label: 'Reference', to: '/docs/reference' },
  { label: 'useSignal' },
]" />`,
	current: `<!-- By default, the last step is the current page; current changes it -->
<UIBreadcrumb bind:items="[
  { label: 'Home', href: '/' },
  { label: 'Orders', href: '/orders', current: true },
  { label: 'Edit' },
]" />`,
}
