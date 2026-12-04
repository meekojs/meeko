/** Ejemplos copiables de la página de button-group, en español. */
export const buttonGroupExamples = {
	pages: `<UIButtonGroup label="Paginación">
  <UIButton variant="outline" color="neutral" bind:disabled="page.value <= 1" on:click="() => page.value--">Anterior</UIButton>
  <UIButton variant="outline" color="neutral" bind:disabled="page.value >= 5" on:click="() => page.value++">Siguiente</UIButton>
</UIButtonGroup>`,
	split: `<!-- Un botón partido: la acción y un menú con las demás -->
<UIButtonGroup label="Publicar">
  <UIButton>Publicar</UIButton>
  <UIMenu variant="solid" color="primary" ariaLabel="Más opciones" bind:items="items" />
</UIButtonGroup>

<!-- Los tratamientos sin borde (solid, soft, ghost) piden una línea entre los hijos -->
<UIButtonGroup divided label="Publicar">
  <UIButton>Publicar</UIButton>
  <UIMenu variant="solid" color="primary" ariaLabel="Más opciones" bind:items="items" />
</UIButtonGroup>`,
	fields: `<UIButtonGroup class="w-full max-w-md">
  <UIInput type="search" name="q" model="query" aria-label="Buscar" placeholder="Buscar…" />
  <UIButton type="submit">Buscar</UIButton>
</UIButtonGroup>

<UIButtonGroup class="w-full max-w-md">
  <UIInput readonly model="command" aria-label="Comando" />
  <UICopyButton iconOnly variant="outline" bind:value="command.value" label="Copiar el comando" />
</UIButtonGroup>`,
	vertical: `<UIButtonGroup orientation="vertical" label="Posición">
  <UIButton variant="outline" color="neutral">Arriba</UIButton>
  <UIButton variant="outline" color="neutral">En medio</UIButton>
  <UIButton variant="outline" color="neutral">Abajo</UIButton>
</UIButtonGroup>`,
}

/** The copyable examples of the button-group page, in English. */
export const buttonGroupEnglishExamples = {
	pages: `<UIButtonGroup label="Pagination">
  <UIButton variant="outline" color="neutral" bind:disabled="page.value <= 1" on:click="() => page.value--">Previous</UIButton>
  <UIButton variant="outline" color="neutral" bind:disabled="page.value >= 5" on:click="() => page.value++">Next</UIButton>
</UIButtonGroup>`,
	split: `<!-- A split button: the action and a menu with the others -->
<UIButtonGroup label="Publish">
  <UIButton>Publish</UIButton>
  <UIMenu variant="solid" color="primary" ariaLabel="More options" bind:items="items" />
</UIButtonGroup>

<!-- Treatments without a border (solid, soft, ghost) need a line between the children -->
<UIButtonGroup divided label="Publish">
  <UIButton>Publish</UIButton>
  <UIMenu variant="solid" color="primary" ariaLabel="More options" bind:items="items" />
</UIButtonGroup>`,
	fields: `<UIButtonGroup class="w-full max-w-md">
  <UIInput type="search" name="q" model="query" aria-label="Search" placeholder="Search…" />
  <UIButton type="submit">Search</UIButton>
</UIButtonGroup>

<UIButtonGroup class="w-full max-w-md">
  <UIInput readonly model="command" aria-label="Command" />
  <UICopyButton iconOnly variant="outline" bind:value="command.value" label="Copy the command" />
</UIButtonGroup>`,
	vertical: `<UIButtonGroup orientation="vertical" label="Position">
  <UIButton variant="outline" color="neutral">Top</UIButton>
  <UIButton variant="outline" color="neutral">Middle</UIButton>
  <UIButton variant="outline" color="neutral">Bottom</UIButton>
</UIButtonGroup>`,
}
