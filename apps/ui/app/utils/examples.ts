/** Código de las guías: lo que no sale de un ejemplo que funciona (<DocsExample>), como un archivo de configuración. */
export const examples = {
	install: 'bun add @meekojs/ui',
	config: `import { defineMeekoConfig } from '@meekojs/meeko/framework'

export default defineMeekoConfig({
	modules: ['@meekojs/ui'],
	theme: true,
})`,
	app: `<template>
	<UIApp><MeekoOutlet /></UIApp>
</template>`,
	icons: `export default defineMeekoConfig({
	modules: ['@meekojs/ui', '@meekojs/icon'],
	icon: { include: ['lucide:house', 'lucide:users'], size: '16px' },
})`,
	brand: `export default defineMeekoConfig({
	modules: ['@meekojs/ui'],
	ui: { tokens: { primary: '#14806a' } },
})`,
	variables: `:root {
	--color-border: light-dark(rgb(0 0 0 / 0.12), rgb(255 255 255 / 0.12));
	--radius-md: 4px;
	--radius-lg: 6px;
}`,
	selected: `/* Los tres: así una parte con su marca o su fondo los lleva en su tono. */
:root,
[data-brand],
[data-surface] {
	--color-selected: color-mix(in srgb, var(--color-primary-text) 14%, transparent);
	--color-nav-icon: var(--color-primary-text);
	--color-focus: var(--color-primary-text);
}`,
	fonts: `ui: { fonts: { sans: '@fontsource-variable/open-sans', mono: '@fontsource-variable/jetbrains-mono' } }`,
	fontPreload: `useHead({
	link: [{ key: 'meeko-ui-font', rel: 'preload', href: '/fonts/brand.woff2', as: 'font', type: 'font/woff2', crossorigin: 'anonymous' }],
})`,
	messages: `ui: {
	locale: 'en',
	messages: {
		en: { common: { noData: 'Nothing here yet.' } },
		fr: { common: { cancel: 'Annuler', close: 'Fermer' } },
	},
}`,
	transitions: `// meeko.config.ts
export default defineMeekoConfig({ viewTransitions: true })

/* app/styles/main.css: el nombre, sólo durante la navegación, y un único elemento por vista */
html:active-view-transition-type(meeko-route) .project-card {
	view-transition-name: project;
}

<!-- Enlace con navegación normal si prefieres omitir la transición -->
<MeekoLink to="/transitions/project" data-meeko-view-transition="false">Abrir sin transición</MeekoLink>`,
}
