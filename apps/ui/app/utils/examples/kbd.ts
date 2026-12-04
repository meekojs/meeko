/** Ejemplos copiables de la página de kbd, en español. */
export const kbdExamples = {
	kbd: `<!-- Una tecla, con el snippet por defecto -->
<p>
  Pulsa <UIKbd><snippet name="default">Esc</snippet></UIKbd> para cerrar el diálogo.
</p>

<!-- Una combinación, con keys -->
<p>Abre la búsqueda con <UIKbd bind:keys="['Ctrl', 'K']" /> desde cualquier página.</p>`,
	combination: `<UIKbd bind:keys="['⌘', 'K']" />
<UIKbd bind:keys="['Ctrl', 'Shift', 'P']" />

<!-- Otro texto entre las teclas -->
<UIKbd bind:keys="['g', 'i']" separator="luego" />`,
	context: `<UIButton variant="outline" color="neutral">
  Buscar <UIKbd size="sm" bind:keys="['⌘', 'K']" />
</UIButton>

<UITooltip>
  <snippet name="trigger">Guardar</snippet>
  Guarda los cambios <UIKbd size="sm" bind:keys="['Ctrl', 'S']" />
</UITooltip>`,
}

/** The copyable examples of the kbd page, in English. */
export const kbdEnglishExamples = {
	kbd: `<!-- A key, with the default snippet -->
<p>
  Press <UIKbd><snippet name="default">Esc</snippet></UIKbd> to close the dialog.
</p>

<!-- A combination, with keys -->
<p>Open the search with <UIKbd bind:keys="['Ctrl', 'K']" /> from any page.</p>`,
	combination: `<UIKbd bind:keys="['⌘', 'K']" />
<UIKbd bind:keys="['Ctrl', 'Shift', 'P']" />

<!-- Another text between the keys -->
<UIKbd bind:keys="['g', 'i']" separator="then" />`,
	context: `<UIButton variant="outline" color="neutral">
  Search <UIKbd size="sm" bind:keys="['⌘', 'K']" />
</UIButton>

<UITooltip>
  <snippet name="trigger">Save</snippet>
  Saves the changes <UIKbd size="sm" bind:keys="['Ctrl', 'S']" />
</UITooltip>`,
}
