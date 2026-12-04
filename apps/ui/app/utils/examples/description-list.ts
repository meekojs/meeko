/** Ejemplos copiables de la página de description-list. */
export const descriptionListExamples = {
	descriptionList: `<UIDescriptionList bind:columns="3" bind:items="[
  { label: 'Estado', value: 'Publicado', detail: 'Hoy' },
  { label: 'Autor', value: 'Equipo Meeko' },
  { label: 'Idiomas', value: 2, detail: 'es, en' },
  { label: 'Commit', value: '91d497a', code: true, title: '91d497a7' },
]" />`,
}

/** Los mismos ejemplos, en inglés. */
export const descriptionListEnglishExamples = {
	descriptionList: `<UIDescriptionList bind:columns="3" bind:items="[
  { label: 'Status', value: 'Published', detail: 'Today' },
  { label: 'Author', value: 'Meeko team' },
  { label: 'Languages', value: 2, detail: 'es, en' },
  { label: 'Commit', value: '91d497a', code: true, title: '91d497a7' },
]" />`,
}
