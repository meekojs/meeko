/** Ejemplos copiables de la página de prose. */
export const proseExamples = {
	prose: `<!-- HTML de confianza, como el de un Markdown ya renderizado -->
<UIProse as="article" bind:html="doc.html" />

<!-- Marcado propio -->
<UIProse as="section">
  <h2>Instalación</h2>
  <p>Añade el paquete con <code>pnpm add @meekojs/ui</code>.</p>
</UIProse>

<!-- En cualquier otro elemento, con la clase pública -->
<div class="meeko-ui-prose">...</div>`,
}

/** Los mismos ejemplos, en inglés. */
export const proseEnglishExamples = {
	prose: `<!-- Trusted HTML, such as that of already rendered Markdown -->
<UIProse as="article" bind:html="doc.html" />

<!-- Your own markup -->
<UIProse as="section">
  <h2>Installation</h2>
  <p>Add the package with <code>pnpm add @meekojs/ui</code>.</p>
</UIProse>

<!-- On any other element, with the public class -->
<div class="meeko-ui-prose">...</div>`,
}
