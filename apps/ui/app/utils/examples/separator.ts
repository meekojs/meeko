/** Ejemplos copiables de la página de separator, en español. */
export const separatorExamples = {
	separator: `<p>Un párrafo antes del separador.</p>
<UISeparator />
<p>Otro párrafo después.</p>

<!-- Expuesto a los lectores de pantalla, con su orientación -->
<UISeparator bind:decorative="false" />`,
	label: `<!-- Con la prop label -->
<UISeparator label="o continúa con" />

<!-- Con el snippet por defecto, para contenido propio -->
<UISeparator>
  <snippet name="default"><UIBadge>Novedades</UIBadge></snippet>
</UISeparator>`,
	vertical: `<div class="flex h-6 items-center gap-3">
  <UILink href="/docs">Documentación</UILink>
  <UISeparator orientation="vertical" />
  <UILink href="/source">Código</UILink>
  <UISeparator orientation="vertical" />
  <UILink href="/blog">Blog</UILink>
</div>`,
}

/** The copyable examples of the separator page, in English. */
export const separatorEnglishExamples = {
	separator: `<p>A paragraph before the separator.</p>
<UISeparator />
<p>Another paragraph after it.</p>

<!-- Exposed to screen readers, with its orientation -->
<UISeparator bind:decorative="false" />`,
	label: `<!-- With the label prop -->
<UISeparator label="or continue with" />

<!-- With the default snippet, for your own content -->
<UISeparator>
  <snippet name="default"><UIBadge>What's new</UIBadge></snippet>
</UISeparator>`,
	vertical: `<div class="flex h-6 items-center gap-3">
  <UILink href="/docs">Documentation</UILink>
  <UISeparator orientation="vertical" />
  <UILink href="/source">Source</UILink>
  <UISeparator orientation="vertical" />
  <UILink href="/blog">Blog</UILink>
</div>`,
}
