export const footerExamples = {
	footer: `<UIFooter
  bind:brand="{ name: 'Meeko', href: '/' }"
  description="Componentes tipados."
  bind:groups="[
    { title: 'Producto', items: [{ label: 'Guía', href: '/guide' }] },
    { title: 'Comunidad', items: [{ label: 'GitHub', href: 'https://github.com/meekojs/meeko' }] },
  ]"
/>`,
	footerSnippets: `<UIFooter bind:groups="groups">
  <snippet name="brand"><img src="/logo.svg" alt="Meeko" width="96" height="24"></snippet>
  <snippet name="about"><p>Componentes tipados para Meeko.</p></snippet>
  <snippet name="actions"><UIThemeToggle /></snippet>
  <snippet name="legal"><small>© 2026 Meeko</small></snippet>
</UIFooter>`,
}

export const footerEnglishExamples = {
	footer: `<UIFooter
  bind:brand="{ name: 'Meeko', href: '/' }"
  description="Typed components."
  bind:groups="[
    { title: 'Product', items: [{ label: 'Guide', href: '/guide' }] },
    { title: 'Community', items: [{ label: 'GitHub', href: 'https://github.com/meekojs/meeko' }] },
  ]"
/>`,
	footerSnippets: `<UIFooter bind:groups="groups">
  <snippet name="brand"><img src="/logo.svg" alt="Meeko" width="96" height="24"></snippet>
  <snippet name="about"><p>Typed components for Meeko.</p></snippet>
  <snippet name="actions"><UIThemeToggle /></snippet>
  <snippet name="legal"><small>© 2026 Meeko</small></snippet>
</UIFooter>`,
}
