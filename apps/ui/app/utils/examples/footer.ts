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
	footerColumns: `<UIFooter
  bind:groups="[
    { title: 'Conversemos', description: 'Cuéntanos tu proyecto.', items: [{ label: 'Contacto', to: '/contacto', icon: 'arrow-up-right', strong: true }] },
    { title: 'Producto', items: [{ label: 'GitHub', href: 'https://github.com/meekojs/meeko', target: '_blank', icon: 'external-link' }] },
  ]"
  bind:ui="{ legalText: 'flex flex-1 flex-wrap justify-between gap-x-5' }"
>
  <snippet name="icon" params="item"><UIIcon bind:name="'lucide:' + item.icon" /></snippet>
  <snippet name="legal"><span>© 2026 Meeko</span><a href="/privacy">Privacidad</a></snippet>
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
	footerColumns: `<UIFooter
  bind:groups="[
    { title: 'Talk to us', description: 'Tell us about your project.', items: [{ label: 'Contact', to: '/contact', icon: 'arrow-up-right', strong: true }] },
    { title: 'Product', items: [{ label: 'GitHub', href: 'https://github.com/meekojs/meeko', target: '_blank', icon: 'external-link' }] },
  ]"
  bind:ui="{ legalText: 'flex flex-1 flex-wrap justify-between gap-x-5' }"
>
  <snippet name="icon" params="item"><UIIcon bind:name="'lucide:' + item.icon" /></snippet>
  <snippet name="legal"><span>© 2026 Meeko</span><a href="/privacy">Privacy</a></snippet>
</UIFooter>`,
}
