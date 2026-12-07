/** Ejemplos copiables de la página de code, en español. */
export const codeExamples = {
	code: `<p>Edita <UICode>meeko.config.ts</UICode> y reinicia el servidor.</p>`,
	variants: `<UICode>soft</UICode>
<UICode variant="outline">outline</UICode>
<UICode variant="plain">plain</UICode>

<!-- Con un tono del catálogo -->
<UICode color="neutral">neutral</UICode>
<UICode color="primary" variant="outline">GET /api/orders</UICode>
<UICode color="danger">ECONNREFUSED</UICode>`,
	sizes: `<!-- inherit (por defecto) sigue al texto que lo rodea -->
<h3>Configura <UICode>ui.tokens</UICode></h3>

<!-- Un paso fijo de la escala -->
<UICode size="xs">xs</UICode>
<UICode size="sm">sm</UICode>
<UICode size="md">md</UICode>`,
	defaults: `// meeko.config.ts: todo el código en línea neutro y con borde
export default defineMeekoConfig({
  modules: ['@meekojs/ui'],
  ui: { defaults: { code: { color: 'neutral', variant: 'outline' } } },
})`,
}

/** The copyable examples of the code page, in English. */
export const codeEnglishExamples = {
	code: `<p>Edit <UICode>meeko.config.ts</UICode> and restart the server.</p>`,
	variants: `<UICode>soft</UICode>
<UICode variant="outline">outline</UICode>
<UICode variant="plain">plain</UICode>

<!-- With a tone of the catalog -->
<UICode color="neutral">neutral</UICode>
<UICode color="primary" variant="outline">GET /api/orders</UICode>
<UICode color="danger">ECONNREFUSED</UICode>`,
	sizes: `<!-- inherit (the default) follows the text around it -->
<h3>Set <UICode>ui.tokens</UICode></h3>

<!-- A fixed step of the scale -->
<UICode size="xs">xs</UICode>
<UICode size="sm">sm</UICode>
<UICode size="md">md</UICode>`,
	defaults: `// meeko.config.ts: all the inline code neutral and with a border
export default defineMeekoConfig({
  modules: ['@meekojs/ui'],
  ui: { defaults: { code: { color: 'neutral', variant: 'outline' } } },
})`,
}
