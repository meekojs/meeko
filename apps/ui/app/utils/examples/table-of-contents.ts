/** Ejemplos copiables de `UITableOfContents`. */
export const tableOfContentsExamples = {
	basic: `<UITableOfContents label="En esta página" bind:entries="[
  { id: 'usage', text: 'Uso', level: 2 },
  { id: 'props', text: 'Propiedades', level: 3 },
  { id: 'api', text: 'API', level: 2 },
]" />`,
	collapsible: `<UITableOfContents layout="collapsible"
  bind:entries="[{ id: 'usage', text: 'Uso', level: 2 }, { id: 'api', text: 'API', level: 2 }]" />`,
	active: `<!-- La aplicación decide la entrada activa y se desactiva el seguimiento del scroll -->
<UITableOfContents bind:entries="toc" bind:active="current.value" />`,
}

/** Ejemplos copiables de `UITableOfContents`, en inglés. */
export const tableOfContentsEnglishExamples = {
	basic: `<UITableOfContents label="On this page" bind:entries="[
  { id: 'usage', text: 'Usage', level: 2 },
  { id: 'props', text: 'Props', level: 3 },
  { id: 'api', text: 'API', level: 2 },
]" />`,
	collapsible: `<UITableOfContents layout="collapsible"
  bind:entries="[{ id: 'usage', text: 'Usage', level: 2 }, { id: 'api', text: 'API', level: 2 }]" />`,
	active: `<!-- The application decides the active entry and scroll tracking is turned off -->
<UITableOfContents bind:entries="toc" bind:active="current.value" />`,
}
