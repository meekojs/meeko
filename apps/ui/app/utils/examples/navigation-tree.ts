/** Ejemplos copiables de `UINavigationTree`. */
export const navigationTreeExamples = {
	basic: `<UINavigationTree label="Guía" current="/install" bind:groups="[
  { title: 'Primeros pasos', items: [
    { label: 'Instalación', href: '/install' },
    { label: 'UIButton', href: '/buttons', code: true, featured: true },
  ] },
]" />`,
	current: `<!-- Con to, la ruta activa decide aria-current; con href, la prop current -->
<UINavigationTree
  bind:current="route.path.value"
  bind:groups="[
    { title: 'Guía', items: [
      { label: 'Componentes', to: '/components', match: 'prefix' },
      { label: 'Inicio', href: '/start', aliases: ['/', '/inicio'] },
    ] },
  ]" />`,
	groups: `<UINavigationTree label="Guía" bind:groups="[
  { items: [{ label: 'Resumen', href: '/' }] },
  { title: 'Referencia', open: false, items: [{ label: 'useSignal', href: '/use-signal', code: true }] },
]" />`,
	snippets: `<UINavigationTree label="Guía" bind:groups="groups" current="/install">
  <snippet name="item" params="item, current">{item.label}</snippet>
  <snippet name="icon" params="entry"><UIIcon name="book" /></snippet>
  <snippet name="empty">No hay páginas todavía.</snippet>
</UINavigationTree>`,
}

/** Ejemplos copiables de `UINavigationTree`, en inglés. */
export const navigationTreeEnglishExamples = {
	basic: `<UINavigationTree label="Guide" current="/install" bind:groups="[
  { title: 'Getting started', items: [
    { label: 'Installation', href: '/install' },
    { label: 'UIButton', href: '/buttons', code: true, featured: true },
  ] },
]" />`,
	current: `<!-- With to, the active route decides aria-current; with href, the current prop does -->
<UINavigationTree
  bind:current="route.path.value"
  bind:groups="[
    { title: 'Guide', items: [
      { label: 'Components', to: '/components', match: 'prefix' },
      { label: 'Start', href: '/start', aliases: ['/', '/home'] },
    ] },
  ]" />`,
	groups: `<UINavigationTree label="Guide" bind:groups="[
  { items: [{ label: 'Overview', href: '/' }] },
  { title: 'Reference', open: false, items: [{ label: 'useSignal', href: '/use-signal', code: true }] },
]" />`,
	snippets: `<UINavigationTree label="Guide" bind:groups="groups" current="/install">
  <snippet name="item" params="item, current">{item.label}</snippet>
  <snippet name="icon" params="entry"><UIIcon name="book" /></snippet>
  <snippet name="empty">There are no pages yet.</snippet>
</UINavigationTree>`,
}
