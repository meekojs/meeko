/** Ejemplos copiables de la página de text-link, en español. */
export const textLinkExamples = {
	textLink: `<!-- Dentro de un párrafo: el enlace de UIProse -->
<p>Empieza por la <UITextLink to="/installation">guía de instalación</UITextLink> y vuelve aquí.</p>

<!-- Suelto, con el texto del contexto -->
<UITextLink to="/theming" color="default" weight="medium">Personalización</UITextLink>`,
	appearance: `<UITextLink href="#appearance">auto</UITextLink>
<UITextLink href="#appearance" color="default">default</UITextLink>
<UITextLink href="#appearance" color="muted" underline="hover">muted</UITextLink>
<UITextLink href="#appearance" color="danger">danger</UITextLink>

<!-- inherit toma el color del texto que lo rodea -->
<p class="text-ui-muted">Lee la <UITextLink href="#appearance" color="inherit">política</UITextLink> antes.</p>`,
	icons: `<UITextLink to="/components/link">
  <snippet name="default">Ver UILink</snippet>
  <snippet name="end"><UIIcon name="lucide:chevron-right" /></snippet>
</UITextLink>

<UITextLink to="/components" color="muted" underline="hover">
  <snippet name="start"><UIIcon name="lucide:arrow-left" /></snippet>
  <snippet name="default">Todos los componentes</snippet>
</UITextLink>`,
	external: `<!-- Una URL absoluta se abre en una pestaña nueva, con su icono y su aviso -->
<UITextLink href="https://github.com/meekojs/meeko">GitHub</UITextLink>

<!-- Un dominio propio, en la misma pestaña -->
<UITextLink href="https://meekojs.com" bind:external="false">meekojs.com</UITextLink>`,
	defaults: `// meeko.config.ts: los enlaces de texto se subrayan sólo bajo el puntero
export default defineMeekoConfig({
  modules: ['@meekojs/ui'],
  ui: { defaults: { textLink: { underline: 'hover' } } },
})`,
}

/** The copyable examples of the text-link page, in English. */
export const textLinkEnglishExamples = {
	textLink: `<!-- Inside a paragraph: the link of UIProse -->
<p>Start with the <UITextLink to="/installation">installation guide</UITextLink> and come back here.</p>

<!-- On its own, with the text of the context -->
<UITextLink to="/theming" color="default" weight="medium">Customization</UITextLink>`,
	appearance: `<UITextLink href="#appearance">auto</UITextLink>
<UITextLink href="#appearance" color="default">default</UITextLink>
<UITextLink href="#appearance" color="muted" underline="hover">muted</UITextLink>
<UITextLink href="#appearance" color="danger">danger</UITextLink>

<!-- inherit takes the color of the text around it -->
<p class="text-ui-muted">Read the <UITextLink href="#appearance" color="inherit">policy</UITextLink> first.</p>`,
	icons: `<UITextLink to="/components/link">
  <snippet name="default">See UILink</snippet>
  <snippet name="end"><UIIcon name="lucide:chevron-right" /></snippet>
</UITextLink>

<UITextLink to="/components" color="muted" underline="hover">
  <snippet name="start"><UIIcon name="lucide:arrow-left" /></snippet>
  <snippet name="default">All components</snippet>
</UITextLink>`,
	external: `<!-- An absolute URL opens in a new tab, with its icon and its notice -->
<UITextLink href="https://github.com/meekojs/meeko">GitHub</UITextLink>

<!-- A domain of your own, in the same tab -->
<UITextLink href="https://meekojs.com" bind:external="false">meekojs.com</UITextLink>`,
	defaults: `// meeko.config.ts: text links are underlined only under the pointer
export default defineMeekoConfig({
  modules: ['@meekojs/ui'],
  ui: { defaults: { textLink: { underline: 'hover' } } },
})`,
}
